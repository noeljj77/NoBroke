import { describe, expect, it } from "vitest";
import { addDays, addMonths, daysBetween, isDay, monthEnd, todayIn } from "../../shared/dates.ts";

describe("dates", () => {
  it("uses the local day, which differs between India and the UAE", () => {
    const now = new Date("2026-12-31T19:00:00Z");
    expect(todayIn("Asia/Dubai", now)).toBe("2026-12-31");
    expect(todayIn("Asia/Kolkata", now)).toBe("2027-01-01");
  });

  it("crosses months, years and leap days", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(daysBetween("2026-12-23", "2027-01-02")).toBe(10);
    expect(monthEnd("2028-02-10")).toBe("2028-02-29");
  });

  it("moves by months in both directions", () => {
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
    expect(addMonths("2027-01-31", -1)).toBe("2026-12-31");
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
  });

  it("knows which dates are real", () => {
    expect(isDay("2028-02-29")).toBe(true);
    for (const text of ["2027-02-29", "2026-13-01", "2026-1-1", "today", ""]) expect(isDay(text)).toBe(false);
  });
});
