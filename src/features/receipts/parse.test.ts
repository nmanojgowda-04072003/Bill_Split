import { describe, expect, it } from "vitest";
import { guessCategory, guessTitle, parseAmount, parseDate, parseReceiptText } from "./parse";

const today = new Date("2026-12-16T00:00:00Z");
const bill = `SPICE GARDEN RESTAURANT
GSTIN 29ABCDE1234F1Z5
Ph 9876543210
Date: 12/12/2026
Butter Naan 2    120.00
Paneer Tikka     340.00
Subtotal         460.00
CGST 2.5%         11.50
SGST 2.5%         11.50
Grand Total     483.00
Thank you`;

describe("parseAmount", () => {
  it("picks the grand total, not the subtotal, tax or phone number", () => expect(parseAmount(bill)).toBe(483));
  it("handles Indian digit grouping and rupee symbols", () => expect(parseAmount("Total ₹ 1,24,500.50")).toBe(124500.5));
  it("falls back to the largest decimal amount when no total line exists", () => expect(parseAmount("Tea 20.00\nSamosa 45.50\nthanks")).toBe(45.5));
  it("returns null when there is no number", () => expect(parseAmount("hello world")).toBeNull());
  it("does not treat a year as the amount", () => expect(parseAmount("Total due 2026")).toBeNull());
});
describe("parseDate", () => {
  it("reads dd/mm/yyyy as day-first", () => expect(parseDate("Date: 12/11/2026", today)).toBe("2026-11-12"));
  it("reads ISO dates", () => expect(parseDate("2026-12-01", today)).toBe("2026-12-01"));
  it("reads '5 Dec 2026' and 'Dec 5, 2026'", () => {
    expect(parseDate("5 Dec 2026", today)).toBe("2026-12-05");
    expect(parseDate("Dec 5, 2026", today)).toBe("2026-12-05");
  });
  it("rejects impossible and far-future dates", () => {
    expect(parseDate("31/02/2026", today)).toBeNull();
    expect(parseDate("01/01/2030", today)).toBeNull();
  });
});
describe("guessCategory / guessTitle", () => {
  it("detects categories from keywords", () => {
    expect(guessCategory("Uber trip to airport")).toBe("transport");
    expect(guessCategory("Sea View Resort room 204")).toBe("stay");
    expect(guessCategory("Spice Garden Restaurant")).toBe("food");
    expect(guessCategory("random stuff")).toBe("other");
  });
  it("uses the shop name as the title and skips invoice headers", () => {
    expect(guessTitle("TAX INVOICE\nspice garden restaurant\n12/12/2026")).toBe("Spice Garden Restaurant");
  });
});
describe("parseReceiptText", () => {
  it("builds a complete draft from a whole bill", () => {
    expect(parseReceiptText(bill, today)).toEqual({ title: "Spice Garden Restaurant", amount: "483.00", date: "2026-12-12", category: "food", source: "local" });
  });
});
