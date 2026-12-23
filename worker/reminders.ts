import type { Day } from "../shared/dates.ts";
import { type Reminder, remindersFor } from "../shared/reminders.ts";
import { listCaptures } from "./captures.ts";
import { hasDevices, push } from "./push.ts";
import { listSubscriptions } from "./store.ts";

/** More than this in one morning become a single notification. */
const SEPARATE = 4;

/** Runs at 9am where he is. Anything no device received stays unsent, and is tried again the next morning. */
export async function sendReminders(db: D1Database, today: Day, now: number): Promise<void> {
  if (!(await hasDevices(db))) return;
  const [subscriptions, captures, { results }] = await Promise.all([
    listSubscriptions(db),
    listCaptures(db),
    db.prepare("SELECT id FROM reminders_sent").all<{ id: string }>(),
  ]);
  const sent = new Set(results.map(({ id }) => id));
  const due = remindersFor(subscriptions, today, sent);

  const groups: { ids: string[]; notice: Omit<Reminder, "id"> }[] =
    due.length > SEPARATE
      ? [
          {
            ids: due.map(({ id }) => id),
            notice: { title: `${due.length} payments are coming up`, body: due.map(({ title }) => title).join(". ").slice(0, 400), open: "subscriptions" },
          },
        ]
      : due.map(({ id, ...notice }) => ({ ids: [id], notice }));

  // The shortcut already says when each payment arrives, so this is one nudge about what was left.
  const fresh = captures.filter(({ id }) => !sent.has(`review:${id}`));
  if (fresh.length > 0) {
    groups.push({
      ids: fresh.map(({ id }) => `review:${id}`),
      notice: {
        title: captures.length === 1 ? "1 payment to review" : `${captures.length} payments to review`,
        body: "Say what they were, so today's number is right.",
        open: "home",
      },
    });
  }

  for (const { ids, notice } of groups) {
    if (!(await push(db, notice, now))) continue;
    // One statement, however many there are, to stay inside the free plan's limit.
    await db
      .prepare("INSERT INTO reminders_sent (id, sent_at) SELECT value, ? FROM json_each(?) WHERE true ON CONFLICT (id) DO NOTHING")
      .bind(now, JSON.stringify(ids))
      .run();
  }
  await db.prepare("DELETE FROM reminders_sent WHERE sent_at < ?").bind(now - 400 * 86_400_000).run();
}
