import { describe, expect, it } from "vitest";
import { redactSensitiveText } from "./ocr";

describe("redactSensitiveText", () => {
  it("redacts phone numbers, email/UPI identifiers and long account-like numbers", () => {
    const source = "Contact +91 9876543210 or manoj@example.com. UPI: person@bank. Card 1234567890123456.";
    const result = redactSensitiveText(source);
    expect(result).not.toContain("9876543210");
    expect(result).not.toContain("manoj@example.com");
    expect(result).not.toContain("1234567890123456");
    expect(result).toContain("[REDACTED");
  });
  it("limits text sent for cloud parsing", () => {
    expect(redactSensitiveText("x".repeat(13000))).toHaveLength(12000);
  });
});
