export const CURRENCIES = ["INR", "AED"] as const;
export type Currency = (typeof CURRENCIES)[number];

/** An amount in whole minor units: paise for INR, fils for AED. */
export interface Money {
  amount: number;
  currency: Currency;
}

/** Largest single amount accepted: one billion rupees or dirhams. */
export const MAX_AMOUNT = 100_000_000_000;

/**
 * Turns typed digits such as "1,250.5" into minor units.
 * Works on the text itself, so 1.005 never suffers from decimal rounding.
 * Commas may only group thousands, so "12,50" is refused instead of becoming 1250.
 */
export function toMinor(text: string): number | null {
  const match = /^(\d*|\d{1,3}(?:,\d{2,3})*,\d{3})(?:\.(\d*))?$/.exec(text.trim());
  if (!match) return null;
  const whole = (match[1] ?? "").replaceAll(",", "");
  const decimals = match[2] ?? "";
  if (whole === "" && decimals === "") return null;
  const cents = Number(decimals.slice(0, 2).padEnd(2, "0"));
  const roundUp = Number(decimals[2] ?? "0") >= 5 ? 1 : 0;
  return Number(whole || "0") * 100 + cents + roundUp;
}

/** What to say about an amount that could not be read. */
export const amountProblem = (text: string, otherwise: string) =>
  text.includes(",") && toMinor(text) === null ? "Use a dot for the decimals, such as 12.50." : otherwise;

/** Converts for display. `rate` is always rupees per dirham. */
export function convert(money: Money, to: Currency, rate: number): number {
  if (!Number.isFinite(rate) || rate <= 0) throw new RangeError("The rate must be above zero.");
  if (money.currency === to) return money.amount;
  return Math.round(to === "INR" ? money.amount * rate : money.amount / rate);
}

/**
 * Keeps an amount worth the same in the other currency. A whole amount is used when it is
 * worth exactly as much, so switching there and back gives what he typed.
 */
export function switchCurrency(money: Money, to: Currency, rate: number): Money {
  if (money.currency === to) return money;
  const exact = Math.max(1, convert(money, to, rate));
  const whole = { amount: Math.round(exact / 100) * 100, currency: to };
  return whole.amount > 0 && convert(whole, money.currency, rate) === money.amount ? whole : { amount: exact, currency: to };
}

const grouping = {
  INR: new Intl.NumberFormat("en-IN"),
  AED: new Intl.NumberFormat("en-US"),
};

/** The rate for a day: the last one saved by then, or the first one ever saved. `rates` is in date order. */
export const rateOn = (rates: { day: string; rate: number }[], day: string): number | undefined =>
  (rates.findLast((r) => r.day <= day) ?? rates[0])?.rate;

/** ₹1,23,456 or AED 1,234.50. Decimals appear only when there are some. */
export function formatMoney({ amount, currency }: Money): string {
  const size = Math.abs(amount);
  const decimals = size % 100;
  const digits =
    grouping[currency].format(Math.floor(size / 100)) +
    (decimals === 0 ? "" : `.${String(decimals).padStart(2, "0")}`);
  const sign = amount < 0 ? "−" : "";
  return currency === "INR" ? `${sign}₹${digits}` : `${sign}AED\u00a0${digits}`;
}

/** The same amount in words, for VoiceOver. */
export function spokenMoney({ amount, currency }: Money): string {
  const size = Math.abs(amount);
  const unit = currency === "INR" ? "rupees" : "dirhams";
  const digits = size % 100 === 0 ? String(size / 100) : (size / 100).toFixed(2);
  return `${amount < 0 ? "minus " : ""}${digits} ${unit}`;
}
