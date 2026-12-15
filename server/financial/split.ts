/**
 * Deterministic split helpers. All amounts use integer minor units (e.g. paise),
 * never floating-point currency values.
 */
export function splitEqually(totalMinor: number, participantIds: string[]) {
  if (!Number.isSafeInteger(totalMinor) || totalMinor <= 0) throw new Error("Amount must be a positive safe integer.");
  if (participantIds.length === 0) throw new Error("At least one participant is required.");
  if (new Set(participantIds).size !== participantIds.length) throw new Error("Participants must be unique.");
  const base = Math.floor(totalMinor / participantIds.length);
  const remainder = totalMinor % participantIds.length;
  const shares = participantIds.map((userId, index) => ({
    userId,
    shareMinor: base + (index < remainder ? 1 : 0)
  }));
  if (shares.reduce((sum, share) => sum + share.shareMinor, 0) !== totalMinor) {
    throw new Error("Split reconciliation failed.");
  }
  return shares;
}

export function calculateNetBalances(expenses: Array<{ paidBy: string; amountMinor: number; shares: Array<{ userId: string; shareMinor: number }> }>) {
  const balances = new Map<string, number>();
  for (const expense of expenses) {
    if (!Number.isSafeInteger(expense.amountMinor) || expense.amountMinor <= 0) throw new Error("Invalid expense amount.");
    const shareTotal = expense.shares.reduce((sum, share) => sum + share.shareMinor, 0);
    if (shareTotal !== expense.amountMinor) throw new Error("Expense shares do not reconcile with the total.");
    balances.set(expense.paidBy, (balances.get(expense.paidBy) ?? 0) + expense.amountMinor);
    for (const share of expense.shares) {
      if (!Number.isSafeInteger(share.shareMinor) || share.shareMinor < 0) throw new Error("Invalid participant share.");
      balances.set(share.userId, (balances.get(share.userId) ?? 0) - share.shareMinor);
    }
  }
  const result = [...balances.entries()].map(([userId, netMinor]) => ({ userId, netMinor }));
  if (result.reduce((sum, item) => sum + item.netMinor, 0) !== 0) throw new Error("Net balances do not reconcile to zero.");
  return result;
}
