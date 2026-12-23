import type { Category } from "./categories.ts";
import { addDays, addMonths, type Day, daysBetween, monthEnd, monthOf, monthStart } from "./dates.ts";
import type { Currency } from "./money.ts";
import { compareMonths, type Entry, spending, totalSpent } from "./stats.ts";

export interface WrappedEntry extends Entry {
  id: string;
  note: string;
  category: Category;
  refundOf: string | null;
}

/** One month told as a story. A part is null when there is not enough to say. All amounts are in one currency. */
export interface Wrapped {
  month: Day;
  finished: boolean;
  total: number;
  purchases: number;
  /** Against last month: all of it, or the same number of days when this month is not over. */
  change: { amount: number; days: number | null } | null;
  /** Biggest first, at most three. */
  categories: { category: Category; amount: number; share: number }[];
  /** What the top category would buy of something he really buys often. */
  worth: { note: string; times: number } | null;
  biggest: { note: string; category: Category; amount: number; day: Day } | null;
  split: { INR: number; AED: number; rupeeShare: number } | null;
  /** Spending per day, from the first day that counts. */
  days: { from: Day; to: Day; spent: Record<Day, number>; busiest: { day: Day; amount: number; purchases: number }; quiet: number } | null;
  subscriptions: { amount: number; count: number; share: number } | null;
}

const share = (part: number, total: number) => Math.min(100, Math.round((part / total) * 100));

/** Something he buys often, and what it usually costs. */
function usual(purchases: WrappedEntry[], currency: Currency) {
  const seen = new Map<string, { note: string; count: number; sum: number }>();
  for (const entry of purchases) {
    const key = entry.note.trim().toLowerCase();
    if (!key) continue;
    const item = seen.get(key) ?? { note: entry.note.trim(), count: 0, sum: 0 };
    item.count += 1;
    item.sum += spending(entry, currency);
    seen.set(key, item);
  }
  const top = [...seen.values()].sort((a, b) => b.count - a.count)[0];
  return top && top.count >= 3 ? { note: top.note, price: top.sum / top.count } : null;
}

/** `entries` must hold the whole month and the one before it. Null when there is nothing to tell. */
export function wrapUp(entries: WrappedEntry[], monthDay: Day, today: Day, currency: Currency): Wrapped | null {
  const from = monthStart(monthDay);
  const end = monthEnd(monthDay);
  const finished = end < today;
  const to = finished ? end : today;
  const month = entries.filter((e) => e.spentOn >= from && e.spentOn <= to);
  // Charges that log themselves are not something he went out and did.
  const purchases = month.filter((e) => e.kind === "spend" && e.subscriptionId === null);
  const total = totalSpent(month, currency, from, to);
  if (month.length === 0 || total <= 0) return null;

  const lastFrom = addMonths(from, -1);
  const lastEntries = entries.filter((e) => monthOf(e.spentOn) === monthOf(lastFrom));
  const same = compareMonths(entries, today, currency);
  const before = finished ? totalSpent(lastEntries, currency, lastFrom, monthEnd(lastFrom)) : same.previous;

  const byCategory = new Map<Category, number>();
  for (const e of month) byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + spending(e, currency));
  const categories = [...byCategory]
    .filter(([, amount]) => amount > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([category, amount]) => ({ category, amount, share: share(amount, total) }));

  const habit = usual([...purchases, ...lastEntries.filter((e) => e.kind === "spend" && e.subscriptionId === null)], currency);
  const times = habit && habit.price > 0 && categories[0] ? Math.floor(categories[0].amount / habit.price) : 0;

  // What a purchase really cost him, after refunds and friends paying back.
  const cost = (e: WrappedEntry) =>
    entries.filter((back) => back.refundOf === e.id).reduce((sum, back) => sum + spending(back, currency), spending(e, currency));
  const [biggest] = purchases.map((e) => ({ note: e.note, category: e.category, amount: cost(e), day: e.spentOn })).sort((a, b) => b.amount - a.amount);

  const native = (code: Currency) => Math.max(0, totalSpent(month.filter((e) => e.currency === code), code, from, to));
  const worthOf = (code: Currency) => Math.max(0, totalSpent(month.filter((e) => e.currency === code), currency, from, to));
  const rupees = worthOf("INR");
  const dirhams = worthOf("AED");

  const charges = month.filter((e) => e.subscriptionId !== null && e.kind === "spend");
  const charged = charges.reduce((sum, e) => sum + spending(e, currency), 0);

  return {
    month: from,
    finished,
    total,
    purchases: purchases.length,
    change: before > 0 ? { amount: (finished ? total : same.current) - before, days: finished ? null : same.days } : null,
    categories,
    worth: habit && times >= 3 ? { note: habit.note, times } : null,
    biggest: purchases.length >= 2 && biggest && biggest.amount > 0 ? biggest : null,
    split: rupees > 0 && dirhams > 0 ? { INR: native("INR"), AED: native("AED"), rupeeShare: share(rupees, rupees + dirhams) } : null,
    days: dayStory(purchases, currency, from, to, finished, lastEntries.length > 0),
    subscriptions: charged > 0 ? { amount: charged, count: charges.length, share: share(charged, total) } : null,
  };
}

function dayStory(purchases: WrappedEntry[], currency: Currency, from: Day, to: Day, finished: boolean, usedBefore: boolean): Wrapped["days"] {
  const spent: Record<Day, number> = {};
  const counts: Record<Day, number> = {};
  for (const e of purchases) {
    spent[e.spentOn] = (spent[e.spentOn] ?? 0) + spending(e, currency);
    counts[e.spentOn] = (counts[e.spentOn] ?? 0) + 1;
  }
  const used = Object.keys(spent).sort();
  const [first] = used;
  const [top] = [...used].sort((a, b) => (spent[b] ?? 0) - (spent[a] ?? 0));
  if (used.length < 2 || !first || !top) return null;
  // In his first month, the days before he started are unknown, not free of spending.
  const start = usedBefore ? from : first;
  // Today is not over, so it cannot be a no-spend day yet.
  const last = finished ? to : addDays(to, -1);
  const quiet = daysBetween(start, last) + 1 - used.filter((day) => day <= last).length;
  return { from: start, to, spent, busiest: { day: top, amount: spent[top] ?? 0, purchases: counts[top] ?? 0 }, quiet };
}
