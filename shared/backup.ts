import { z } from "zod";
import { CATEGORIES } from "./categories.ts";
import { type Expense, expenseSchema, settingsSchema, subscriptionSchema } from "./schemas.ts";

export const backupSchema = z.object({
  app: z.literal("nobroke"),
  version: z.literal(1),
  settings: settingsSchema.nullable(),
  rules: z.record(z.string(), z.enum(CATEGORIES)),
  subscriptions: z.array(subscriptionSchema),
  expenses: z.array(expenseSchema),
});
export type Backup = z.infer<typeof backupSchema>;

const COLUMNS = ["date", "type", "amount", "currency", "rupees_per_dirham", "category", "note", "owed_back", "owed_by"];

/** Quotes text, and stops a spreadsheet from running a note as a formula. */
function cell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

const decimal = (minor: number) => (minor / 100).toFixed(2);

export function toCsv(expenses: Expense[]): string {
  const rows = expenses.map((e) => [
    e.spentOn,
    e.kind,
    decimal(e.amount),
    e.currency,
    String(e.rate),
    e.category,
    cell(e.note),
    decimal(e.owed),
    cell(e.owedBy),
  ]);
  return `\uFEFF${[COLUMNS, ...rows].map((row) => row.join(",")).join("\r\n")}\r\n`;
}

/**
 * What to save when a backup is brought in. Anything missing here comes back,
 * even if it was deleted. Anything already here only changes if the backup is newer.
 */
export function toRestore<T extends { id: string; updatedAt: number }>(backup: T[], current: T[], now: number): T[] {
  const here = new Map(current.map((item) => [item.id, item.updatedAt]));
  return backup.flatMap((item) => {
    const age = here.get(item.id);
    if (age === undefined) return [{ ...item, updatedAt: Math.max(now, item.updatedAt) }];
    return item.updatedAt > age ? [item] : [];
  });
}
