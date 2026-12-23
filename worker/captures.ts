import { captureId, type Payment } from "../shared/capture.ts";
import type { Category } from "../shared/categories.ts";
import type { Day } from "../shared/dates.ts";
import { hashText } from "../shared/hash.ts";
import type { Capture } from "../shared/schemas.ts";

/** More than this waiting means something is wrong with the automation. */
const MAX_WAITING = 300;

export type CaptureResult = "saved" | "repeat" | "ignored" | "unreadable" | "test" | "full";

export async function createKey(db: D1Database, now: number): Promise<string> {
  const random = crypto.getRandomValues(new Uint8Array(24));
  const key = `nb_${btoa(String.fromCharCode(...random)).replaceAll("+", "-").replaceAll("/", "_")}`;
  await db
    .prepare("INSERT OR REPLACE INTO capture_key (id, hash, created_at) VALUES (1, ?, ?)")
    .bind(await hashText(key), now)
    .run();
  return key;
}

export const removeKey = (db: D1Database) => db.prepare("DELETE FROM capture_key").run();

export async function isKey(db: D1Database, header: string | undefined): Promise<boolean> {
  const key = /^Bearer\s+(nb_[\w-]{32})$/i.exec(header?.trim() ?? "")?.[1];
  if (!key) return false;
  const found = await db.prepare("SELECT 1 AS found FROM capture_key WHERE hash = ?").bind(await hashText(key)).first();
  return found !== null;
}

export const getKeyStatus = (db: D1Database) =>
  db
    .prepare("SELECT created_at AS createdAt, last_at AS lastAt, last_result AS lastResult FROM capture_key")
    .first<{ createdAt: number; lastAt: number | null; lastResult: CaptureResult | null }>();

export const noteResult = (db: D1Database, result: CaptureResult, now: number) =>
  db.prepare("UPDATE capture_key SET last_at = ?, last_result = ?").bind(now, result).run();

// A capture is waiting until it is ignored, or an expense with its ID exists.
const WAITING = "ignored = 0 AND NOT EXISTS (SELECT 1 FROM expenses e WHERE e.id = c.id AND e.deleted = 0)";

export async function saveCapture(db: D1Database, source: Capture["source"], payment: Payment, now: number): Promise<CaptureResult> {
  const waiting = await db.prepare(`SELECT COUNT(*) AS waiting FROM captures c WHERE ${WAITING}`).first<number>("waiting");
  if ((waiting ?? 0) >= MAX_WAITING) return "full";
  // The bank's number makes a repeated text the same capture. Wallet gives no number, so each one is new.
  const id = payment.reference
    ? await captureId({ ...payment, reference: payment.reference })
    : `cap-${crypto.randomUUID()}`;
  const { meta } = await db
    .prepare(
      `INSERT INTO captures (id, source, amount, currency, shop, to_person, paid_on, received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
    )
    .bind(id, source, payment.amount, payment.currency, payment.shop, Number(payment.toPerson), payment.paidOn, now)
    .run();
  return meta.changes > 0 ? "saved" : "repeat";
}

export const ignoreCapture = (db: D1Database, id: string, ignored: boolean) =>
  db.prepare("UPDATE captures SET ignored = ? WHERE id = ?").bind(Number(ignored), id).run();

/** Payments he said were not spending. */
export async function listIgnored(db: D1Database, from: Day, to: Day): Promise<string[]> {
  const { results } = await db.prepare("SELECT id FROM captures WHERE ignored = 1 AND paid_on BETWEEN ? AND ?").bind(from, to).all<{ id: string }>();
  return results.map(({ id }) => id);
}

interface Row extends Omit<Capture, "toPerson" | "last"> {
  toPerson: number;
  lastIgnored: number | null;
  lastNote: string | null;
  lastCategory: Category | null;
}

/** What is waiting, with what he said the last time he paid the same shop. */
export async function listCaptures(db: D1Database): Promise<Capture[]> {
  const { results } = await db
    .prepare(
      `SELECT c.id, c.source, c.amount, c.currency, c.shop, c.to_person AS toPerson, c.paid_on AS paidOn,
              l.ignored AS lastIgnored, x.note AS lastNote, x.category AS lastCategory
       FROM captures c
       LEFT JOIN captures l ON l.id = (
         SELECT p.id FROM captures p LEFT JOIN expenses e ON e.id = p.id AND e.deleted = 0
         WHERE c.shop <> '' AND p.shop = c.shop COLLATE NOCASE AND p.id <> c.id AND (p.ignored = 1 OR e.id IS NOT NULL)
         ORDER BY p.received_at DESC LIMIT 1)
       LEFT JOIN expenses x ON x.id = l.id AND x.deleted = 0 AND l.ignored = 0
       WHERE c.${WAITING}
       ORDER BY c.paid_on DESC, c.received_at DESC`,
    )
    .all<Row>();
  return results.map(({ toPerson, lastIgnored, lastNote, lastCategory, ...capture }) => ({
    ...capture,
    toPerson: toPerson === 1,
    last: lastIgnored === 1 ? "ignored" : lastCategory ? { note: lastNote ?? "", category: lastCategory } : null,
  }));
}
