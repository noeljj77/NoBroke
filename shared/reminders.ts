import { type Day, daysBetween } from "./dates.ts";
import { formatMoney } from "./money.ts";
import type { Subscription } from "./schemas.ts";

/** How many days ahead he is told. */
export const AHEAD = 2;

export interface Reminder {
  /** The same reminder always gets the same ID, so it is only sent once. */
  id: string;
  title: string;
  body: string;
  /** What opens when it is tapped, as the part of the address after the #. */
  open: string;
}

const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" });
const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
const when = (today: Day, day: Day) =>
  ["today", "tomorrow"][daysBetween(today, day)] ?? `on ${weekday.format(new Date(`${day}T00:00:00Z`))}`;

/**
 * What to remind him about this morning. Looks at every day up to two ahead, so one
 * missed morning does not lose a reminder. At most one for each subscription.
 */
export function remindersFor(subscriptions: Subscription[], today: Day, sent: ReadonlySet<string> = new Set()): Reminder[] {
  const near = (day: Day) => {
    const days = daysBetween(today, day);
    return days >= 0 && days <= AHEAD;
  };
  return subscriptions.flatMap((s) => {
    if (s.cancelledOn || s.deleted) return [];
    const price = formatMoney(s);
    const open = `subscription=${s.id}`;
    const found: Reminder[] = [];
    if (s.cancelBy && near(s.cancelBy)) {
      const last = when(today, s.cancelBy);
      found.push({
        id: `cancel:${s.id}:${s.cancelBy}`,
        title: `Last day to cancel ${s.name} is ${last.replace(/^on /, "")}`,
        body: `Keep it and it charges ${price} on ${date.format(new Date(`${s.nextRenewal}T00:00:00Z`))}.`,
        open,
      });
    }
    if (near(s.nextRenewal)) {
      const day = when(today, s.nextRenewal);
      found.push(
        s.trial
          ? { id: `trial:${s.id}:${s.nextRenewal}`, title: `${s.name} trial ends ${day}`, body: `Cancel before then, or it charges ${price}.`, open }
          : { id: `charge:${s.id}:${s.nextRenewal}`, title: `${s.name} charges ${price} ${day}`, body: "NoBroke will log it for you.", open },
      );
    }
    return found.filter(({ id }) => !sent.has(id)).slice(0, 1);
  });
}
