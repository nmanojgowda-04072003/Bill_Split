// Deterministic answer engine used when the cloud model is unavailable. Only quotes server-built, pre-formatted data.
export type AssistantContext = {
  trip: { name: string; destination: string; status: string; startDate: string; endDate: string; currency: string; budget: string | null };
  totalSpent: string; spendByCategory: Record<string, string>;
  netBalances: Array<{ member: string; net: string; meaning: string }>;
  suggestedSettlements: Array<{ from: string; to: string; amount: string }>;
  expenses: Array<{ title: string; category: string; amount: string; paidBy: string; date: string }>;
};
export function localAssistantAnswer(question: string, c: AssistantContext): string {
  const q = question.toLowerCase();
  const has = (...w: string[]) => w.some(x => q.includes(x));
  const list = (a: string[]) => a.length ? a.join("\n") : "";
  if (!c.expenses.length) return `No confirmed expenses in ${c.trip.name} yet, so there's nothing to summarize. Add an expense and ask me again.`;
  if (has("owe", "who pays", "settle", "balance", "pay back", "payback", "debt")) {
    if (c.suggestedSettlements.length) return `To settle up ${c.trip.name}:\n` + list(c.suggestedSettlements.map(t => `• ${t.from} pays ${t.to} ${t.amount}`));
    return "Everyone is settled up. Nobody owes anything right now.";
  }
  if (has("duplicate", "twice", "same expense", "repeat")) {
    const seen = new Map<string, number>();
    for (const e of c.expenses) { const k = `${e.title.toLowerCase()}|${e.amount}`; seen.set(k, (seen.get(k) ?? 0) + 1); }
    const dups = [...seen.entries()].filter(([, n]) => n > 1).map(([k, n]) => `• ${k.split("|")[0]} (${k.split("|")[1]}) appears ${n} times`);
    return dups.length ? "These look like possible duplicates:\n" + dups.join("\n") : "I didn't find any duplicate expenses.";
  }
  if (has("category", "categories", "where", "breakdown", "most on", "biggest")) {
    const cats = Object.entries(c.spendByCategory);
    return `Spending by category (total ${c.totalSpent}):\n` + list(cats.map(([k, v]) => `• ${k}: ${v}`));
  }
  if (has("budget", "left", "remaining", "over")) {
    return c.trip.budget ? `The budget is ${c.trip.budget} and you've spent ${c.totalSpent} so far.` : `No budget is set for ${c.trip.name}. You've spent ${c.totalSpent} so far; set one from the Budget tab.`;
  }
  if (has("paid the most", "paid most", "who paid", "top payer")) {
    const by = new Map<string, number>();
    for (const e of c.expenses) by.set(e.paidBy, (by.get(e.paidBy) ?? 0) + 1);
    const top = [...by.entries()].sort((a, b) => b[1] - a[1])[0];
    return `${top[0]} has paid for the most expenses (${top[1]} of ${c.expenses.length}).`;
  }
  if (has("latest", "recent", "last", "list", "expenses")) {
    return "Most recent expenses:\n" + list(c.expenses.slice(0, 5).map(e => `• ${e.date} · ${e.title}: ${e.amount} (paid by ${e.paidBy})`));
  }
  if (has("next", "suggest", "should", "todo", "what now")) {
    const tips: string[] = [];
    if (c.suggestedSettlements.length) tips.push(`Settle up: ${c.suggestedSettlements[0].from} pays ${c.suggestedSettlements[0].to} ${c.suggestedSettlements[0].amount}.`);
    if (!c.trip.budget) tips.push("Set a trip budget so you can track spending.");
    tips.push("Review recent expenses for anything missing before locking the ledger.");
    return tips.map(t => `• ${t}`).join("\n");
  }
  const top = Object.entries(c.spendByCategory)[0];
  return `${c.trip.name} (${c.trip.destination}): ${c.expenses.length} confirmed expenses totalling ${c.totalSpent}.` + (top ? ` Biggest category so far: ${top[0]} (${top[1]}).` : "") + (c.suggestedSettlements.length ? ` ${c.suggestedSettlements.length} settlement(s) needed to square up.` : " Everyone is settled.");
}

