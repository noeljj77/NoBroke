import { addMonths, type Day, daysInMonth, makeDay, monthEnd, monthOf, monthStart, parts } from "./dates.ts";
import { convert, type Currency, type Money } from "./money.ts";
import type { EntryKind } from "./quick-add.ts";

/**
 * How an expense affects "safe to spend today". It always counts in the month's total.
 * normal: on its own day. spread: across the rest of the month. excluded: not at all.
 */
export const PACES = ["normal", "spread", "excluded"] as const;
export type Pace = (typeof PACES)[number];

export interface Entry extends Money {
  kind: EntryKind;
  /** Rupees per dirham on the day it was logged. */
  rate: number;
  spentOn: Day;
  pace: Pace;
  subscriptionId: string | null;
}

/** What an entry adds to spending. Money that came back is negative. */
export function spending(entry: Entry, currency: Currency): number {
  const value = convert(entry, currency, entry.rate);
  return entry.kind === "spend" ? value : 0 - value;
}

export function totalSpent(entries: Entry[], currency: Currency, from: Day, to: Day): number {
  let total = 0;
  for (const entry of entries) {
    if (entry.spentOn >= from && entry.spentOn <= to) total += spending(entry, currency);
  }
  return total;
}

export type SafeToSpend =
  | { state: "no-budget" }
  | {
      /** over-today: today went past its share. over-month: the month's money is gone. */
      state: "ok" | "over-today" | "over-month";
      /** Left for today, or how much over. Never negative. */
      amount: number;
      /** Today's share before anything was bought today. */
      share: number;
      daysLeft: number;
    };

export function safeToSpend(input: {
  budget: Money | null;
  entries: Entry[];
  /** From `stillToCharge`, in the same currency. */
  stillToCharge: number;
  today: Day;
  currency: Currency;
  /** Today's rate, used only to show the budget in this currency. */
  rate: number;
}): SafeToSpend {
  const { budget, entries, today, currency, rate } = input;
  if (!budget) return { state: "no-budget" };

  let settled = 0;
  let spentToday = 0;
  for (const entry of entries) {
    if (monthOf(entry.spentOn) !== monthOf(today) || entry.pace === "excluded") continue;
    const everyday =
      entry.kind === "spend" &&
      entry.pace === "normal" &&
      entry.subscriptionId === null &&
      entry.spentOn === today;
    if (everyday) spentToday += spending(entry, currency);
    else settled += spending(entry, currency);
  }

  const daysLeft = parts(monthEnd(today)).day - parts(today).day + 1;
  const pool = convert(budget, currency, rate) - settled - input.stillToCharge;
  const share = Math.max(0, Math.floor(pool / daysLeft));
  if (pool - spentToday < 0) {
    return { state: "over-month", amount: spentToday - pool, share, daysLeft };
  }
  const left = share - spentToday;
  return { state: left < 0 ? "over-today" : "ok", amount: Math.abs(left), share, daysLeft };
}

/** This month so far against the same number of days last month. */
export function compareMonths(entries: Entry[], today: Day, currency: Currency) {
  const { year, month, day } = parts(today);
  const lastStart = addMonths(monthStart(today), -1);
  const last = parts(lastStart);
  const days = Math.min(day, daysInMonth(last.year, last.month));
  return {
    days,
    current: totalSpent(entries, currency, monthStart(today), makeDay(year, month, days)),
    previous: totalSpent(entries, currency, lastStart, makeDay(last.year, last.month, days)),
  };
}

/**
 * What a friend still owes, in the currency he paid in. Each payback counts at
 * the rate on the day it arrived. Never below zero.
 */
export function stillOwed(expense: { owed: number; currency: Currency }, paybacks: Entry[]): number {
  let owed = expense.owed;
  for (const payback of paybacks) owed -= convert(payback, expense.currency, payback.rate);
  return Math.max(0, owed);
}
