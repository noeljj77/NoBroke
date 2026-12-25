import { describe, expect, it } from "vitest";
import { compareMonths, type Entry, monthSoFar, safeToSpend, stillOwed, totalSpent } from "../../shared/stats.ts";

const entry = (change: Partial<Entry>): Entry => ({
  kind: "spend",
  amount: 1000,
  currency: "AED",
  rate: 25,
  spentOn: "2026-12-22",
  pace: "normal",
  subscriptionId: null,
  ...change,
});

// 22 December leaves 10 days, so AED 1,000 is AED 100 a day.
const safe = (entries: Entry[], change = {}) =>
  safeToSpend({
    budget: { amount: 100000, currency: "AED" },
    entries,
    stillToCharge: 0,
    today: "2026-12-22",
    currency: "AED",
    rate: 25,
    ...change,
  });

describe("safe to spend today", () => {
  it("says so when there is no budget", () => {
    expect(safe([], { budget: null })).toEqual({ state: "no-budget" });
  });

  it("follows the formula", () => {
    const entries = [entry({ amount: 20000, spentOn: "2026-12-05" }), entry({ amount: 3000 })];
    expect(safe(entries, { stillToCharge: 10000 })).toEqual({ state: "ok", amount: 4000, share: 7000, daysLeft: 10 });
  });

  it("says how much today is over, separately from the month", () => {
    expect(safe([entry({ amount: 12000 })])).toMatchObject({ state: "over-today", amount: 2000 });
    expect(safe([entry({ amount: 110000, spentOn: "2026-12-02" })])).toMatchObject({
      state: "over-month",
      amount: 10000,
      share: 0,
    });
    expect(safe([entry({ amount: 100100 })])).toMatchObject({ state: "over-month", amount: 100 });
  });

  it("gives everything that is left on the last day", () => {
    expect(safe([], { today: "2026-12-31" })).toMatchObject({ amount: 100000, daysLeft: 1 });
  });

  it("does not let a renewal today wipe out the day", () => {
    expect(safe([entry({ amount: 50000, subscriptionId: "rent" })])).toMatchObject({ state: "ok", amount: 5000 });
  });

  it("spreads a big one-off over the days left, or leaves it out", () => {
    expect(safe([entry({ amount: 50000, pace: "spread" })])).toMatchObject({ state: "ok", amount: 5000 });
    expect(safe([entry({ amount: 5000000, pace: "excluded" })])).toMatchObject({ state: "ok", amount: 10000 });
  });

  it("shares a refund over the days left instead of inflating today", () => {
    expect(safe([entry({ kind: "refund", amount: 10000 })])).toMatchObject({ amount: 11000 });
  });

  it("gives one verdict in both currencies when the rate has moved", () => {
    const budget = { amount: 300000, currency: "INR" };
    const entries = [entry({ amount: 11000, rate: 25 })];
    const rupees = safe(entries, { budget, currency: "INR", rate: 30 });
    const dirhams = safe(entries, { budget, currency: "AED", rate: 30 });
    expect(rupees).toMatchObject({ state: "over-today", amount: 245000 });
    expect(dirhams).toMatchObject({ state: "over-today", amount: 8167 });
  });

  it("does not count something bought and returned today", () => {
    const shoes = { ...entry({ amount: 50000 }), id: "shoes" };
    const back = (change: object) => ({ ...entry({ kind: "refund", amount: 50000 }), refundOf: "shoes", ...change });
    expect(safe([shoes, back({})])).toMatchObject({ state: "ok", amount: 10000, share: 10000 });
    expect(safe([shoes, back({ amount: 45000 })])).toMatchObject({ state: "ok", amount: 5000 });
    // A refund for something older still never inflates today.
    expect(safe([{ ...shoes, spentOn: "2026-12-02" }, back({})])).toMatchObject({ state: "ok", amount: 10000 });
    expect(safe([shoes, back({ refundOf: "other" })])).toMatchObject({ state: "over-today" });
  });

  it("ignores other months, and shows the budget in either currency", () => {
    expect(safe([entry({ spentOn: "2026-11-22", amount: 90000 })])).toMatchObject({ amount: 10000 });
    expect(safe([], { currency: "INR" })).toMatchObject({ amount: 250000 });
  });
});

describe("totals", () => {
  const december = ["AED", "2026-12-01", "2026-12-31"] as const;

  it("counts one-offs in full and takes refunds off", () => {
    const entries = [entry({ pace: "excluded", amount: 9000 }), entry({ kind: "refund", amount: 2000 })];
    expect(totalSpent(entries, ...december)).toBe(7000);
  });

  it("uses each expense's own rate, so a new rate cannot move the past", () => {
    const entries = [entry({ rate: 22 }), entry({ rate: 25 })];
    expect(totalSpent(entries, "INR", "2026-12-01", "2026-12-31")).toBe(22000 + 25000);
  });

  it("keeps what is dated later this month apart, so it matches the comparison", () => {
    const entries = [entry({ spentOn: "2026-12-10", amount: 90000 }), entry({ spentOn: "2026-12-28", amount: 50000 })];
    expect(monthSoFar(entries, "2026-12-25", "AED")).toEqual({ spent: 90000, later: 50000 });
    expect(compareMonths(entries, "2026-12-25", "AED").current).toBe(90000);
    expect(monthSoFar(entries, "2026-12-31", "AED")).toEqual({ spent: 140000, later: 0 });
  });

  it("compares the same number of days, even against a shorter month", () => {
    const entries = [
      entry({ spentOn: "2027-02-10", amount: 100 }),
      entry({ spentOn: "2027-03-28", amount: 10 }),
      entry({ spentOn: "2027-03-31", amount: 1 }),
    ];
    expect(compareMonths(entries, "2027-03-31", "AED")).toEqual({ days: 28, current: 10, previous: 100 });
    expect(compareMonths(entries, "2027-03-09", "AED")).toEqual({ days: 9, current: 0, previous: 0 });
  });
});

describe("paid for a friend", () => {
  const dinner = { owed: 10000, currency: "AED" } as const;

  it("takes part-payments off, in either currency", () => {
    const part = entry({ kind: "payback", amount: 4000 });
    const rupees = entry({ kind: "payback", amount: 100000, currency: "INR" });
    expect(stillOwed(dinner, [])).toBe(10000);
    expect(stillOwed(dinner, [part])).toBe(6000);
    expect(stillOwed(dinner, [part, rupees])).toBe(2000);
  });

  it("never goes below zero", () => {
    expect(stillOwed(dinner, [entry({ kind: "payback", amount: 99999 })])).toBe(0);
  });
});
