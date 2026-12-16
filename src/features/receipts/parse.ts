// On-device receipt parser. Used when cloud AI is unavailable or declined: turns OCR text into a best-guess draft.
export type ReceiptDraft = { title: string; amount: string; date: string; category: string; items?: Array<{ name: string; amount?: number | null }>; source: "ai" | "local" };

const SKIP_LINE = /sub\s*-?total|tax|gst|vat|discount|round|change|cash|tendered|tip\b|service charge/i;
const TOTAL_LINE = /(grand\s*total|total\s*(amount|due|payable|bill)?|amount\s*(due|paid|payable)|net\s*(amount|payable)|balance\s*due|bill\s*amount|paid)/i;
const NUM = /(?:₹|rs\.?|inr|\$|€|£)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/gi;

function numbersIn(line: string): number[] {
  const out: number[] = [];
  for (const m of line.matchAll(NUM)) {
    const raw = m[1].replace(/,/g, "");
    if (raw.replace(".", "").length > 9) continue; // phone numbers, ids
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) out.push(n);
  }
  return out;
}

export function parseAmount(text: string): number | null {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const keyed: number[] = [];
  for (const line of lines) {
    if (TOTAL_LINE.test(line) && !SKIP_LINE.test(line)) {
      const nums = numbersIn(line).filter(n => !(n >= 1990 && n <= 2100 && Number.isInteger(n)));
      if (nums.length) keyed.push(nums[nums.length - 1]);
    }
  }
  if (keyed.length) return Math.max(...keyed);
  const all = lines.filter(l => !SKIP_LINE.test(l) || /total/i.test(l)).flatMap(numbersIn)
    .filter(n => !(Number.isInteger(n) && n >= 1990 && n <= 2100));
  const decimals = all.filter(n => !Number.isInteger(n));
  const pool = decimals.length ? decimals : all;
  return pool.length ? Math.max(...pool) : null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
function valid(y: number, m: number, d: number, today: Date): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  if (dt.getTime() > today.getTime() + 2 * 86400000) return null;
  if (y < 2000) return null;
  return iso(y, m, d);
}

export function parseDate(text: string, today = new Date()): string | null {
  let m = text.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (m) { const r = valid(+m[1], +m[2], +m[3], today); if (r) return r; }
  m = text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})\b/);
  if (m) { const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; const r = valid(y, +m[2], +m[1], today); if (r) return r; }
  m = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3,9})[\s,.-]+(\d{2,4})\b/);
  if (m) { const mi = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()); const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; if (mi >= 0) { const r = valid(y, mi + 1, +m[1], today); if (r) return r; } }
  m = text.match(/\b([A-Za-z]{3,9})[\s.]+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/);
  if (m) { const mi = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()); if (mi >= 0) { const r = valid(+m[3], mi + 1, +m[2], today); if (r) return r; } }
  return null;
}

const CATEGORY_WORDS: Array<[string, RegExp]> = [
  ["transport", /\b(uber|ola|rapido|taxi|cab|fuel|petrol|diesel|toll|metro|bus|train|irctc|flight|airlines?|parking)\b/i],
  ["stay", /\b(hotel|resort|hostel|lodge|inn|airbnb|oyo|stay|room|check[- ]?in|homestay)\b/i],
  ["food", /\b(restaurant|cafe|café|dhaba|biryani|pizza|burger|kitchen|bar|bakery|swiggy|zomato|food|meal|dine|dining|coffee|tea|snacks?)\b/i],
  ["activities", /\b(ticket|entry|museum|park|trek|safari|tour|show|cinema|movie|adventure|rafting|boat)\b/i],
  ["shopping", /\b(mart|store|supermarket|mall|shop|boutique|souvenir|market|retail)\b/i]
];
export function guessCategory(text: string): string {
  for (const [cat, re] of CATEGORY_WORDS) if (re.test(text)) return cat;
  return "other";
}

const NOT_A_NAME = /^(tax\s*invoice|invoice|bill|receipt|cash\s*memo|gst|gstin|date|time|order|table|customer|phone|ph|tel|mob|thank|welcome|www|http)/i;
export function guessTitle(text: string): string {
  const lines = text.split(/\r?\n/).map(l => l.replace(/[^\p{L}\p{N}&'.,\- ]/gu, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
  for (const line of lines.slice(0, 8)) {
    const letters = (line.match(/\p{L}/gu) ?? []).length;
    if (letters >= 3 && letters / line.length > 0.6 && !NOT_A_NAME.test(line)) {
      const t = line.length > 50 ? line.slice(0, 50).trim() : line;
      return t.toLowerCase().replace(/(^|\s)\p{L}/gu, c => c.toUpperCase());
    }
  }
  return "";
}

export function parseReceiptText(text: string, today = new Date()): ReceiptDraft {
  const amount = parseAmount(text);
  return { title: guessTitle(text), amount: amount == null ? "" : amount.toFixed(2), date: parseDate(text, today) ?? "", category: guessCategory(text), source: "local" };
}
