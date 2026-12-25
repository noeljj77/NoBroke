import { describe, expect, it } from "vitest";
import { findDebt, findPurchase, leftToRefund } from "../../shared/links.ts";
import type { Expense } from "../../shared/schemas.ts";

const make = (change: Partial<Expense>): Expense => ({
  id: "jacket", kind: "spend", amount: 8000, currency: "AED", rate: 25, category: "Shopping", note: "jacket", spentOn: "2026-12-22",
  pace: "normal", refundOf: null, owed: 0, owedBy: "", subscriptionId: null, updatedAt: 1, deleted: false, ...change,
});
const back = (change: Partial<Expense>) => make({ id: "back", kind: "refund", refundOf: "jacket", ...change });

describe("what is left to refund", () => {
  it("goes down with each refund, and never below zero", () => {
    expect(leftToRefund(make({}), [])).toBe(8000);
    expect(leftToRefund(make({}), [back({ amount: 3000 })])).toBe(5000);
    expect(leftToRefund(make({}), [back({}), back({ id: "again" })])).toBe(0);
  });
  it("leaves out the refund being edited", () => {
    expect(leftToRefund(make({}), [back({})], "back")).toBe(8000);
  });
});

describe("matching money back to what it was for", () => {
  it("finds the friend's debt until it is paid", () => {
    const dinner = make({ id: "dinner", note: "dinner", owed: 4500, owedBy: "Omar" });
    expect(findDebt("omar", [dinner])).toBe(dinner);
    expect(findDebt("Sara", [dinner])).toBeUndefined();
    expect(findDebt("Omar", [dinner, back({ kind: "payback", refundOf: "dinner", amount: 4500 })])).toBeUndefined();
  });
  it("finds the purchase with the same name that still has enough left", () => {
    const refund = { note: "Jacket ", amount: 8000, currency: "AED" } as const;
    expect(findPurchase(refund, [make({})])?.id).toBe("jacket");
    expect(findPurchase(refund, [make({}), back({ amount: 1 })])).toBeUndefined();
    expect(findPurchase({ ...refund, note: "" }, [make({ note: "" })])).toBeUndefined();
    expect(findPurchase({ ...refund, currency: "INR" }, [make({})])).toBeUndefined();
  });
});
