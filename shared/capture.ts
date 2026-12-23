import { addDays, type Day, isDay, makeDay } from "./dates.ts";
import { hashText } from "./hash.ts";
import { type Currency, MAX_AMOUNT, type Money, toMinor } from "./money.ts";

export interface Payment extends Money {
  shop: string;
  /** Paid to a person, not a shop, so it may be a friend or his own account. */
  toPerson: boolean;
  paidOn: Day;
  /** The bank's own number for this payment. Used to spot repeats, never stored as it is. */
  reference: string | null;
}

export type Reading = { ok: true; payment: Payment } | { ok: false; reason: "ignored" | "unreadable" };

const ignored: Reading = { ok: false, reason: "ignored" };
const unreadable: Reading = { ok: false, reason: "unreadable" };

/** EXAMPLE STORE becomes Example Store. Names already in mixed case are left alone. */
export function tidyName(text: string): string {
  const name = text.replace(/\s+/g, " ").trim().slice(0, 60);
  if (/\p{Ll}{2}/u.test(name)) return name;
  return name.replace(/[\p{L}\p{M}']+/gu, (word) => word.charAt(0) + word.slice(1).toLowerCase());
}

const usable = (minor: number | null): minor is number => minor !== null && minor > 0 && minor <= MAX_AMOUNT;

/** Reads an Axis Bank debit text. */
export function readBankText(text: string, today: Day): Reading {
  if (/\b(?:otp|one[- ]time|requested|will be debited|due|failed|declined|reversed)\b/i.test(text)) return ignored;
  const money = /(?:\bINR|\bRs\.?|₹)\s*([\d,]+(?:\.\d+)?)\s+(?:has been |is |was )?debited\b/i.exec(text);
  if (!money) return /\bcredited\b|\bbalance\b/i.test(text) ? ignored : unreadable;
  const amount = toMinor(money[1] ?? "");
  if (!usable(amount)) return unreadable;

  // The date is DD-MM-YY in India, whatever country he is in now.
  const date = /\b(\d{2})-(\d{2})-(?:20)?(\d{2})\b/.exec(text);
  const written = date ? makeDay(2000 + Number(date[3]), Number(date[2]), Number(date[1])) : "";
  const believable = isDay(written) && written <= addDays(today, 1) && written >= addDays(today, -60);

  // Shortcuts may join the lines together, so the name also ends at the warning after it.
  const upi = /\bUPI\/(P2[AM])\/(\d{6,})\/(.*?)(?=\s*(?:\r|\n|Not you\?|$))/i.exec(text);
  return {
    ok: true,
    payment: {
      amount,
      currency: "INR",
      shop: tidyName(upi?.[3] ?? ""),
      toPerson: upi?.[1]?.toUpperCase() === "P2A",
      paidOn: believable ? written : today,
      reference: upi?.[2] ?? null,
    },
  };
}

const DIRHAM = /AED|DHS?\b|د\.?\s?إ|\u20C3/iu;
const RUPEE = /INR|₹|\bRs\b/iu;

/** Reads what Wallet says about an Apple Pay payment. */
export function readWallet(input: { shop: string; amount: string }, usual: Currency, today: Day): Reading {
  const text = input.amount.replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660)).replaceAll("٫", ".").replaceAll("٬", ",");
  if (/\b(?:declined|refund(?:ed)?|failed|cancell?ed|received)\b/i.test(`${text} ${input.shop}`)) return ignored;
  const numbers = text.match(/\d[\d,]*(?:\.\d+)?/g) ?? [];
  if (numbers.length !== 1) return unreadable;
  const currency = DIRHAM.test(text) ? "AED" : RUPEE.test(text) ? "INR" : /[\p{Sc}]|\b[A-Z]{3}\b/u.test(text) ? null : usual;
  const amount = toMinor(numbers[0] ?? "");
  if (currency === null || !usable(amount)) return unreadable;
  return {
    ok: true,
    payment: { amount, currency, shop: tidyName(input.shop), toPerson: false, paidOn: today, reference: null },
  };
}

/** The same UPI payment always gets the same ID, whether it came from a text or a statement. */
export const captureId = async ({ reference, amount, paidOn }: { reference: string; amount: number; paidOn: Day }) =>
  `cap-${(await hashText(`${reference}|${amount}|${paidOn}`)).slice(0, 32)}`;

/** An expense or capture that is probably the same payment. */
export function findTwin<T extends Money & { id: string }>(payment: Money & { id: string; paidOn: Day }, others: T[], dayOf: (item: T) => Day): T | undefined {
  return others.find(
    (item) =>
      item.id !== payment.id &&
      item.amount === payment.amount &&
      item.currency === payment.currency &&
      dayOf(item) === payment.paidOn,
  );
}
