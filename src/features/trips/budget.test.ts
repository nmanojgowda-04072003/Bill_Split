import { describe, expect, it } from "vitest";
import { calculateBudgetSummary } from "./budget";

describe("calculateBudgetSummary", () => {
  it("returns no remaining amount when a trip has no budget", () => {
    expect(calculateBudgetSummary(null, 12500)).toMatchObject({
      budgetMinor: null,
      actualMinor: 12500,
      remainingMinor: null,
      percentUsed: null,
      isNearBudget: false,
      isOverBudget: false
    });
  });

  it("calculates remaining amount and percentage without changing financial balances", () => {
    expect(calculateBudgetSummary(100000, 45000)).toMatchObject({
      budgetMinor: 100000,
      actualMinor: 45000,
      remainingMinor: 55000,
      percentUsed: 45,
      isNearBudget: false,
      isOverBudget: false
    });
  });

  it("marks a budget as near its limit at 80 percent", () => {
    expect(calculateBudgetSummary(10000, 8000).isNearBudget).toBe(true);
  });

  it("marks a budget as exceeded at 100 percent and preserves the negative remainder", () => {
    expect(calculateBudgetSummary(10000, 12500)).toMatchObject({
      remainingMinor: -2500,
      percentUsed: 125,
      isNearBudget: false,
      isOverBudget: true
    });
  });

  it("handles zero budget without division by zero", () => {
    expect(calculateBudgetSummary(0, 5000).percentUsed).toBeNull();
  });
});
