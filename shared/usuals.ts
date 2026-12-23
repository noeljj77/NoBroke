import type { Category } from "./categories.ts";
import { addDays, type Day } from "./dates.ts";
import type { Money } from "./money.ts";
import type { Expense } from "./schemas.ts";

export interface Usual extends Money {
  note: string;
  category: Category;
}

/** Things he buys often at the same price, most frequent first. For one-tap repeats. */
export function findUsuals(expenses: Expense[], today: Day, limit = 5): Usual[] {
  const since = addDays(today, -45);
  const found = new Map<string, { usual: Usual; times: number; last: Day }>();
  for (const e of expenses) {
    if (e.deleted || e.kind !== "spend" || e.subscriptionId || e.owed > 0 || e.note === "") continue;
    if (e.spentOn < since || e.spentOn > today) continue;
    const key = `${e.note.toLowerCase()}|${e.amount}|${e.currency}`;
    const seen = found.get(key);
    const newest = !seen || e.spentOn > seen.last;
    found.set(key, {
      usual: newest ? { note: e.note, amount: e.amount, currency: e.currency, category: e.category } : seen.usual,
      times: (seen?.times ?? 0) + 1,
      last: newest ? e.spentOn : seen.last,
    });
  }
  return [...found.values()]
    .filter(({ times }) => times >= 3)
    .sort((a, b) => b.times - a.times || b.last.localeCompare(a.last))
    .slice(0, limit)
    .map(({ usual }) => usual);
}
