import type { Day } from "../shared/dates.ts";
import { chargeId, chargesUntil } from "../shared/renewals.ts";
import type { Settings } from "../shared/schemas.ts";
import { listSubscriptions } from "./store.ts";

/**
 * Logs every charge that has come due. Safe to run at any time, twice, or from
 * two devices at once: each charge has a fixed ID, and a charge he deleted
 * keeps its row, so it is never logged again.
 */
export async function logDueCharges(
  db: D1Database,
  today: Day,
  settings: Settings | null,
  now: number,
): Promise<void> {
  const due = (await listSubscriptions(db)).filter((s) => s.cancelledOn === null && s.nextRenewal <= today);
  if (due.length === 0) return;

  const { results: rates } = await db
    .prepare("SELECT day, rate FROM market_rates ORDER BY day")
    .all<{ day: Day; rate: number }>();
  const rateOn = (day: Day) => settings?.ownRate ?? (rates.findLast((r) => r.day <= day) ?? rates[0])?.rate;
  // With no rate at all, wait. The charges stay due and are logged next time.
  if (rateOn(today) === undefined) return;

  for (const subscription of due) {
    const { days, next } = chargesUntil(subscription, today);
    const stillDue = "id = ? AND next_renewal = ? AND cancelled_on IS NULL AND deleted = 0";
    // A batch is one transaction: the charges and the new date are saved together or not at all.
    await db.batch([
      ...days.map((day) =>
        db
          .prepare(
            `INSERT INTO expenses (id, kind, amount, currency, rate, category, note, spent_on, pace, subscription_id, updated_at)
             SELECT ?, 'spend', amount, currency, ?, category, name, ?, 'normal', id, ?
             FROM subscriptions WHERE ${stillDue}
             ON CONFLICT (id) DO NOTHING`,
          )
          .bind(chargeId(subscription.id, day), rateOn(day) ?? null, day, now, subscription.id, subscription.nextRenewal),
      ),
      db
        .prepare(`UPDATE subscriptions SET next_renewal = ?, trial = 0 WHERE ${stillDue}`)
        .bind(next, subscription.id, subscription.nextRenewal),
    ]);
  }
}

/** A cancellation made offline can arrive after a charge was logged. This takes that charge back. */
export const removeChargesAfter = (db: D1Database, subscriptionId: string, day: Day, now: number) =>
  db
    .prepare("UPDATE expenses SET deleted = 1, updated_at = ? WHERE subscription_id = ? AND spent_on > ? AND deleted = 0")
    .bind(now, subscriptionId, day)
    .run();
