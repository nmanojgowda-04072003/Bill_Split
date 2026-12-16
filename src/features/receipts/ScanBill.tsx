import { useEffect, useRef, useState } from "react";
import { Camera, FileText, Image as ImageIcon, Sparkles, X } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { extractReceiptText, redactSensitiveText } from "./ocr";
import { parseReceiptText } from "./parse";
import type { ReceiptDraft } from "./parse";
import { getPlace } from "../../lib/location";
import type { Place } from "../../lib/location";

type Step = "choose" | "consent" | "reading" | "failed";

// Shrinks big phone photos so uploads are fast (a 12 MP photo becomes ~400 KB).
async function toJpegBase64(file: File): Promise<{ data: string; mime: "image/jpeg" }> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const blob: Blob = await new Promise((res, rej) => canvas.toBlob(b => b ? res(b) : rej(new Error("Could not process the photo.")), "image/jpeg", 0.82));
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { data: btoa(bin), mime: "image/jpeg" };
}

export default function ScanBill({ userId, onClose, onDraft }: {
  userId: string; onClose: () => void; onDraft: (draft: ReceiptDraft, file: File, place: Place | null) => void;
}) {
  const [step, setStep] = useState<Step>("choose");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [status, setStatus] = useState("");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [consent, setConsent] = useState<boolean | null>(null);
  const camRef = useRef<HTMLInputElement>(null), galRef = useRef<HTMLInputElement>(null), pdfRef = useRef<HTMLInputElement>(null);

  const place = useRef<Promise<Place | null>>(Promise.resolve(null));
  // Asks for location on the same tap that opens the camera/gallery.
  function open(input: HTMLInputElement | null) { place.current = getPlace(); input?.click(); }
  async function deliver(draft: ReceiptDraft, f: File) { onDraft(draft, f, await place.current); }

  useEffect(() => {
    if (!supabase) return;
    supabase.from("profiles").select("cloud_ai_consent").eq("id", userId).maybeSingle().then(({ data }) => setConsent(Boolean(data?.cloud_ai_consent)));
  }, [userId]);
  useEffect(() => { if (!file || !file.type.startsWith("image/")) { setPreview(""); return; } const u = URL.createObjectURL(file); setPreview(u); return () => URL.revokeObjectURL(u); }, [file]);

  function picked(f?: File) {
    if (!f) return;
    setError("");
    if (f.size > 12 * 1024 * 1024) { setError("That file is too big. Please pick one under 12 MB."); return; }
    setFile(f);
    if (consent) void read(f, true); else if (f.type === "application/pdf") void read(f, false); else setStep("consent");
  }

  async function allowAi(allow: boolean) {
    if (!file) return;
    if (allow && supabase) { await supabase.from("profiles").update({ cloud_ai_consent: true }).eq("id", userId); setConsent(true); }
    void read(file, allow);
  }

  async function read(f: File, useAi: boolean) {
    setStep("reading"); setProgress(0); setError("");
    const isImage = f.type.startsWith("image/");
    if (useAi && isImage && supabase) {
      try {
        setStatus("AI is reading your bill…");
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) throw new Error("expired");
        const img = await toJpegBase64(f);
        const r = await fetch("/api/ai/read-receipt", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ image: img.data, mimeType: img.mime }) });
        const body = await r.json().catch(() => ({}));
        if (r.ok && body.data?.is_bill !== false && (body.data.total_amount || body.data.title || body.data.merchant)) {
          const d = body.data;
          return deliver({ title: d.title || d.merchant || "", amount: d.total_amount ? Number(d.total_amount).toFixed(2) : "", date: d.expense_date || "", category: d.category || "other", items: d.items, source: "ai" }, f);
        }
      } catch { /* fall through to on-device reading */ }
    }
    try {
      setStatus(useAi ? "AI is busy, reading on your phone instead…" : "Reading your bill on your phone…");
      const text = redactSensitiveText(await extractReceiptText(f, setProgress));
      if (text.replace(/\s/g, "").length < 10) throw new Error("We couldn't find any text. Try a clearer, well-lit photo.");
      await deliver(parseReceiptText(text), f);
    } catch (e) {
      setError(e instanceof Error ? e.message : "We couldn't read this bill."); setStep("failed");
    }
  }

  const reset = () => { setFile(null); setStep("choose"); setError(""); };

  return <div className="backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <section className="modal scan-modal" role="dialog" aria-label="Scan a bill">
      <header><div><small>SCAN A BILL</small><h2>{step === "reading" ? "Reading your bill" : "Add a bill"}</h2><p>We'll fill in the details for you. You can check them before saving.</p></div><button className="icon" onClick={onClose} aria-label="Close"><X /></button></header>

      {step === "choose" && <div className="scan-choices">
        <button className="scan-choice" onClick={() => open(camRef.current)}><i><Camera /></i><b>Take a photo</b><small>Open your camera</small></button>
        <button className="scan-choice" onClick={() => open(galRef.current)}><i><ImageIcon /></i><b>Choose from gallery</b><small>Pick a saved photo or screenshot</small></button>
        <button className="scan-choice" onClick={() => open(pdfRef.current)}><i><FileText /></i><b>Upload a PDF</b><small>E-bills and invoices</small></button>
        <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={e => { picked(e.target.files?.[0]); e.target.value = ""; }} />
        <input ref={galRef} type="file" accept="image/*" hidden onChange={e => { picked(e.target.files?.[0]); e.target.value = ""; }} />
        <input ref={pdfRef} type="file" accept="application/pdf" hidden onChange={e => { picked(e.target.files?.[0]); e.target.value = ""; }} />
        <small className="scan-loc-note">We'll ask to save your location with the bill so your group can see where it was. You can say no.</small>
        {error && <div className="notice err">{error}</div>}
      </div>}

      {step === "consent" && <div className="scan-consent">
        {preview && <img className="scan-preview" src={preview} alt="Your bill" />}
        <div className="scan-ai"><Sparkles /><div><b>Let AI read this bill?</b><small>It's faster and more accurate. Your photo is sent to Google only to read it, and isn't kept.</small></div></div>
        <button className="primary full" onClick={() => void allowAi(true)}><Sparkles size={16} /> Yes, use AI</button>
        <button className="secondary-action full" onClick={() => void allowAi(false)}>No, read it on my phone</button>
        <button className="text-button" onClick={reset}>Pick a different photo</button>
      </div>}

      {step === "reading" && <div className="scan-reading">
        {preview && <div className="scan-preview-wrap"><img className="scan-preview" src={preview} alt="Your bill" /><span className="scan-beam" /></div>}
        <div className="scan-status"><span className="spinner" />{status}{progress > 0 && progress < 100 ? ` ${progress}%` : ""}</div>
      </div>}

      {step === "failed" && <div className="scan-consent">
        <div className="notice err">{error}</div>
        <button className="primary full" onClick={reset}>Try another photo</button>
        <button className="secondary-action full" onClick={onClose}>Type it in myself</button>
      </div>}
    </section>
  </div>;
}
