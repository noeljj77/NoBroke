import { describe, expect, it } from "vitest";
import { remindersFor } from "../../shared/reminders.ts";
import type { Subscription } from "../../shared/schemas.ts";

const item = (change: Partial<Subscription> = {}): Subscription => ({
  id: "stream-0001", kind: "subscription", name: "Stream", amount: 3900, currency: "AED", category: "Subscriptions", cycle: "monthly",
  nextRenewal: "2027-03-12", anchorDay: 12, trial: false, cancelBy: null, cancelUrl: null, cancelledOn: null, updatedAt: 1, deleted: false, ...change,
});
const titles = (s: Subscription, today: string, sent: string[] = []) => remindersFor([s], today, new Set(sent)).map((r) => r.title);

describe("reminders", () => {
  it("says so 2 days before, and not sooner", () => {
    expect(titles(item(), "2027-03-09")).toEqual([]);
    expect(titles(item(), "2027-03-10")).toEqual(["Stream charges AED\u00a039 on Friday"]);
  });

  it("catches up after a missed morning, but never repeats one", () => {
    expect(titles(item(), "2027-03-11")).toEqual(["Stream charges AED\u00a039 tomorrow"]);
    expect(titles(item(), "2027-03-11", ["charge:stream-0001:2027-03-12"])).toEqual([]);
  });

  it("warns before a trial turns into a charge", () => {
    expect(remindersFor([item({ trial: true })], "2027-03-10")).toEqual([
      { id: "trial:stream-0001:2027-03-12", title: "Stream trial ends on Friday", body: "Cancel before then, or it charges AED\u00a039.", open: "subscription=stream-0001" },
    ]);
  });

  it("puts the cancel by date first, one a morning", () => {
    const s = item({ cancelBy: "2027-03-11" });
    const [first] = remindersFor([s], "2027-03-10");
    expect(first).toMatchObject({ title: "Last day to cancel Stream is tomorrow", body: "Keep it and it charges AED\u00a039 on 12 March." });
    expect(titles(s, "2027-03-11", [first?.id ?? ""])).toEqual(["Stream charges AED\u00a039 tomorrow"]);
  });

  it("is quiet about anything cancelled or deleted", () => {
    expect(titles(item({ cancelledOn: "2027-03-01" }), "2027-03-10")).toEqual([]);
    expect(titles(item({ deleted: true }), "2027-03-10")).toEqual([]);
  });

  it("reminds again for the next charge, with a new date", () => {
    expect(titles(item({ nextRenewal: "2027-04-12" }), "2027-04-10", ["charge:stream-0001:2027-03-12"])).toHaveLength(1);
  });
});
