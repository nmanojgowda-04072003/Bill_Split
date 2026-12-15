import { describe, expect, it } from "vitest";
import { calculateNetBalances, calculateSplit, splitEqually } from "./split";

describe("equal split and largest-remainder rounding", () => {
  it("distributes residual paise deterministically", () => {
    expect(splitEqually(1000, ["a", "b", "c"])).toEqual([
      { userId: "a", shareMinor: 334 }, { userId: "b", shareMinor: 333 }, { userId: "c", shareMinor: 333 }
    ]);
  });
  it("allocates 1 paise to the first participant on a tie", () => {
    expect(splitEqually(1, ["a", "b", "c"])).toEqual([
      { userId: "a", shareMinor: 1 }, { userId: "b", shareMinor: 0 }, { userId: "c", shareMinor: 0 }
    ]);
  });
  it("rejects duplicate and empty participant lists", () => {
    expect(() => splitEqually(100, ["a", "a"])).toThrow();
    expect(() => splitEqually(100, [])).toThrow();
  });
});

describe("exact amount split", () => {
  it("requires exact reconciliation", () => {
    expect(calculateSplit(1000, "exact", [
      { userId: "a", shareMinor: 650 }, { userId: "b", shareMinor: 350 }
    ])).toEqual([{ userId: "a", shareMinor: 650 }, { userId: "b", shareMinor: 350 }]);
    expect(() => calculateSplit(1000, "exact", [{ userId: "a", shareMinor: 999 }])).toThrow(/add up/);
  });
});

describe("percentage split", () => {
  it("uses integer basis points and reconciles residual paise", () => {
    expect(calculateSplit(1000, "percentage", [
      { userId: "a", basisPoints: 3333 }, { userId: "b", basisPoints: 3333 }, { userId: "c", basisPoints: 3334 }
    ])).toEqual([
      { userId: "a", shareMinor: 333, basisPoints: 3333 },
      { userId: "b", shareMinor: 333, basisPoints: 3333 },
      { userId: "c", shareMinor: 334, basisPoints: 3334 }
    ]);
  });
  it("rejects totals other than exactly 10,000 basis points", () => {
    expect(() => calculateSplit(1000, "percentage", [
      { userId: "a", basisPoints: 5000 }, { userId: "b", basisPoints: 4999 }
    ])).toThrow(/100%/);
  });
});

describe("share-based split", () => {
  it("allocates by positive relative units", () => {
    expect(calculateSplit(200000, "shares", [
      { userId: "a", shareUnits: 2 }, { userId: "b", shareUnits: 1 }, { userId: "c", shareUnits: 1 }
    ])).toEqual([
      { userId: "a", shareMinor: 100000, shareUnits: 2 },
      { userId: "b", shareMinor: 50000, shareUnits: 1 },
      { userId: "c", shareMinor: 50000, shareUnits: 1 }
    ]);
  });
  it("rejects zero or fractional share units", () => {
    expect(() => calculateSplit(100, "shares", [{ userId: "a", shareUnits: 0 }])).toThrow();
    expect(() => calculateSplit(100, "shares", [{ userId: "a", shareUnits: 1.5 }])).toThrow();
  });
});

describe("financial invariants", () => {
  it("returns zero-sum balances for a reconciled expense", () => {
    const result = calculateNetBalances([{ paidBy: "a", amountMinor: 900, shares: [
      { userId: "a", shareMinor: 300 }, { userId: "b", shareMinor: 300 }, { userId: "c", shareMinor: 300 }
    ] }]);
    expect(result.reduce((sum, x) => sum + x.netMinor, 0)).toBe(0);
    expect(result.find(x => x.userId === "a")?.netMinor).toBe(600);
  });
  it("rejects a non-reconciled expense", () => {
    expect(() => calculateNetBalances([{ paidBy: "a", amountMinor: 900, shares: [{ userId: "a", shareMinor: 200 }] }])).toThrow();
  });
  it("handles very large safe integer totals without intermediate floating point", () => {
    const total = 9_000_000_000_000_000;
    const shares = calculateSplit(total, "shares", [{ userId: "a", shareUnits: 2 }, { userId: "b", shareUnits: 1 }]);
    expect(shares.reduce((sum, row) => sum + BigInt(row.shareMinor), 0n)).toBe(BigInt(total));
  });
});
