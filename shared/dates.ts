/** A calendar day as YYYY-MM-DD. Text in this form sorts in date order. */
export type Day = string;

const DAY_MS = 86_400_000;

const pad = (n: number) => String(n).padStart(2, "0");

export function makeDay(year: number, month: number, day: number): Day {
  return `${String(year).padStart(4, "0")}-${pad(month)}-${pad(day)}`;
}

export function parts(day: Day): { year: number; month: number; day: number } {
  const [year = 0, month = 0, date = 0] = day.split("-").map(Number);
  return { year, month, day: date };
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function isDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const { year, month, day } = parts(text);
  return year >= 2000 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

const toMs = (day: Day) => Date.parse(`${day}T00:00:00Z`);

export function addDays(day: Day, count: number): Day {
  return new Date(toMs(day) + count * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to`. Negative when `to` is earlier. */
export function daysBetween(from: Day, to: Day): number {
  return Math.round((toMs(to) - toMs(from)) / DAY_MS);
}

/** Today where he is, not in UTC. */
export function todayIn(timeZone: string, now: Date = new Date()): Day {
  const found: Record<string, string> = {};
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone,
    calendar: "gregory",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  for (const { type, value } of format.formatToParts(now)) found[type] = value;
  return `${found.year}-${found.month}-${found.day}`;
}

export const monthOf = (day: Day) => day.slice(0, 7);
export const monthStart = (day: Day): Day => `${monthOf(day)}-01`;

export function monthEnd(day: Day): Day {
  const { year, month } = parts(day);
  return makeDay(year, month, daysInMonth(year, month));
}

/** Moves by whole months, landing on `anchor` or the last day of a shorter month. */
export function addMonths(day: Day, count: number, anchor: number = parts(day).day): Day {
  const { year, month } = parts(day);
  const index = year * 12 + (month - 1) + count;
  const newYear = Math.floor(index / 12);
  const newMonth = (index % 12) + 1;
  return makeDay(newYear, newMonth, Math.min(anchor, daysInMonth(newYear, newMonth)));
}
