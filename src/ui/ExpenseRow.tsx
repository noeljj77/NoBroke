import { moneyBack } from "../../shared/links.ts";
import type { Expense } from "../../shared/schemas.ts";
import { stillOwed } from "../../shared/stats.ts";
import { useWallet } from "../data/wallet.ts";
import { Amount } from "./bits.tsx";

const PACE = { normal: "", spread: "spread over the month", excluded: "left out of safe to spend" } as const;

export function ExpenseRow({ expense, onOpen, detail }: { expense: Expense; onOpen: (expense: Expense) => void; detail?: string }) {
  const { sync, expenses } = useWallet();
  const friend = expense.owedBy || "someone";
  const back = expense.kind !== "spend";
  const about = [
    sync.waiting.has(expense.id) && "Waiting to sync",
    expense.category,
    expense.kind === "refund" && "refund",
    expense.kind === "payback" && "paid back",
    PACE[expense.pace],
    expense.owed > 0 && (stillOwed(expense, moneyBack(expense.id, expenses)) > 0 ? `${friend} owes you` : `${friend} paid you back`),
    detail,
  ].filter(Boolean);
  return (
    <button type="button" onClick={() => onOpen(expense)} className="flex min-h-14 w-full items-center gap-4 py-2 text-left">
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{expense.note || expense.category}</span>
        <span className="block truncate text-sm text-soft">{about.join(", ")}</span>
      </span>
      <span className="columns shrink-0 font-semibold">
        {back && <span aria-hidden="true">+</span>}
        <Amount amount={expense.amount} currency={expense.currency} />
        {back && <span className="sr-only"> back</span>}
      </span>
    </button>
  );
}
