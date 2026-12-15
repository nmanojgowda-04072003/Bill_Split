export type NetBalance = { userId: string; netMinor: number };
export type SuggestedTransfer = { fromUserId: string; toUserId: string; amountMinor: number };

/**
 * Greedy deterministic settlement simplification.
 * Positive net balance means the member should receive money; negative means they owe.
 * This produces a valid low-transfer settlement plan without mutating ledger records.
 */
export function suggestSettlements(input: NetBalance[]): SuggestedTransfer[] {
  const seen = new Set<string>();
  const balances = input.map(item => {
    if (!item.userId || seen.has(item.userId)) throw new Error("Balance members must be unique and non-empty.");
    seen.add(item.userId);
    if (!Number.isSafeInteger(item.netMinor)) throw new Error("Balances must be safe integer minor units.");
    return { ...item };
  });
  const total = balances.reduce((sum, item) => sum + item.netMinor, 0);
  if (!Number.isSafeInteger(total) || total !== 0) throw new Error("Trip balances must reconcile to zero.");

  const debtors = balances.filter(x => x.netMinor < 0).map(x => ({ userId: x.userId, remaining: -x.netMinor }));
  const creditors = balances.filter(x => x.netMinor > 0).map(x => ({ userId: x.userId, remaining: x.netMinor }));
  debtors.sort((a,b) => a.userId.localeCompare(b.userId));
  creditors.sort((a,b) => a.userId.localeCompare(b.userId));

  const transfers: SuggestedTransfer[] = [];
  let debtorIndex = 0;
  let creditorIndex = 0;
  while (debtorIndex < debtors.length && creditorIndex < creditors.length) {
    const debtor = debtors[debtorIndex];
    const creditor = creditors[creditorIndex];
    const amountMinor = Math.min(debtor.remaining, creditor.remaining);
    if (amountMinor <= 0) throw new Error("Settlement calculation produced a non-positive transfer.");
    transfers.push({ fromUserId: debtor.userId, toUserId: creditor.userId, amountMinor });
    debtor.remaining -= amountMinor;
    creditor.remaining -= amountMinor;
    if (debtor.remaining === 0) debtorIndex++;
    if (creditor.remaining === 0) creditorIndex++;
  }
  if (debtorIndex !== debtors.length || creditorIndex !== creditors.length) {
    throw new Error("Settlement calculation did not fully reconcile.");
  }
  return transfers;
}
