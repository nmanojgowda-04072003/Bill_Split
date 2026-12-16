import { describe, expect, it } from "vitest";
import { formatPdfMoney } from "./export";

describe("formatPdfMoney", () => {
  it("uses Rs. with Indian grouping and never the ₹ glyph (jsPDF prints it as '¹')", () => {
    expect(formatPdfMoney(50350000, "INR")).toBe("Rs. 5,03,500.00");
    expect(formatPdfMoney(50350000, "INR")).not.toContain("₹");
  });
  it("prefixes other currencies with their code", () => expect(formatPdfMoney(123450, "USD")).toBe("USD 1,234.50"));
  it("keeps the sign for negatives", () => expect(formatPdfMoney(-9900, "INR")).toBe("-Rs. 99.00"));
});
