import { type FormEvent, useMemo, useState } from "react";
import { CATEGORIES, type Category, guessCategory, wordToRemember } from "../../shared/categories.ts";
import { convert, formatMoney } from "../../shared/money.ts";
import { parseQuickAdd, type QuickAddProblem } from "../../shared/quick-add.ts";
import type { Expense } from "../../shared/schemas.ts";
import { stillOwed } from "../../shared/stats.ts";
import { findUsuals } from "../../shared/usuals.ts";
import { useWallet } from "../data/wallet.ts";
import { Amount, Icon } from "./bits.tsx";
import type { Draft } from "./ExpenseSheet.tsx";
import { shortDay } from "./text.ts";

const HELP: Record<QuickAddProblem, string> = {
  empty: "",
  "no-amount": "Add an amount, such as 18 shawarma.",
  zero: "The amount needs to be above zero.",
  negative: "Leave out the minus. For money back, type refund 50.",
  "too-large": "That amount is too large to save.",
  "other-currency": "NoBroke only keeps rupees and dirhams. Type what it cost in one of those.",
};

const KINDS = { spend: "", refund: "Refund", payback: "Paid back" } as const;

export function QuickAdd({ share, onForm }: {
  /** Today's share in the home currency, used to spot big one-offs. */
  share: number | null;
  onForm: (draft: Draft) => void;
}) {
  const wallet = useWallet();
  const { settings, today, rules, rate } = wallet;
  const [text, setText] = useState("");
  const [choice, setChoice] = useState<number>();
  const [picked, setPicked] = useState<Category | null>(null);
  const [saving, setSaving] = useState(false);

  const result = parseQuickAdd(text, { currency: settings.spending, today, rules, ...(choice !== undefined && { choice }) });
  const usuals = useMemo(() => findUsuals(wallet.expenses, today), [wallet.expenses, today]);
  const wanted = settings.twoCurrencies ? usuals.filter((u) => u.currency === settings.spending) : usuals;

  function reset() {
    setText("");
    setChoice(undefined);
    setPicked(null);
  }

  /** Links "Asha paid me back" to what Asha still owes. */
  function findDebt(note: string): Expense | undefined {
    const words = note.toLowerCase();
    return wallet.expenses.find(
      (e) =>
        e.owed > 0 &&
        e.owedBy !== "" &&
        words.includes(e.owedBy.toLowerCase()) &&
        stillOwed(e, wallet.expenses.filter((p) => p.refundOf === e.id)) > 0,
    );
  }

  async function save(draft: Pick<Expense, "kind" | "amount" | "currency" | "category" | "note" | "spentOn">) {
    const debt = draft.kind === "payback" ? findDebt(draft.note) : undefined;
    setSaving(true);
    const saved = await wallet.add({
      ...draft,
      category: debt?.category ?? draft.category,
      pace: debt?.pace ?? "normal",
      refundOf: debt?.id ?? null,
      owed: 0,
      owedBy: "",
      subscriptionId: null,
    });
    setSaving(false);
    if (!saved) return false;
    const big =
      saved.kind === "spend" && saved.spentOn === today && share !== null && share > 0 &&
      convert(saved, settings.home, rate) > share * 2;
    wallet.say(`Saved ${formatMoney(saved)}${saved.note ? ` for ${saved.note}` : ""}${wallet.syncNote(saved.id)}`, [
      ...(big ? [{ label: "Spread over month", run: () => void wallet.change(saved, { pace: "spread" }) }] : []),
      { label: "Undo", run: () => void wallet.remove(saved, "Removed") },
    ]);
    return true;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!result.ok || saving) return;
    const { kind, amount, currency, note, day } = result;
    const category = picked ?? result.category;
    const word = picked && picked !== guessCategory(note, rules) ? wordToRemember(note, rules) : null;
    if (word && picked) void wallet.remember(word, picked);
    // Clear the box first, so the next expense can be typed while this one saves.
    reset();
    if (!(await save({ kind, amount, currency, note, category, spentOn: day }))) {
      setText((now) => now || text);
      setPicked((now) => now ?? picked);
      return;
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="grid gap-2">
      {text.trim() === "" && wanted.length > 0 && (
        <div className="-mx-5 flex gap-2 overflow-x-auto px-5 py-0.5 [scrollbar-width:none]" role="group" aria-label="Add a usual expense">
          {wanted.map((usual) => (
            <button
              key={`${usual.note}${usual.amount}`}
              type="button"
              disabled={saving}
              onClick={() => void save({ kind: "spend", ...usual, spentOn: today })}
              className="btn shrink-0 text-sm font-medium"
            >
              {usual.note} <Amount {...usual} className="text-soft" />
            </button>
          ))}
        </div>
      )}
      {text.trim() !== "" && (
        <div className="rounded-2xl border border-line bg-tile p-3" aria-live="polite">
          {result.ok ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {result.choices > 1 ? (
                <button type="button" className="figure min-h-11 text-2xl underline decoration-line decoration-2 underline-offset-4" onClick={() => setChoice((result.choice + 1) % result.choices)}>
                  <Amount {...result} />
                  <span className="sr-only">, tap to use the other number</span>
                </button>
              ) : (
                <Amount {...result} className="figure text-2xl" />
              )}
              <select aria-label="Category" className="min-h-11 rounded-lg bg-raised px-3 font-semibold" value={picked ?? result.category} onChange={(e) => setPicked(e.target.value as Category)}>
                {CATEGORIES.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
              <span className="w-full truncate text-soft">
                {[KINDS[result.kind], result.note, result.day === today ? "today" : shortDay(result.day)].filter(Boolean).join(", ")}
              </span>
            </div>
          ) : (
            <p className="py-2 text-soft">{HELP[result.problem]}</p>
          )}
        </div>
      )}
      <div className="flex gap-2">
        <div className="flex min-w-0 flex-1 items-center rounded-full border border-line bg-raised focus-within:border-text">
          <input
            aria-label="Add an expense"
            className="min-h-13 w-full bg-transparent pl-5 outline-none placeholder:text-soft"
            placeholder={settings.spending === "AED" ? "18 shawarma" : "80 auto"}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setChoice(undefined);
            }}
            autoComplete="off"
            autoCapitalize="none"
            enterKeyHint="done"
          />
          <button
            type="button"
            aria-label="Open the full form"
            className="grid size-13 shrink-0 place-items-center text-soft"
            onClick={() => {
              onForm(
                result.ok
                  ? { kind: result.kind, amount: result.amount, currency: result.currency, note: result.note, spentOn: result.day, ...(picked && { category: picked }) }
                  : { note: text.trim() },
              );
              reset();
            }}
          >
            <Icon name="form" />
          </button>
        </div>
        <button type="submit" aria-label="Save expense" disabled={!result.ok || saving} className="grid size-13.5 shrink-0 place-items-center rounded-full bg-text text-ink disabled:bg-raised disabled:text-soft">
          <Icon name="plus" />
        </button>
      </div>
    </form>
  );
}
