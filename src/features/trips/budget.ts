export type BudgetSummary = {
  budgetMinor: number | null;
  actualMinor: number;
  remainingMinor: number | null;
  percentUsed: number | null;
  isNearBudget: boolean;
  isOverBudget: boolean;
};

export function calculateBudgetSummary(
  budgetMinor: number | null | undefined,
  actualMinor: number
): BudgetSummary {
  const budget = budgetMinor == null ? null : Math.max(0, Math.trunc(budgetMinor));
  const actual = Math.max(0, Math.trunc(actualMinor));
  if (budget === null || budget === 0) {
    return {
      budgetMinor: budget,
      actualMinor: actual,
      remainingMinor: null,
      percentUsed: null,
      isNearBudget: false,
      isOverBudget: false
    };
  }
  const percentUsed = (actual / budget) * 100;
  return {
    budgetMinor: budget,
    actualMinor: actual,
    remainingMinor: budget - actual,
    percentUsed,
    isNearBudget: percentUsed >= 80 && percentUsed < 100,
    isOverBudget: percentUsed >= 100
  };
}
