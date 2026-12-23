import { type Category, type CategoryRules, guessCategory } from "./categories.ts";
import { addDays, type Day } from "./dates.ts";
import { type Currency, MAX_AMOUNT, type Money, toMinor } from "./money.ts";

export type EntryKind = "spend" | "refund" | "payback";

export interface QuickAdd extends Money {
  ok: true;
  kind: EntryKind;
  category: Category;
  note: string;
  day: Day;
}

export type QuickAddProblem = "empty" | "no-amount" | "zero" | "negative" | "too-large";

export type QuickAddResult =
  | (QuickAdd & {
      /** How many numbers could be the amount. Above 1, tapping the preview can swap. */
      choices: number;
      /** Which one was used. Pass another as `choice` to swap. */
      choice: number;
    })
  | { ok: false; problem: QuickAddProblem };

export interface QuickAddContext {
  /** Used when no currency is typed. */
  currency: Currency;
  today: Day;
  rules?: CategoryRules;
  choice?: number;
}

const CURRENCY = "₹|rs\\.?|inr|rupees?|aed|dhs?\\.?|dirhams?";
const NUMBER = "\\d{1,3}(?:,\\d{2,3})*,\\d{3}(?:\\.\\d+)?|\\d+(?:\\.\\d+)?|\\.\\d+";
const NOT_AFTER = "(?<![\\p{L}\\p{N}.,])";
const NOT_BEFORE = "(?![\\p{L}\\p{N}]|[.,]\\d)";

// The currency is tried before the number first, then after it. "k" means thousand.
const AMOUNT = new RegExp(
  `${NOT_AFTER}(?:(?<before>${CURRENCY})\\s*(?<n1>${NUMBER})(?<k1>k)?|(?<n2>${NUMBER})(?<k2>\\s?k)?(?:\\s*(?<after>${CURRENCY}))?)${NOT_BEFORE}`,
  "giu",
);
const NEGATIVE = new RegExp(`(?:^|\\s)[-−](?:(?:${CURRENCY})\\s*)?\\.?\\d`, "iu");

const DATES: [RegExp, number][] = [
  [/\bday before yesterday\b/i, -2],
  [/\byesterday\b/i, -1],
  [/\btoday\b/i, 0],
];

const KINDS: [RegExp, EntryKind][] = [
  [/\bpaid (?:me )?back\b/i, "payback"],
  [/\brefund(?:ed)?\b/i, "refund"],
];

const currencyOf = (text: string): Currency => (/^[ad]/i.test(text) ? "AED" : "INR");

const cut = (text: string, start: number, length: number) =>
  `${text.slice(0, start)} ${text.slice(start + length)}`;

/** Finds the first matching phrase, and removes it from the text. */
function take<T>(text: string, options: [RegExp, T][], fallback: T): [T, string] {
  for (const [pattern, value] of options) {
    const match = pattern.exec(text);
    if (match) return [value, cut(text, match.index, match[0].length)];
  }
  return [fallback, text];
}

export function parseQuickAdd(input: string, context: QuickAddContext): QuickAddResult {
  if (input.trim() === "") return { ok: false, problem: "empty" };
  if (NEGATIVE.test(input)) return { ok: false, problem: "negative" };

  const [offset, withoutDate] = take(input, DATES, 0);
  const [kind, text] = take(withoutDate, KINDS, "spend");

  const found = [...text.matchAll(AMOUNT)].map((match) => {
    const { before, after, n1, n2, k1, k2 } = match.groups ?? {};
    const minor = toMinor(n1 ?? n2 ?? "") ?? 0;
    const typed = before ?? after;
    return {
      amount: k1 || k2 ? minor * 1000 : minor,
      currency: typed ? currencyOf(typed) : null,
      start: match.index,
      length: match[0].length,
    };
  });
  if (found.length === 0) return { ok: false, problem: "no-amount" };

  const marked = found.findIndex((item) => item.currency !== null);
  const automatic = marked >= 0 ? marked : found.length - 1;
  const choice = context.choice !== undefined && found[context.choice] ? context.choice : automatic;
  const chosen = found[choice];
  if (!chosen) return { ok: false, problem: "no-amount" };
  if (chosen.amount === 0) return { ok: false, problem: "zero" };
  if (chosen.amount > MAX_AMOUNT) return { ok: false, problem: "too-large" };

  const note = cut(text, chosen.start, chosen.length).replace(/\s+/g, " ").replace(/^[\s\-–:,]+|[\s\-–:,]+$/g, "");
  return {
    ok: true,
    kind,
    amount: chosen.amount,
    currency: chosen.currency ?? context.currency,
    category: guessCategory(note, context.rules),
    note,
    day: addDays(context.today, offset),
    choices: found.length,
    choice,
  };
}
