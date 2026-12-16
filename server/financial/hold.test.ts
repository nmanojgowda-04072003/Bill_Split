import { describe, expect, it } from "vitest";
import { holdPending, suggestSettlements } from "./settlement";

const balances = [{ userId: "a", netMinor: 600 }, { userId: "b", netMinor: -300 }, { userId: "c", netMinor: -300 }];
const plan = (pending: Parameters<typeof holdPending>[1]) => suggestSettlements(holdPending(balances, pending));

describe("payments waiting for confirmation", () => {
  it("are not suggested again, and leave other people's amounts alone", () => {
    expect(plan([{ fromUserId: "b", toUserId: "a", amountMinor: 300 }])).toEqual([{ fromUserId: "c", toUserId: "a", amountMinor: 300 }]);
  });
  it("leave only the unpaid part when partial", () => {
    expect(plan([{ fromUserId: "b", toUserId: "a", amountMinor: 100 }])).toContainEqual({ fromUserId: "b", toUserId: "a", amountMinor: 200 });
  });
  it("never ask the receiver to pay when the amount is more than what is now owed", () => {
    expect(plan([{ fromUserId: "b", toUserId: "a", amountMinor: 900 }])).toEqual([{ fromUserId: "c", toUserId: "a", amountMinor: 300 }]);
  });
  it("are ignored if the payer no longer owes anything", () => {
    expect(plan([{ fromUserId: "a", toUserId: "b", amountMinor: 50 }])).toEqual(suggestSettlements(balances));
  });
});

describe("a stale hold after balances change", () => {
  it("never suggests more than the database will accept", () => {
    // the receiver is owed 92050; a leftover pending payment from them must not inflate that to 129920
    const now = [{ userId: "me", netMinor: 92050 }, { userId: "other", netMinor: -129920 }, { userId: "friend", netMinor: 37870 }];
    const transfers = suggestSettlements(holdPending(now, [{ fromUserId: "me", toUserId: "friend", amountMinor: 37870 }]));
    expect(transfers.find(t => t.toUserId === "me")?.amountMinor).toBe(92050);
  });
});
