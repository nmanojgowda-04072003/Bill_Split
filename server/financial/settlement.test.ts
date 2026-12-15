import { describe, expect, it } from "vitest";
import { suggestSettlements } from "./settlement";

describe("suggestSettlements", () => {
  it("settles a zero-sum group with exact integer amounts", () => {
    const result = suggestSettlements([
      {userId:"alice",netMinor:700},
      {userId:"bob",netMinor:-300},
      {userId:"cara",netMinor:-400}
    ]);
    expect(result).toEqual([
      {fromUserId:"bob",toUserId:"alice",amountMinor:300},
      {fromUserId:"cara",toUserId:"alice",amountMinor:400}
    ]);
    expect(result.reduce((sum,t)=>sum+t.amountMinor,0)).toBe(700);
  });
  it("rejects non-zero-sum balances", () => {
    expect(() => suggestSettlements([{userId:"a",netMinor:10},{userId:"b",netMinor:-9}])).toThrow();
  });
  it("rejects duplicate users", () => {
    expect(() => suggestSettlements([{userId:"a",netMinor:0},{userId:"a",netMinor:0}])).toThrow();
  });
  it("returns no transfers when everyone is settled", () => {
    expect(suggestSettlements([{userId:"a",netMinor:0},{userId:"b",netMinor:0}])).toEqual([]);
  });
});
