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

export type PendingPayment = { fromUserId: string; toUserId: string; amountMinor: number };

/**
 * Money sent but not yet confirmed is held: it is taken off what the payer still owes and what the
 * receiver still expects, so it is not suggested again. A hold never goes past zero, so an unconfirmed
 * payment can never turn a receiver into someone who is asked to pay.
 */
export function holdPending(balances: NetBalance[], pending: PendingPayment[]): NetBalance[] {
  const net = new Map(balances.map(item => [item.userId, item.netMinor]));
  for (const p of pending) {
    const from = net.get(p.fromUserId) ?? 0, to = net.get(p.toUserId) ?? 0;
    const held = Math.min(p.amountMinor, Math.max(-from, 0), Math.max(to, 0));
    if (held <= 0) continue;
    net.set(p.fromUserId, from + held);
    net.set(p.toUserId, to - held);
  }
  return [...net.entries()].map(([userId, netMinor]) => ({ userId, netMinor }));
}
