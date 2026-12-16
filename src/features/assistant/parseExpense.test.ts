import { describe, expect, it } from "vitest";
import { parseExpense } from "./parseExpense";

const members = [{ id: "m", name: "Manoj Gowda" }, { id: "a", name: "Anusha KS" }, { id: "r", name: "Ravi" }];
const expense = (text: string) => { const r = parseExpense(text, members, "m"); return r?.kind === "expense" ? r.expense : null; };

describe("chat expense sentences", () => {
  it("reads amount and purpose, split with everyone", () => {
    expect(expense("i paid 900 for food")).toEqual({ amount: 900, title: "Food", category: "food", paidBy: "m", participants: ["m", "a", "r"] });
  });
  it("reads who paid and who shares", () => {
    expect(expense("Anusha paid 500 for cab, split with me")).toMatchObject({ paidBy: "a", participants: ["m", "a"], category: "transport" });
    expect(expense("spent 1,200 on hotel between Ravi and Anusha")).toMatchObject({ amount: 1200, participants: ["a", "r"] });
    expect(expense("add 2k for petrol for everyone")).toMatchObject({ amount: 2000, title: "Petrol", participants: ["m", "a", "r"] });
    expect(expense("450 for tea")).toMatchObject({ amount: 450, title: "Tea" });
  });
  it("asks for a missing amount", () => {
    expect(expense("I paid for dinner")).toMatchObject({ amount: null, title: "Dinner" });
  });
  it("leaves questions and repayments alone", () => {
    expect(parseExpense("who paid the most?", members, "m")).toBeNull();
    expect(parseExpense("how much have we spent", members, "m")).toBeNull();
    expect(parseExpense("Summarize our trip spending", members, "m")).toBeNull();
    expect(parseExpense("I paid Anusha 500", members, "m")).toEqual({ kind: "repayment" });
  });
});
