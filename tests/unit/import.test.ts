import { describe, expect, test } from "vitest";
import { captureId } from "../../shared/capture.ts";
import { guessCategory } from "../../shared/categories.ts";
import { groupByShop, identify, type ImportItem, ruleFor, sortOut, toExpense } from "../../shared/import.ts";
import { rateOn } from "../../shared/money.ts";
import type { Expense, Subscription } from "../../shared/schemas.ts";
import { expenseSchema } from "../../shared/schemas.ts";
import type { StatementPayment } from "../../shared/statement.ts";

const paid = (change: Partial<StatementPayment> = {}): StatementPayment => ({
  amount: 2000,
  currency: null,
  shop: "Example Store",
  toPerson: false,
  paidOn: "2026-11-05",
  reference: null,
  isUpi: false,
  ...change,
});
const answer = { category: "Food" as const, note: "Example Store", owedBy: null };
const logged = (change: Partial<Expense> = {}): Expense => ({ ...toExpense(base, answer, 25, 1000), id: "expense-0001", ...change });
const base: ImportItem = { ...paid(), currency: "INR", id: "imp-00000000" };
const nothing = { expenses: [], ignored: [] };
const ids = (items: { id: string }[]) => items.map((item) => item.id);

describe("fixed IDs", () => {
  test("the same payment gets the same ID, and two alike on one day stay two", async () => {
    const file = [paid(), paid(), paid({ amount: 2100 }), paid({ paidOn: "2026-11-06" }), paid({ shop: "Other" })];
    const first = await identify(file, "INR");
    expect(new Set(ids(first)).size).toBe(5);
    expect(ids(await identify(file, "INR"))).toEqual(ids(first));
  });
  test("a UPI payment has the ID its text message would have had", async () => {
    const upi = paid({ reference: "000000000001", isUpi: true });
    const [item] = await identify([upi, upi], "INR");
    expect(item?.id).toBe(await captureId({ reference: "000000000001", amount: 2000, paidOn: "2026-11-05" }));
    expect(await identify([upi, upi], "INR")).toHaveLength(1);
  });
});

describe("what is new", () => {
  test("bringing in the same file twice adds nothing, and does not ask again about what was left out", async () => {
    const items = await identify([paid(), paid(), paid({ shop: "Mr A Sample", toPerson: true })], "INR");
    const first = sortOut(items, nothing, []);
    expect(first.fresh).toHaveLength(3);
    const expenses = items.map((item) => toExpense(item, item.toPerson ? { ...answer, category: null } : answer, 25, 1000));
    for (const e of expenses) expect(expenseSchema.safeParse(e).success).toBe(true);
    const second = sortOut(items, { expenses, ignored: [] }, []);
    expect([second.fresh.length, second.already.length, second.leftOut.length]).toEqual([0, 2, 1]);
  });

  test("something typed in by hand counts for one payment only", async () => {
    const items = await identify([paid(), paid()], "INR");
    const sorted = sortOut(items, { expenses: [logged({ note: "chai" })], ignored: [] }, []);
    expect(sorted.already.map(({ as }) => as)).toEqual(["chai"]);
    expect(sorted.fresh).toHaveLength(1);
  });
  test.each([
    ["another amount", { amount: 2001 }],
    ["another currency", { currency: "AED" as const }],
    ["another day and name", { spentOn: "2026-11-04", note: "chai" }],
    ["a deleted one", { deleted: true }],
    ["a refund", { kind: "refund" as const }],
  ])("is not confused by %s", async (_, change) => {
    expect(sortOut(await identify([paid()], "INR"), { expenses: [logged(change)], ignored: [] }, []).fresh).toHaveLength(1);
  });
  test("a card payment the bank posted days later", async () => {
    const items = await identify([paid({ paidOn: "2026-11-08" })], "INR");
    expect(sortOut(items, { expenses: [logged({ note: "example lunch" })], ignored: [] }, []).already).toHaveLength(1);
    expect(sortOut(items, { expenses: [logged({ spentOn: "2026-11-04", note: "example lunch" })], ignored: [] }, []).fresh).toHaveLength(1);
  });
  test("subscriptions, whether already logged or about to log themselves", async () => {
    const items = await identify([paid({ paidOn: "2026-11-07", shop: "SMPL*BILLING" })], "INR");
    const charge = logged({ id: "netflix-0001:2026-11-05", subscriptionId: "netflix-0001", note: "Netflix" });
    expect(sortOut(items, { expenses: [charge], ignored: [] }, []).already).toMatchObject([{ as: "Netflix" }]);
    const upcoming = { name: "Netflix", amount: 2000, currency: "INR", cancelledOn: null, nextRenewal: "2026-11-09", deleted: false } as Subscription;
    expect(sortOut(items, nothing, [upcoming]).already).toMatchObject([{ as: "Netflix" }]);
    expect(sortOut(items, nothing, [{ ...upcoming, cancelledOn: "2026-11-01" }]).fresh).toHaveLength(1);
  });
  test("a UPI text already reviewed: added or skipped", async () => {
    const [item] = await identify([paid({ reference: "000000000001", isUpi: true })], "INR");
    if (!item) throw new Error("No item");
    expect(sortOut([item], { expenses: [logged({ id: item.id })], ignored: [] }, []).already).toHaveLength(1);
    expect(sortOut([item], { expenses: [], ignored: [item.id] }, []).leftOut).toHaveLength(1);
  });
});

describe("one question per shop", () => {
  test("groups by who was paid, most frequent first, and guesses what it can", async () => {
    const items = await identify(
      [paid({ shop: "Big One", amount: 900000 }), paid({ shop: "LULU MARKET" }), paid({ shop: "Lulu Market", amount: 1 }), paid({ shop: "Ravi", toPerson: true }), paid({ shop: "" }), paid({ shop: "", amount: 5 })],
      "INR",
    );
    expect(groupByShop(items, [], {}).map((g) => [g.shop, g.items.length, g.guess])).toEqual([["LULU MARKET", 2, "Groceries"], ["Big One", 1, null], ["Ravi", 1, null], ["", 1, null], ["", 1, null]]);
  });
  test("uses earlier answers for a shop, but always asks about a person", async () => {
    const items = await identify([paid(), paid({ shop: "Ravi", toPerson: true })], "INR");
    const guesses = (expenses: Expense[], rules = {}) => groupByShop(items, expenses, rules).map((g) => g.guess);
    expect(guesses([logged({ note: "example store", category: "Study" }), logged({ note: "Ravi" })]).sort()).toEqual(["Study", null]);
    const [shop] = groupByShop(items, [], {});
    const rule = shop && ruleFor(shop, "Fun");
    expect(rule).toEqual({ word: "example store", category: "Fun" });
    expect(guesses([], { "example store": "Fun" })).toContain("Fun");
    // The rule is for the whole name, so typing "example" on its own is not affected.
    expect(guessCategory("example", { "example store": "Fun" })).toBe("Other");
    expect(groupByShop(items, [], {}).map((g) => ruleFor(g, "Food")?.word ?? null)).toEqual(["example store", null]);
  });
  test("can be split into single payments", async () => {
    const items = await identify([paid(), paid(), paid({ shop: "Other" })], "INR");
    expect(groupByShop(items, [], {}, new Set(["shop:example store"])).map((g) => g.items.length)).toEqual([1, 1, 1]);
  });
});

test("becomes an expense, with a friend, left out of safe to spend, or newer than the one it replaces", () => {
  expect(toExpense(base, { ...answer, owedBy: " Asha " }, 25, 1000)).toMatchObject({ owed: 2000, owedBy: "Asha", rate: 25, deleted: false, pace: "normal" });
  expect(toExpense(base, answer, 25, 1000, logged({ updatedAt: 5000 }), false)).toMatchObject({ updatedAt: 5001, pace: "excluded" });
});

test("a day uses its own rate, or the nearest one there is", () => {
  const rates = [{ day: "2026-11-02", rate: 25 }, { day: "2026-11-05", rate: 26 }];
  expect(["2026-10-01", "2026-11-02", "2026-11-04", "2026-11-05", "2026-12-01"].map((day) => rateOn(rates, day))).toEqual([25, 25, 25, 26, 26]);
  expect(rateOn([], "2026-11-02")).toBeUndefined();
});
