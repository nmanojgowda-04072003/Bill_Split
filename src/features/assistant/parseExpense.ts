// Understands sentences like "I paid 900 for food" or "Anusha paid 500 for cab, split with me".
// Runs on the device; anything it is unsure about is left for the person to fix on the card.
export type ChatMember = { id: string; name: string };
export type ChatExpense = { amount: number | null; title: string; category: string; paidBy: string; participants: string[] };
export type ParsedMessage = { kind: "expense"; expense: ChatExpense } | { kind: "repayment" } | null;

const CATEGORIES: Array<[string, RegExp]> = [
  ["food", /\b(food|lunch|dinner|breakfast|snacks?|tea|coffee|meals?|restaurant|drinks?|juice|water|pizza|biryani)\b/i],
  ["transport", /\b(cab|taxi|auto|bus|train|flight|fuel|petrol|diesel|toll|parking|uber|ola)\b/i],
  ["stay", /\b(hotel|room|stay|hostel|resort|rent|lodge|homestay)\b/i],
  ["activities", /\b(entry|boat|rafting|trek|movie|park|museum|ride|activity|activities|safari|scuba)\b/i],
  ["shopping", /\b(shopping|clothes|gifts?|souvenirs?|groceries|grocery)\b/i]
];
const QUESTION = /\?|^\s*(who|what|how|why|when|where|which|show|summari[sz]e|find|suggest|list|tell|is|are|did|does|can)\b/i;
const SPENDING = /\b(paid|pay|spent|spend|bought|add(ed)?|cost|bill|expense)\b|^\s*[₹$]?\s*\d[\d,.]*\s*(k\b)?\s*(rs\.?|rupees)?\s+(for|on)\b/i;
const AMOUNT = /(?:₹|rs\.?|inr|\$)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(k\b)?/i;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// The names each member can be called by: full name, or first name when nobody else shares it.
function aliases(members: ChatMember[]) {
  const firsts = members.map(m => m.name.trim().split(/\s+/)[0].toLowerCase());
  return members.map((m, i) => ({
    id: m.id,
    names: [m.name.trim().toLowerCase(), ...(firsts[i].length > 1 && firsts.indexOf(firsts[i]) === firsts.lastIndexOf(firsts[i]) ? [firsts[i]] : [])]
  }));
}

export function parseAmountText(text: string): number | null {
  const m = text.match(AMOUNT);
  if (!m) return null;
  const value = Number(m[1].replace(/,/g, "")) * (m[2] ? 1000 : 1);
  return value > 0 && value < 100_000_000 ? Math.round(value * 100) / 100 : null;
}

export function parseExpense(text: string, members: ChatMember[], me: string): ParsedMessage {
  if (QUESTION.test(text) || !SPENDING.test(text)) return null;
  const lower = text.toLowerCase();
  const known = aliases(members);
  const named = (part: string) => known.filter(k => k.names.some(n => new RegExp("(^|\\W)" + escape(n) + "($|\\W)").test(part))).map(k => k.id);

  // "I paid Anusha 500" is paying someone back, not a new expense
  if (known.some(k => k.names.some(n => new RegExp("\\b(paid|gave|sent)\\s+(back\\s+)?" + escape(n) + "\\s+(back\\s+)?(₹|rs\\.?\\s*)?\\d").test(lower))) || /\bpaid\s+(\S+\s+)?back\b/.test(lower))
    return { kind: "repayment" };

  let paidBy = me;
  const payer = lower.match(/^(.*?)\b(paid|spent|bought)\b/);
  if (payer && !/\b(i|we)\b/.test(payer[1])) paidBy = named(payer[1])[0] ?? me;

  let participants = members.map(m => m.id);
  const split = lower.match(/\b(with|between|among|only for|just for)\b(.*)$/);
  const everyone = /\b(everyone|everybody|all of us|all members)\b/.test(lower);
  if (!everyone && split) {
    const chosen = new Set(named(split[2]));
    if (/\b(me|myself)\b/.test(split[2])) chosen.add(me);
    // "with Ravi" still includes whoever paid; "between Ravi and Asha" means only them
    if (chosen.size && split[1] === "with") chosen.add(paidBy);
    if (chosen.size) participants = members.map(m => m.id).filter(id => chosen.has(id));
  }

  const what = text.match(/\b(?:for|on)\s+(?!everyone|everybody|all\b|me\b|us\b)(.+?)(?=\s*(?:,|\.|$|\bfor\b|\bsplit\b|\bshared?\b|\bwith\b|\bbetween\b|\bamong\b|\byesterday\b|\btoday\b))/i)?.[1]
    ?.replace(AMOUNT, "").trim();
  const category = CATEGORIES.find(([, words]) => words.test(text))?.[0] ?? "other";
  const title = capital((what || (category === "other" ? "Expense" : category)).slice(0, 80));
  return { kind: "expense", expense: { amount: parseAmountText(text), title, category, paidBy, participants } };
}
