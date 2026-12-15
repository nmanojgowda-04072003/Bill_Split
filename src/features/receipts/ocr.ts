import { createWorker } from "tesseract.js";
import * as pdfjs from "pdfjs-dist";

pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_PDF_PAGES = 10;

export async function extractReceiptText(file: File, onProgress?: (value:number)=>void): Promise<string> {
  if (file.size > MAX_FILE_BYTES) throw new Error("File is too large. Choose a file under 10 MB.");
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  const isImage = file.type.startsWith("image/");
  if (!isPdf && !isImage) throw new Error("Choose an image or PDF receipt.");

  const worker = await createWorker("eng");
  try {
    if (isImage) {
      const result = await worker.recognize(file, {}, { text: true });
      onProgress?.(100);
      return result.data.text.trim();
    }

    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const pageCount = Math.min(pdf.numPages, MAX_PDF_PAGES);
    const textPages: string[] = [];
    let hasScannedPages = false;

    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const textContent = await page.getTextContent();
      const extracted = textContent.items
        .filter((item): item is typeof item & { str: string } => "str" in item)
        .map(item => item.str)
        .join(" ")
        .trim();
      if (extracted.length > 20) {
        textPages.push(extracted);
      } else {
        hasScannedPages = true;
        const viewport = page.getViewport({ scale: 1.6 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext("2d");
        if (!context) continue;
        await page.render({ canvas, canvasContext: context, viewport }).promise;
        const result = await worker.recognize(canvas);
        textPages.push(result.data.text.trim());
      }
      onProgress?.(Math.round((pageNumber / pageCount) * 100));
    }

    const combined = textPages.filter(Boolean).join("\n\n");
    if (!combined.trim()) throw new Error("No readable text was found. Enter the expense manually.");
    if (pdf.numPages > MAX_PDF_PAGES) {
      return combined + "\n\n[Only the first 10 pages were processed.]";
    }
    return combined;
  } finally {
    await worker.terminate();
  }
}

export function redactSensitiveText(input: string): string {
  return input
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL_OR_UPI]")
    .replace(/\b(?:\+?91[\s-]?)?[6-9]\d{9}\b/g, "[REDACTED_PHONE]")
    .replace(/\b\d{12,19}\b/g, "[REDACTED_ACCOUNT_OR_CARD]")
    .replace(/\b[a-z0-9._-]+@[a-z]{2,}\b/gi, "[REDACTED_UPI_ID]")
    .slice(0, 12000);
}
