import { captureId } from "./capture.ts";
import { type Category, type CategoryRules, guessCategory, noteWords } from "./categories.ts";
import { type Day, daysBetween } from "./dates.ts";
import { hashText } from "./hash.ts";
import type { Currency } from "./money.ts";
import { findRenewal } from "./renewals.ts";
import type { Expense, Subscription } from "./schemas.ts";
import type { StatementPayment } from "./statement.ts";

export interface ImportItem extends StatementPayment {
  currency: Currency;
  /** Always the same for the same payment, so bringing in a file twice changes nothing. */
  id: string;
}

/** Gives every payment its fixed ID. `currency` is used where the statement does not say. */
export async function identify(payments: StatementPayment[], currency: Currency): Promise<ImportItem[]> {
  const seen = new Map<string, number>();
  const items = await Promise.all(
    payments.map(async (payment) => {
      const item = { ...payment, currency: payment.currency ?? currency };
      const { amount, paidOn, reference } = item;
      if (payment.isUpi && reference) return { ...item, id: await captureId({ amount, paidOn, reference }) };
      const key = [paidOn, amount, item.currency, item.shop.toLowerCase(), reference ?? ""].join("|");
      // Two teas at the same stall on the same day are two payments.
      const count = (seen.get(key) ?? 0) + 1;
      seen.set(key, count);
      return { ...item, id: `imp-${(await hashText(`${key}|${count}`)).slice(0, 32)}` };
    }),
  );
  return [...new Map(items.map((item) => [item.id, item])).values()];
}

/** What NoBroke already has around the dates of a statement. */
export interface History {
  /** With deleted ones too. */
  expenses: Expense[];
  /** UPI payments he already said were not spending. */
  ignored: string[];
  rates: { day: Day; rate: number }[];
}

export interface Sorted {
  fresh: ImportItem[];
  /** Already logged, with what it matches. */
  already: { item: ImportItem; as: string }[];
  /** Left out or deleted before. */
  leftOut: ImportItem[];
}

/** Banks can post a card payment a few days after the shop took it. */
const DRIFT = 3;

const shareWord = (a: string, b: string) => {
  const words = new Set(noteWords(a).filter((word) => word.length > 2));
  return noteWords(b).some((word) => words.has(word));
};

/** Separates what is new from what NoBroke already has. Each expense can only account for one payment. */
export function sortOut(items: ImportItem[], history: Pick<History, "expenses" | "ignored">, subscriptions: Subscription[]): Sorted {
  const sorted: Sorted = { fresh: [], already: [], leftOut: [] };
  const known = new Map(history.expenses.map((e) => [e.id, e]));
  const ignored = new Set(history.ignored);
  const pool = new Set(history.expenses.filter((e) => !e.deleted && e.kind === "spend"));

  const unknown: ImportItem[] = [];
  for (const item of items) {
    const same = known.get(item.id);
    if (same) pool.delete(same);
    if (same && !same.deleted) sorted.already.push({ item, as: same.note || same.category });
    else unknown.push(item);
  }
  const upcoming = subscriptions.filter((s) => !s.deleted);
  // A match on the day itself is surer than one a few days away, so every item gets that chance first.
  const match = (list: ImportItem[], isSame: (item: ImportItem, e: Expense) => boolean) =>
    list.filter((item) => {
      const twin = [...pool].find((e) => e.amount === item.amount && e.currency === item.currency && isSame(item, e));
      if (!twin) return true;
      pool.delete(twin);
      sorted.already.push({ item, as: twin.note || twin.category });
      return false;
    });
  const sameDay = match(unknown, (item, e) => e.spentOn === item.paidOn);
  const near = match(
    sameDay,
    (item, e) => Math.abs(daysBetween(e.spentOn, item.paidOn)) <= DRIFT && (e.subscriptionId !== null || shareWord(e.note, item.shop)),
  );
  for (const item of near) {
    const renewal = findRenewal(item, upcoming);
    if (renewal) {
      upcoming.splice(upcoming.indexOf(renewal), 1);
      sorted.already.push({ item, as: renewal.name });
    } else if (known.has(item.id) || ignored.has(item.id)) sorted.leftOut.push(item);
    else sorted.fresh.push(item);
  }
  return sorted;
}

export interface ImportGroup {
  key: string;
  shop: string;
  toPerson: boolean;
  items: ImportItem[];
  /** What it probably was. Null means he has to be asked. */
  guess: Category | null;
}

/** Puts payments to the same shop or person together, most frequent first. Groups in `split` become single payments. */
export function groupByShop(items: ImportItem[], expenses: Expense[], rules: CategoryRules, split: ReadonlySet<string> = new Set()): ImportGroup[] {
  const groups = new Map<string, ImportItem[]>();
  for (const item of items) {
    const key = item.shop === "" ? item.id : `${item.toPerson ? "person" : "shop"}:${item.shop.toLowerCase()}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const before = new Map<string, Category>();
  for (const e of expenses) if (!e.deleted && e.kind === "spend") before.set(e.note.toLowerCase(), e.category);
  const total = (list: ImportItem[]) => list.reduce((sum, item) => sum + item.amount, 0);
  return [...groups]
    .sort(([, a], [, b]) => b.length - a.length || total(b) - total(a))
    .flatMap(([key, list]) => {
      const { shop = "", toPerson = false } = list[0] ?? {};
      const likely = before.get(shop.toLowerCase()) ?? guessCategory(shop, rules);
      // A person can be anything, so he is always asked. So is anything that only matched "Other".
      const guess = toPerson || shop === "" || likely === "Other" ? null : likely;
      const group = { shop, toPerson, guess };
      return split.has(key) ? list.map((item) => ({ ...group, key: item.id, items: [item], guess: null })) : [{ ...group, key, items: list }];
    });
}

export interface ImportAnswer {
  /** Null leaves these payments out of spending. */
  category: Category | null;
  note: string;
  /** Who will pay it back, or null if nobody will. */
  owedBy: string | null;
}

/** The expense a payment becomes. One he left out is kept as deleted, so the same file does not ask again. */
export function toExpense(item: ImportItem, answer: ImportAnswer, rate: number, now: number, previous?: Expense, countsToday = true): Expense {
  const left = answer.category === null;
  return {
    id: item.id,
    kind: "spend",
    amount: item.amount,
    currency: item.currency,
    rate,
    category: answer.category ?? "Other",
    note: answer.note.trim().slice(0, 200),
    spentOn: item.paidOn,
    pace: countsToday ? "normal" : "excluded",
    refundOf: null,
    owed: left || answer.owedBy === null ? 0 : item.amount,
    owedBy: left ? "" : (answer.owedBy ?? "").trim().slice(0, 60),
    subscriptionId: null,
    updatedAt: Math.max(now, (previous?.updatedAt ?? 0) + 1),
    deleted: left,
  };
}

/** The longest name a rule can hold. */
const LONGEST = 40;

/** Remembers a shop by its whole name, so it needs no question next time. */
export const ruleFor = (group: ImportGroup, category: Category) =>
  group.toPerson || group.shop === "" || group.shop.length > LONGEST ? null : { word: group.shop.toLowerCase(), category };
