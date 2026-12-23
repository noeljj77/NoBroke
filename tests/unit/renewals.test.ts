import { describe, expect, it } from "vitest";
import { chargeId, chargesUntil, type Recurring, stillToCharge, yearlyCost } from "../../shared/renewals.ts";

const netflix: Recurring = {
  amount: 3900,
  currency: "AED",
  cycle: "monthly",
  nextRenewal: "2027-01-31",
  anchorDay: 31,
  cancelledOn: null,
};

describe("renewals", () => {
  it("uses the last day of short months, then goes back to the 31st", () => {
    expect(chargesUntil(netflix, "2027-05-30")).toEqual({
      days: ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"],
      next: "2027-05-31",
    });
  });

  it("handles leap years for monthly and yearly charges", () => {
    expect(chargesUntil({ ...netflix, nextRenewal: "2028-01-31" }, "2028-02-29").days).toContain("2028-02-29");
    const yearly = { cycle: "yearly", nextRenewal: "2028-02-29", anchorDay: 29 } as const;
    expect(chargesUntil(yearly, "2032-03-01").days).toEqual([
      "2028-02-29",
      "2029-02-28",
      "2030-02-28",
      "2031-02-28",
      "2032-02-29",
    ]);
  });

  it("steps through weekly and quarterly charges", () => {
    const from = { nextRenewal: "2026-11-30", anchorDay: 30 };
    expect(chargesUntil({ ...from, cycle: "weekly" }, "2026-12-14").days).toEqual([
      "2026-11-30",
      "2026-12-07",
      "2026-12-14",
    ]);
    expect(chargesUntil({ ...from, cycle: "quarterly" }, "2027-06-01").days).toEqual([
      "2026-11-30",
      "2027-02-28",
      "2027-05-30",
    ]);
  });

  it("does nothing before the date, and nothing on a second run", () => {
    expect(chargesUntil(netflix, "2027-01-30")).toEqual({ days: [], next: "2027-01-31" });
    const { next } = chargesUntil(netflix, "2027-02-10");
    expect(chargesUntil({ ...netflix, nextRenewal: next }, "2027-02-10").days).toEqual([]);
  });

  it("names each charge by its date", () => expect(chargeId("abc", "2027-01-31")).toBe("abc:2027-01-31"));

  it("adds up what is still to charge this month, including several weekly charges", () => {
    const weekly: Recurring = { ...netflix, amount: 1000, cycle: "weekly", nextRenewal: "2027-01-15", anchorDay: 15 };
    const cancelled = { ...netflix, cancelledOn: "2027-01-02" };
    expect(stillToCharge([netflix, weekly, cancelled], "2027-01-10", "AED", 25)).toBe(3900 + 3000);
    expect(stillToCharge([netflix], "2027-01-10", "INR", 25)).toBe(97500);
  });

  it("adds up the yearly cost without cancelled ones", () => {
    const yearly: Recurring = { ...netflix, amount: 150000, currency: "INR", cycle: "yearly" };
    expect(yearlyCost([netflix, yearly, { ...netflix, cancelledOn: "2026-01-01" }], "INR", 25)).toBe(
      3900 * 12 * 25 + 150000,
    );
  });
});
