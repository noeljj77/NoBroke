import type { Category } from "../shared/categories.ts";
import type { Day } from "../shared/dates.ts";
import { type Expense, type Settings, settingsSchema, type Subscription } from "../shared/schemas.ts";

type Row = Record<string, string | number | null>;

const EXPENSE_COLUMNS = {
  id: "id",
  kind: "kind",
  amount: "amount",
  currency: "currency",
  rate: "rate",
  category: "category",
  note: "note",
  spentOn: "spent_on",
  pace: "pace",
  refundOf: "refund_of",
  owed: "owed",
  owedBy: "owed_by",
  subscriptionId: "subscription_id",
  updatedAt: "updated_at",
  deleted: "deleted",
} as const satisfies Record<keyof Expense, string>;

const SUBSCRIPTION_COLUMNS = {
  id: "id",
  kind: "kind",
  name: "name",
  amount: "amount",
  currency: "currency",
  category: "category",
  cycle: "cycle",
  nextRenewal: "next_renewal",
  anchorDay: "anchor_day",
  trial: "trial",
  cancelBy: "cancel_by",
  cancelUrl: "cancel_url",
  cancelledOn: "cancelled_on",
  updatedAt: "updated_at",
  deleted: "deleted",
} as const satisfies Record<keyof Subscription, string>;

const FLAGS = new Set(["deleted", "trial"]);

function fromRow<T>(row: Row, columns: Record<string, string>): T {
  return Object.fromEntries(
    Object.entries(columns).map(([key, column]) => [key, FLAGS.has(key) ? row[column] === 1 : row[column]]),
  ) as T;
}

/** Saves a row unless the saved one is the same age or newer. Safe to repeat. */
function save(
  db: D1Database,
  table: "expenses" | "subscriptions",
  columns: Record<string, string>,
  item: Record<string, string | number | boolean | null>,
) {
  const keys = Object.keys(columns);
  const names = Object.values(columns);
  return db
    .prepare(
      `INSERT INTO ${table} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})
       ON CONFLICT (id) DO UPDATE SET ${names.map((name) => `${name} = excluded.${name}`).join(", ")}
       WHERE excluded.updated_at > ${table}.updated_at`,
    )
    .bind(
      ...keys.map((key) => {
        const value = item[key] ?? null;
        return typeof value === "boolean" ? Number(value) : value;
      }),
    );
}

export const saveExpense = (db: D1Database, expense: Expense) => save(db, "expenses", EXPENSE_COLUMNS, expense);
export const saveSubscription = (db: D1Database, subscription: Subscription) =>
  save(db, "subscriptions", SUBSCRIPTION_COLUMNS, subscription);

export async function getExpense(db: D1Database, id: string): Promise<Expense | null> {
  const row = await db.prepare("SELECT * FROM expenses WHERE id = ?").bind(id).first<Row>();
  return row && fromRow<Expense>(row, EXPENSE_COLUMNS);
}

export async function getSubscription(db: D1Database, id: string): Promise<Subscription | null> {
  const row = await db.prepare("SELECT * FROM subscriptions WHERE id = ?").bind(id).first<Row>();
  return row && fromRow<Subscription>(row, SUBSCRIPTION_COLUMNS);
}

export async function listExpenses(db: D1Database, from: Day, to: Day): Promise<Expense[]> {
  const { results } = await db
    .prepare(
      `SELECT * FROM expenses WHERE deleted = 0 AND spent_on BETWEEN ? AND ?
       ORDER BY spent_on DESC, updated_at DESC, id`,
    )
    .bind(from, to)
    .all<Row>();
  return results.map((row) => fromRow<Expense>(row, EXPENSE_COLUMNS));
}

/** Like listExpenses, with deleted ones too. */
export async function listAllExpenses(db: D1Database, from: Day, to: Day): Promise<Expense[]> {
  const { results } = await db.prepare("SELECT * FROM expenses WHERE spent_on BETWEEN ? AND ? ORDER BY spent_on, id").bind(from, to).all<Row>();
  return results.map((row) => fromRow<Expense>(row, EXPENSE_COLUMNS));
}

/** Expenses with money owed back, and every payback for them. */
export async function listOwing(db: D1Database): Promise<Expense[]> {
  const { results } = await db
    .prepare(
      `SELECT * FROM expenses WHERE deleted = 0 AND
       (owed > 0 OR refund_of IN (SELECT id FROM expenses WHERE owed > 0 AND deleted = 0))
       ORDER BY spent_on DESC, id`,
    )
    .all<Row>();
  return results.map((row) => fromRow<Expense>(row, EXPENSE_COLUMNS));
}

export async function listSubscriptions(db: D1Database): Promise<Subscription[]> {
  const { results } = await db
    .prepare("SELECT * FROM subscriptions WHERE deleted = 0 ORDER BY next_renewal, name")
    .all<Row>();
  return results.map((row) => fromRow<Subscription>(row, SUBSCRIPTION_COLUMNS));
}

export async function getSettings(db: D1Database): Promise<Settings | null> {
  const data = await db.prepare("SELECT data FROM settings WHERE id = 1").first<string>("data");
  return data === null ? null : settingsSchema.parse(JSON.parse(data));
}

export const saveSettings = (db: D1Database, settings: Settings) =>
  db
    .prepare("INSERT INTO settings (id, data) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data")
    .bind(JSON.stringify(settings))
    .run();

export async function getRules(db: D1Database): Promise<Record<string, Category>> {
  const { results } = await db
    .prepare("SELECT word, category FROM category_rules")
    .all<{ word: string; category: Category }>();
  return Object.fromEntries(results.map(({ word, category }) => [word, category]));
}

export const saveRule = (db: D1Database, word: string, category: Category) =>
  db
    .prepare(
      "INSERT INTO category_rules (word, category) VALUES (?, ?) ON CONFLICT (word) DO UPDATE SET category = excluded.category",
    )
    .bind(word, category);
