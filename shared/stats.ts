import { addDays, addMonths, type Day, daysInMonth, makeDay, monthEnd, monthOf, monthStart, parts } from "./dates.ts";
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

/** What this month came to up to today, and what he has dated later in it. */
export const monthSoFar = (entries: Entry[], today: Day, currency: Currency) => ({
  spent: totalSpent(entries, currency, monthStart(today), today),
  later: totalSpent(entries, currency, addDays(today, 1), monthEnd(today)),
});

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

/**
 * Worked out in the budget's own currency, and only then shown in another. Otherwise
 * a new rate could put him over budget in one currency and not in the other.
 */
export function safeToSpend(input: {
  budget: Money | null;
  entries: (Entry & { id?: string; refundOf?: string | null })[];
  /** From `stillToCharge`, in the budget's currency. */
  stillToCharge: number;
  today: Day;
  /** What to show the answer in. */
  currency: Currency;
  /** Today's rate, used only to show the answer in that currency. */
  rate: number;
}): SafeToSpend {
  const { budget, entries, today, currency, rate } = input;
  if (!budget) return { state: "no-budget" };

  const isEveryday = (entry: Entry) =>
    entry.kind === "spend" && entry.pace === "normal" && entry.subscriptionId === null && entry.spentOn === today;
  const boughtToday = new Set(entries.filter(isEveryday).map((entry) => entry.id));
  let settled = 0;
  let spentToday = 0;
  for (const entry of entries) {
    if (monthOf(entry.spentOn) !== monthOf(today) || entry.pace === "excluded") continue;
    // Bought and returned on the same day is not spending. Any other money back is shared over the days left.
    const returned = Boolean(entry.refundOf) && entry.spentOn === today && boughtToday.has(entry.refundOf ?? undefined);
    if (isEveryday(entry) || returned) spentToday += spending(entry, budget.currency);
    else settled += spending(entry, budget.currency);
  }
  settled += Math.min(0, spentToday);
  spentToday = Math.max(0, spentToday);

  const daysLeft = parts(monthEnd(today)).day - parts(today).day + 1;
  const show = (amount: number) => convert({ amount, currency: budget.currency }, currency, rate);
  const pool = budget.amount - settled - input.stillToCharge;
  const share = Math.max(0, Math.floor(pool / daysLeft));
  if (pool - spentToday < 0) {
    return { state: "over-month", amount: Math.max(1, show(spentToday - pool)), share: show(share), daysLeft };
  }
  const left = share - spentToday;
  return left < 0
    ? { state: "over-today", amount: Math.max(1, show(-left)), share: show(share), daysLeft }
    : { state: "ok", amount: show(left), share: show(share), daysLeft };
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
