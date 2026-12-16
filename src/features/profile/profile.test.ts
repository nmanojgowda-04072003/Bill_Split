import { describe, expect, it } from "vitest";
import { validateProfile } from "./ProfileModal";

describe("validateProfile", () => {
  it("accepts a name with an optional phone", () => {
    expect(validateProfile({ full_name: "Asha", phone: "" })).toBeNull();
    expect(validateProfile({ full_name: "Asha", phone: "+91 98765 43210" })).toBeNull();
  });
  it("rejects a blank or over-long name", () => {
    expect(validateProfile({ full_name: "   ", phone: "" })).toMatch(/name/i);
    expect(validateProfile({ full_name: "x".repeat(81), phone: "" })).toMatch(/80/);
  });
  it("rejects malformed phone numbers", () => {
    expect(validateProfile({ full_name: "Asha", phone: "abc" })).toMatch(/phone/i);
    expect(validateProfile({ full_name: "Asha", phone: "123" })).toMatch(/phone/i);
  });
});
