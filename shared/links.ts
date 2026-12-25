import type { Expense } from "./schemas.ts";
import { stillOwed } from "./stats.ts";

/** Everything that came back for one expense. */
export const moneyBack = (id: string, expenses: Expense[]) => expenses.filter((e) => e.refundOf === id);

/** How much of a purchase has not been refunded yet. `except` leaves out a refund that is being edited. */
export const leftToRefund = (purchase: Expense, expenses: Expense[], except?: string) =>
  stillOwed({ owed: purchase.amount, currency: purchase.currency }, moneyBack(purchase.id, expenses).filter((e) => e.id !== except));

/** What "Asha paid me back" is about: the newest thing Asha still owes for. */
export function findDebt(note: string, expenses: Expense[]): Expense | undefined {
  const words = note.toLowerCase();
  return expenses.find((e) => e.owedBy !== "" && words.includes(e.owedBy.toLowerCase()) && stillOwed(e, moneyBack(e.id, expenses)) > 0);
}

/** What "refund 80 jacket" is about: the newest jacket with at least that much left to refund. */
export function findPurchase({ note, amount, currency }: Pick<Expense, "note" | "amount" | "currency">, expenses: Expense[]): Expense | undefined {
  const name = note.trim().toLowerCase();
  if (name === "") return undefined;
  return expenses.find(
    (e) => e.kind === "spend" && e.owed === 0 && e.currency === currency && e.note.toLowerCase() === name && leftToRefund(e, expenses) >= amount,
  );
}
