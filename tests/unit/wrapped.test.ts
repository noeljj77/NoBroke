import { describe, expect, it } from "vitest";
import { wrapUp, type WrappedEntry } from "../../shared/wrapped.ts";

let made = 0;
const entry = (spentOn: string, amount: number, change: Partial<WrappedEntry> = {}): WrappedEntry => ({
  id: `entry-${++made}`,
  kind: "spend",
  amount: amount * 100,
  currency: "AED",
  rate: 25,
  spentOn,
  pace: "normal",
  subscriptionId: null,
  note: "lunch",
  category: "Food",
  refundOf: null,
  ...change,
});
const before = entry("2026-11-05", 50);
const wrap = (entries: WrappedEntry[], month = "2026-12-01", today = "2027-01-04") => wrapUp(entries, month, today, "AED");

describe("Wrapped", () => {
  it("has nothing to tell about an empty month, or one where more came back than went out", () => {
    expect(wrap([before])).toBeNull();
    expect(wrap([entry("2026-12-02", 5), entry("2026-12-03", 9, { kind: "refund" })])).toBeNull();
  });

  it("compares a finished month with all of the last one", () => {
    const wrapped = wrap([before, entry("2026-11-30", 50), entry("2026-12-31", 130)]);
    expect(wrapped).toMatchObject({ finished: true, total: 13000, change: { amount: 3000, days: null } });
  });

  it("compares an unfinished month with the same days", () => {
    const entries = [before, entry("2026-11-30", 500), entry("2026-12-03", 60)];
    expect(wrap(entries, "2026-12-01", "2026-12-10")).toMatchObject({ finished: false, change: { amount: 1000, days: 10 } });
  });

  it("leaves out parts there is not enough for", () => {
    expect(wrap([entry("2026-12-03", 60)])).toMatchObject({ change: null, worth: null, biggest: null, split: null, days: null, subscriptions: null });
  });

  it("takes refunds off categories and off the biggest purchase", () => {
    const shoes = entry("2026-12-02", 300, { note: "shoes", category: "Shopping" });
    const wrapped = wrap([shoes, entry("2026-12-04", 280, { kind: "refund", category: "Shopping", refundOf: shoes.id }), entry("2026-12-05", 90), entry("2026-12-06", 10)]);
    expect(wrapped?.categories).toEqual([
      { category: "Food", amount: 10000, share: 83 },
      { category: "Shopping", amount: 2000, share: 17 },
    ]);
    expect(wrapped?.biggest).toMatchObject({ note: "lunch", amount: 9000 });
  });

  it("measures the top category in something he really buys often", () => {
    const karak = ["2026-12-01", "2026-12-02", "2026-12-03"].map((day) => entry(day, 2, { note: "Karak" }));
    const wrapped = wrap([...karak, entry("2026-12-05", 101, { note: "flight", category: "Travel" })]);
    expect(wrapped?.worth).toEqual({ note: "Karak", times: 50 });
  });

  it("splits rupees and dirhams at each day's own rate", () => {
    const wrapped = wrap([entry("2026-12-02", 1000, { currency: "INR", rate: 20 }), entry("2026-12-03", 150)]);
    expect(wrapped?.split).toEqual({ INR: 100000, AED: 15000, rupeeShare: 25 });
  });

  it("counts no-spend days, ignoring charges that log themselves", () => {
    const rent = entry("2026-12-09", 900, { subscriptionId: "rent-0001", category: "Bills" });
    const entries = [before, entry("2026-12-02", 20), entry("2026-12-02", 20), entry("2026-12-05", 30), rent];
    const wrapped = wrap(entries);
    expect(wrapped?.days).toMatchObject({ from: "2026-12-01", quiet: 29, busiest: { day: "2026-12-02", amount: 4000, purchases: 2 } });
    expect(wrapped?.subscriptions).toEqual({ amount: 90000, count: 1, share: 93 });
    expect(wrapped?.biggest?.amount).toBe(3000);
  });

  it("does not call today, or days before he started, a no-spend day", () => {
    const entries = [entry("2026-12-03", 20), entry("2026-12-05", 30)];
    // The 4th, 6th and 7th. Not the 1st and 2nd, and not today.
    expect(wrap(entries, "2026-12-01", "2026-12-08")?.days).toMatchObject({ from: "2026-12-03", quiet: 3 });
    expect(wrap([before, ...entries], "2026-12-01", "2026-12-08")?.days?.quiet).toBe(5);
    expect(wrap(entries, "2026-12-01", "2026-12-05")?.days?.quiet).toBe(1);
  });
});
