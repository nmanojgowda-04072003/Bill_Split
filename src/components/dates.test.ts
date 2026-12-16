import { describe, expect, it } from "vitest";
import { addDays, addMonths, fromKey, monthGrid, toKey } from "./dates";

describe("calendar dates", () => {
  it("round-trips a date without shifting the day", () => expect(toKey(fromKey("2026-12-31")!)).toBe("2026-12-31"));
  it("rejects invalid input", () => { expect(fromKey("2026-02-31")).toBeNull(); expect(fromKey("")).toBeNull(); });
  it("moves across month and year ends", () => {
    expect(toKey(addDays(fromKey("2026-12-31")!, 1))).toBe("2027-01-01");
    expect(toKey(addMonths(fromKey("2026-12-31")!, 1))).toBe("2027-01-01");
  });
  it("builds six Monday-first weeks containing the whole month", () => {
    const grid = monthGrid(fromKey("2026-12-01")!);
    expect(grid).toHaveLength(42);
    expect(grid[0].getDay()).toBe(1);
    expect(grid.map(toKey)).toContain("2026-12-31");
  });
});
