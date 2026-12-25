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

export type QuickAddProblem = "empty" | "no-amount" | "zero" | "negative" | "too-large" | "other-currency";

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

/** Words that multiply the number before them, and how many zeros they add. */
const ZEROS: [RegExp, number][] = [
  [/k$/i, 3],
  [/la(?:kh|c)s?$/i, 5],
  [/cr(?:ores?)?$/i, 7],
];
const MANY = "\\s*(?:lakhs?|lacs?|crores?|cr)";
/** Money he does not track here. Saving it as dirhams or rupees would be wrong. */
const OTHER = "(?!₹)\\p{Sc}|(?<![\\p{L}\\p{N}])(?:usd|eur|gbp|sar|qar|omr|kwd|bhd|pkr|dollars?|euros?|riyals?)(?![\\p{L}\\p{N}])";
const OTHER_BEFORE = new RegExp(`(?:${OTHER})\\s*$`, "iu");
const OTHER_AFTER = new RegExp(`^\\s*(?:${OTHER})`, "iu");

// The currency is tried before the number first, then after it.
const AMOUNT = new RegExp(
  `${NOT_AFTER}(?:(?<before>${CURRENCY})\\s*(?<n1>${NUMBER})(?<k1>k|${MANY})?|(?<n2>${NUMBER})(?<k2>\\s?k|${MANY})?(?:\\s*(?<after>${CURRENCY}))?)${NOT_BEFORE}`,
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

/** "1.25" with five more zeros is 1,25,000. Moves the dot in the text, so no digit is rounded away. */
function withZeros(number: string, zeros: number) {
  const [whole = "", decimals = ""] = number.replaceAll(",", "").split(".");
  return toMinor(`${whole}${decimals.slice(0, zeros).padEnd(zeros, "0")}.${decimals.slice(zeros)}`) ?? 0;
}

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
    const many = k1 ?? k2;
    const typed = before ?? after;
    const end = match.index + match[0].length;
    return {
      amount: withZeros(n1 ?? n2 ?? "", (many && ZEROS.find(([word]) => word.test(many))?.[1]) || 0),
      currency: typed ? currencyOf(typed) : null,
      isOther: !typed && (OTHER_BEFORE.test(text.slice(0, match.index)) || OTHER_AFTER.test(text.slice(end))),
      start: match.index,
      length: match[0].length,
    };
  });
  if (found.length === 0) return { ok: false, problem: "no-amount" };

  const marked = found.findIndex((item) => item.currency !== null);
  const other = found.findIndex((item) => item.isOther);
  const automatic = marked >= 0 ? marked : other >= 0 ? other : found.length - 1;
  const choice = context.choice !== undefined && found[context.choice] ? context.choice : automatic;
  const chosen = found[choice];
  if (!chosen) return { ok: false, problem: "no-amount" };
  if (chosen.isOther) return { ok: false, problem: "other-currency" };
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
