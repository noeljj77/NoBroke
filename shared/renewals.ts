import { addDays, addMonths, type Day, monthEnd } from "./dates.ts";
import { convert, type Currency, type Money } from "./money.ts";

export const CYCLES = ["weekly", "monthly", "quarterly", "yearly"] as const;
export type Cycle = (typeof CYCLES)[number];

export interface Schedule {
  cycle: Cycle;
  nextRenewal: Day;
  /** Day of the month it really charges on, so 31 returns after a short month. */
  anchorDay: number;
}

export interface Recurring extends Schedule, Money {
  cancelledOn: Day | null;
}

const MONTHS = { monthly: 1, quarterly: 3, yearly: 12 } as const;
const PER_YEAR: Record<Cycle, number> = { weekly: 52, monthly: 12, quarterly: 4, yearly: 1 };

export function nextAfter({ cycle, nextRenewal, anchorDay }: Schedule): Day {
  return cycle === "weekly" ? addDays(nextRenewal, 7) : addMonths(nextRenewal, MONTHS[cycle], anchorDay);
}

/** Every charge up to and including `until`, and the first one after it. */
export function chargesUntil(schedule: Schedule, until: Day): { days: Day[]; next: Day } {
  const days: Day[] = [];
  let next = schedule.nextRenewal;
  while (next <= until) {
    days.push(next);
    next = nextAfter({ ...schedule, nextRenewal: next });
  }
  return { days, next };
}

/** The same charge always gets the same ID, which is what stops it being logged twice. */
export const chargeId = (subscriptionId: string, day: Day) => `${subscriptionId}:${day}`;

/** What is still to be charged this month, in one currency. */
export function stillToCharge(items: Recurring[], today: Day, currency: Currency, rate: number): number {
  let total = 0;
  for (const item of items) {
    if (item.cancelledOn) continue;
    total += chargesUntil(item, monthEnd(today)).days.length * convert(item, currency, rate);
  }
  return total;
}

export function yearlyCost(items: Recurring[], currency: Currency, rate: number): number {
  let total = 0;
  for (const item of items) {
    if (item.cancelledOn) continue;
    total += convert({ ...item, amount: item.amount * PER_YEAR[item.cycle] }, currency, rate);
  }
  return total;
}
