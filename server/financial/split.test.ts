import { describe, expect, it } from "vitest";
import { calculateNetBalances, splitEqually } from "./split";

describe("splitEqually", () => {
  it("distributes remainders without losing minor units", () => {
    expect(splitEqually(1000, ["a", "b", "c"])).toEqual([
      { userId: "a", shareMinor: 334 },
      { userId: "b", shareMinor: 333 },
      { userId: "c", shareMinor: 333 }
    ]);
  });
  it("rejects duplicate participants", () => {
    expect(() => splitEqually(100, ["a", "a"])).toThrow();
  });
});

describe("calculateNetBalances", () => {
  it("returns zero-sum balances for a reconciled expense", () => {
    const result = calculateNetBalances([{ paidBy: "a", amountMinor: 900, shares: [{ userId: "a", shareMinor: 300 }, { userId: "b", shareMinor: 300 }, { userId: "c", shareMinor: 300 }] }]);
    expect(result.reduce((sum, x) => sum + x.netMinor, 0)).toBe(0);
    expect(result.find(x => x.userId === "a")?.netMinor).toBe(600);
  });
  it("rejects a non-reconciled expense", () => {
    expect(() => calculateNetBalances([{ paidBy: "a", amountMinor: 900, shares: [{ userId: "a", shareMinor: 200 }] }])).toThrow();
  });
});
