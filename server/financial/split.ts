/**
 * Financial split engine. INR values are integer paise; weights and allocations
 * use BigInt so intermediate multiplication cannot lose precision.
 */
export type SplitMethod = "equal" | "exact" | "percentage" | "shares";
export type SplitInput = {
  userId: string;
  shareMinor?: number;
  basisPoints?: number;
  shareUnits?: number;
};
export type CalculatedSplit = {
  userId: string;
  shareMinor: number;
  basisPoints?: number;
  shareUnits?: number;
};

function validateTotal(totalMinor: number) {
  if (!Number.isSafeInteger(totalMinor) || totalMinor <= 0) {
    throw new Error("Amount must be a positive safe integer.");
  }
}
function validateParticipants(inputs: SplitInput[]) {
  if (!inputs.length) throw new Error("At least one participant is required.");
  if (inputs.length > 100) throw new Error("A maximum of 100 participants is supported.");
  if (inputs.some(x => !x.userId.trim()) || new Set(inputs.map(x => x.userId)).size !== inputs.length) {
    throw new Error("Participants must be present and unique.");
  }
}
function allocateByWeights(totalMinor: number, inputs: SplitInput[], weights: bigint[]): CalculatedSplit[] {
  const totalWeight = weights.reduce((sum, value) => sum + value, 0n);
  if (totalWeight <= 0n) throw new Error("Split weights must add up to a positive value.");
  const total = BigInt(totalMinor);
  const rows = inputs.map((input, index) => {
    const weight = weights[index];
    if (weight === undefined || weight < 0n) throw new Error("Invalid split weight.");
    const numerator = total * weight;
    return { input, index, amount: numerator / totalWeight, remainder: numerator % totalWeight };
  });
  let remaining = total - rows.reduce((sum, row) => sum + row.amount, 0n);
  const order = [...rows].sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1
  );
  for (let i = 0; remaining > 0n; i++, remaining--) {
    const row = order[i];
    if (!row) throw new Error("Split remainder allocation failed.");
    row.amount += 1n;
  }
  const result = rows.map(row => {
    const shareMinor = Number(row.amount);
    if (!Number.isSafeInteger(shareMinor)) throw new Error("Allocated share exceeds the supported safe integer range.");
    return {
      userId: row.input.userId,
      shareMinor,
      ...(row.input.basisPoints === undefined ? {} : { basisPoints: row.input.basisPoints }),
      ...(row.input.shareUnits === undefined ? {} : { shareUnits: row.input.shareUnits })
    };
  });
  if (result.reduce((sum, row) => sum + BigInt(row.shareMinor), 0n) !== total) {
    throw new Error("Split reconciliation failed.");
  }
  return result;
}

export function calculateSplit(totalMinor: number, method: SplitMethod, inputs: SplitInput[]): CalculatedSplit[] {
  validateTotal(totalMinor);
  validateParticipants(inputs);
  if (method === "equal") return allocateByWeights(totalMinor, inputs, inputs.map(() => 1n));
  if (method === "exact") {
    const result: CalculatedSplit[] = inputs.map(input => {
      // Convert once to a number so TypeScript and the runtime both reject
      // missing, non-numeric, fractional, negative, and unsafe values.
      const shareMinor: number = Number(input.shareMinor);
      if (input.shareMinor === undefined || !Number.isSafeInteger(shareMinor) || shareMinor < 0) {
        throw new Error("Every exact split must contain a non-negative integer paise amount.");
      }
      return { userId: input.userId, shareMinor };
    });
    if (result.reduce((sum, row) => sum + BigInt(row.shareMinor), 0n) !== BigInt(totalMinor)) {
      throw new Error("Exact amounts must add up to the expense total.");
    }
    return result;
  }
  if (method === "percentage") {
    if (inputs.some(input => !Number.isSafeInteger(input.basisPoints) || (input.basisPoints ?? -1) < 0)) {
      throw new Error("Percentages must be non-negative integer basis points.");
    }
    if (inputs.reduce((sum, input) => sum + (input.basisPoints ?? 0), 0) !== 10_000) {
      throw new Error("Percentages must add up to exactly 100%.");
    }
    return allocateByWeights(totalMinor, inputs, inputs.map(input => BigInt(input.basisPoints!)));
  }
  if (inputs.some(input => !Number.isSafeInteger(input.shareUnits) || (input.shareUnits ?? 0) <= 0)) {
    throw new Error("Share units must be positive integers.");
  }
  return allocateByWeights(totalMinor, inputs, inputs.map(input => BigInt(input.shareUnits!)));
}

export function splitEqually(totalMinor: number, participantIds: string[]) {
  return calculateSplit(totalMinor, "equal", participantIds.map(userId => ({ userId })));
}

export function calculateNetBalances(expenses: Array<{ paidBy: string; amountMinor: number; shares: Array<{ userId: string; shareMinor: number }> }>) {
  const balances = new Map<string, bigint>();
  for (const expense of expenses) {
    validateTotal(expense.amountMinor);
    const shareTotal = expense.shares.reduce((sum, share) => sum + BigInt(share.shareMinor), 0n);
    if (shareTotal !== BigInt(expense.amountMinor)) throw new Error("Expense shares do not reconcile with the total.");
    balances.set(expense.paidBy, (balances.get(expense.paidBy) ?? 0n) + BigInt(expense.amountMinor));
    for (const share of expense.shares) {
      if (!Number.isSafeInteger(share.shareMinor) || share.shareMinor < 0) throw new Error("Invalid participant share.");
      balances.set(share.userId, (balances.get(share.userId) ?? 0n) - BigInt(share.shareMinor));
    }
  }
  const result = [...balances.entries()].map(([userId, net]) => {
    const netMinor = Number(net);
    if (!Number.isSafeInteger(netMinor)) throw new Error("Net balance exceeds the supported safe integer range.");
    return { userId, netMinor };
  });
  if (result.reduce((sum, item) => sum + BigInt(item.netMinor), 0n) !== 0n) throw new Error("Net balances do not reconcile to zero.");
  return result;
}
