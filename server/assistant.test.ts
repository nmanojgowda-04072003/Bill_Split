import { describe, expect, it } from "vitest";
import { localAssistantAnswer, type AssistantContext } from "./assistant";

const base: AssistantContext = {
  trip: { name: "Goa", destination: "Goa, India", status: "active", startDate: "2026-12-09", endDate: "2026-12-26", currency: "INR", budget: "₹50,000.00" },
  totalSpent: "₹12,000.00",
  spendByCategory: { food: "₹7,000.00", stay: "₹5,000.00" },
  netBalances: [{ member: "Asha", net: "₹4,000.00", meaning: "is owed" }, { member: "Ravi", net: "-₹4,000.00", meaning: "owes" }],
  suggestedSettlements: [{ from: "Ravi", to: "Asha", amount: "₹4,000.00" }],
  expenses: [
    { title: "Dinner", category: "food", amount: "₹2,000.00", paidBy: "Asha", date: "2026-12-10" },
    { title: "Dinner", category: "food", amount: "₹2,000.00", paidBy: "Asha", date: "2026-12-11" },
    { title: "Hotel", category: "stay", amount: "₹5,000.00", paidBy: "Ravi", date: "2026-12-09" }
  ]
};
const ask = (q: string, ctx = base) => localAssistantAnswer(q, ctx);

describe("localAssistantAnswer", () => {
  it("explains there is nothing to summarize when there are no expenses", () => {
    expect(ask("summarize", { ...base, expenses: [] })).toMatch(/No confirmed expenses in Goa/);
  });
  it("says who owes whom using suggested settlements", () => {
    expect(ask("Who owes whom?")).toContain("Ravi pays Asha ₹4,000.00");
  });
  it("reports everyone settled when no transfers are needed", () => {
    expect(ask("who owes", { ...base, suggestedSettlements: [] })).toMatch(/settled up/);
  });
  it("detects duplicate expenses", () => {
    const a = ask("Find duplicate expenses");
    expect(a).toMatch(/dinner/i);
    expect(a).toMatch(/2 times/);
  });
  it("reports no duplicates when none exist", () => {
    expect(ask("duplicates", { ...base, expenses: [base.expenses[0], base.expenses[2]] })).toMatch(/didn't find any duplicate/);
  });
  it("breaks spending down by category", () => {
    const a = ask("spending by category");
    expect(a).toContain("food: ₹7,000.00");
    expect(a).toContain("₹12,000.00");
  });
  it("quotes the budget, or points to setting one", () => {
    expect(ask("how much budget is left")).toContain("₹50,000.00");
    expect(ask("budget", { ...base, trip: { ...base.trip, budget: null } })).toMatch(/No budget is set/);
  });
  it("finds who paid for the most expenses", () => {
    expect(ask("who paid the most")).toMatch(/Asha has paid for the most expenses \(2 of 3\)/);
  });
  it("lists the most recent expenses", () => {
    expect(ask("show latest expenses")).toContain("Dinner: ₹2,000.00 (paid by Asha)");
  });
  it("suggests next steps including settling up", () => {
    expect(ask("Suggest what to do next")).toMatch(/Settle up: Ravi pays Asha/);
  });
  it("falls back to a trip summary for unrecognised questions", () => {
    const a = ask("tell me something");
    expect(a).toContain("3 confirmed expenses");
    expect(a).toContain("₹12,000.00");
    expect(a).toMatch(/1 settlement/);
  });
  it("never invents numbers: every amount in an answer comes from the context", () => {
    const allowed = new Set(JSON.stringify(base).match(/₹[\d,]+\.\d\d/g));
    for (const q of ["who owes", "category", "budget", "summary", "latest", "next"]) {
      for (const m of ask(q).match(/₹[\d,]+\.\d\d/g) ?? []) expect(allowed.has(m)).toBe(true);
    }
  });
});
