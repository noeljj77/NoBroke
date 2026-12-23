import { type Day, monthOf } from "../../shared/dates.ts";
import type { Currency } from "../../shared/money.ts";

const format = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" });
  return (day: Day) => formatter.format(new Date(`${day}T00:00:00Z`));
};
export const longDay = format({ weekday: "long", day: "numeric", month: "long" });
export const shortDay = format({ weekday: "short", day: "numeric", month: "short" });
export const plainDay = format({ day: "numeric", month: "short", year: "numeric" });
export const justMonth = format({ month: "long" });
export const monthName = format({ month: "long", year: "numeric" });

export const PLACES = [
  ["AED", "UAE"],
  ["INR", "India"],
] as const satisfies readonly (readonly [Currency, string])[];
export const placeName = (currency: Currency) => (currency === "AED" ? "the UAE" : "India");
export const zoneOf = (currency: Currency) => (currency === "AED" ? "Asia/Dubai" : "Asia/Kolkata");
export const CURRENCY_NAMES = [
  ["INR", "₹ Rupees"],
  ["AED", "AED Dirhams"],
] as const satisfies readonly (readonly [Currency, string])[];

export function whenIs(days: number, date: string) {
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${days} days, ${date}`;
}

/** Digits for an amount box, such as 45 or 45.50. */
export const toTyped = (minor: number) => (minor % 100 === 0 ? String(minor / 100) : (minor / 100).toFixed(2));

export const inMonth = (month: string) => (item: { spentOn: Day }) => monthOf(item.spentOn) === month;
