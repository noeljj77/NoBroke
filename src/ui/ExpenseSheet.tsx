import { type FormEvent, useEffect, useId, useState } from "react";
import { CATEGORIES, type Category, guessCategory, wordToRemember } from "../../shared/categories.ts";
import { addMonths, monthStart } from "../../shared/dates.ts";
import { findDebt, findPurchase, leftToRefund } from "../../shared/links.ts";
import { amountProblem, convert, type Currency, formatMoney, toMinor } from "../../shared/money.ts";
import type { Expense } from "../../shared/schemas.ts";
import { type Pace, stillOwed } from "../../shared/stats.ts";
import { useWallet } from "../data/wallet.ts";
import { Amount, Choice, Field, Sheet, Switch } from "./bits.tsx";
import { CURRENCY_NAMES, toTyped } from "./text.ts";

export type Draft = Partial<Expense>;

const TITLES = { spend: "expense", refund: "refund", payback: "payback" } as const;

export function ExpenseSheet({ editing, start = {}, onClose, onOpen }: {
  /** The saved expense being changed, or nothing for a new one. */
  editing?: Expense;
  start?: Draft;
  onClose: () => void;
  onOpen: (draft: Draft) => void;
}) {
  const wallet = useWallet();
  const { settings, today } = wallet;
  const from: Draft = editing ?? start;
  const formId = useId();
  const [kind, setKind] = useState(from.kind ?? "spend");
  const [amount, setAmount] = useState(from.amount ? toTyped(from.amount) : "");
  const [currency, setCurrency] = useState<Currency>(from.currency ?? settings.spending);
  const [note, setNote] = useState(from.note ?? "");
  const [picked, setPicked] = useState<Category | null>(from.category ?? null);
  const [spentOn, setSpentOn] = useState(from.spentOn ?? today);
  const [pace, setPace] = useState<Pace>(from.pace ?? "normal");
  const [isOwed, setIsOwed] = useState((from.owed ?? 0) > 0);
  const [owed, setOwed] = useState(from.owed ? toTyped(from.owed) : "");
  const [owedBy, setOwedBy] = useState(from.owedBy ?? "");
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);

  // New money back finds what it was for by name, just as it does when typed in the quick box.
  const isNewBack = kind !== "spend" && !editing && !from.refundOf;
  const about = !isNewBack ? undefined : kind === "payback" ? findDebt(note, wallet.expenses) : findPurchase({ note, currency, amount: toMinor(amount) ?? 0 }, wallet.expenses);
  const category = picked ?? about?.category ?? guessCategory(note, wallet.rules);
  const original = about ?? (from.refundOf ? wallet.expenses.find((e) => e.id === from.refundOf) : undefined);
  const paybacks = editing ? wallet.expenses.filter((e) => e.refundOf === editing.id) : [];

  // A refund for an older purchase may be in a month that is not loaded.
  const { hasEverything, needEverything } = wallet;
  const isOld = editing !== undefined && !hasEverything && editing.spentOn < addMonths(monthStart(today), -1);
  useEffect(() => {
    if (isOld) needEverything().catch(() => undefined);
  }, [isOld, needEverything]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const minor = toMinor(amount);
    const owedMinor = kind === "spend" && isOwed ? toMinor(owed) : 0;
    if (!minor) return setProblem(amountProblem(amount, "Type an amount above zero."));
    if (owedMinor === null || (isOwed && kind === "spend" && owedMinor === 0)) {
      return setProblem(amountProblem(owed, "Type how much you should get back."));
    }
    if (owedMinor > minor) return setProblem("You can't get back more than you paid.");
    if (kind === "refund" && original) {
      const left = leftToRefund(original, wallet.expenses, editing?.id);
      if (left === 0) return setProblem("All of it has already come back.");
      // In the other currency the rate may have moved, so a little more is possible.
      if (currency === original.currency && minor > left) return setProblem(`Only ${formatMoney({ amount: left, currency })} of it is left to come back.`);
    }
    if (!spentOn) return setProblem("Pick a date.");
    setSaving(true);
    const word = kind === "spend" && picked && picked !== guessCategory(note, wallet.rules) ? wordToRemember(note, wallet.rules) : null;
    if (word && picked) void wallet.remember(word, picked);
    const details = {
      kind,
      amount: minor,
      currency,
      note: note.trim(),
      category,
      spentOn,
      pace: about?.pace ?? pace,
      owed: owedMinor,
      owedBy: owedMinor > 0 ? owedBy.trim() : "",
      refundOf: kind === "spend" ? null : (about?.id ?? from.refundOf ?? null),
      subscriptionId: from.subscriptionId ?? null,
    };
    const saved = editing ? await wallet.edit(editing, details) : (await wallet.add({ ...details, ...(start.id && { id: start.id }) })) ? "saved" : "failed";
    setSaving(false);
    if (saved === "deleted") return setProblem("This was deleted on another device, so your change was not saved.");
    if (saved === "failed") return;
    wallet.say(editing ? "Changes saved" : `Saved the ${TITLES[kind]}`);
    onClose();
  }

  return (
    <Sheet
      title={editing ? `Edit ${TITLES[kind]}` : `Add ${TITLES[kind]}`}
      onClose={onClose}
      action={
        <button type="submit" form={formId} disabled={saving} className="btn-main">
          Save
        </button>
      }
    >
      <form id={formId} onSubmit={(e) => void submit(e)} className="grid gap-5" noValidate>
        {problem && (
          <p role="alert" className="rounded-xl bg-raised px-4 py-3 font-semibold">
            {problem}
          </p>
        )}
        {!from.subscriptionId && (
          <Choice
            label="What is it?"
            value={kind}
            options={[
              ["spend", "I spent"],
              ["refund", "Refund"],
              ["payback", "Paid me back"],
            ]}
            onChange={setKind}
          />
        )}
        {original && (
          <p className="text-soft">
            For {original.note || original.category}, <Amount {...original} />
          </p>
        )}
        <div className="grid gap-3">
          <Field label="Amount">
            <input className="field text-2xl! font-bold" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          {settings.twoCurrencies && <Choice label="Currency" value={currency} options={CURRENCY_NAMES} onChange={setCurrency} />}
        </div>
        <Field label={kind === "payback" ? "Who paid you back?" : "What was it?"}>
          <input className="field" value={note} maxLength={200} autoComplete="off" onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category">
            <select className="field" value={category} onChange={(e) => setPicked(e.target.value as Category)}>
              {CATEGORIES.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </Field>
          <Field label="Date">
            <input type="date" className="field appearance-none" value={spentOn} onChange={(e) => setSpentOn(e.target.value)} />
          </Field>
        </div>
        {kind === "spend" && (
          <>
            {!from.subscriptionId && (
              <Field label="How it affects safe to spend" hint="It always counts in the month's total.">
                <select className="field" value={pace} onChange={(e) => setPace(e.target.value as Pace)}>
                  <option value="normal">Count it on the day</option>
                  <option value="spread">Spread it over the rest of the month</option>
                  <option value="excluded">Leave it out</option>
                </select>
              </Field>
            )}
            <div>
              <Switch
                label="Someone will pay me back"
                checked={isOwed}
                onChange={(on) => {
                  setIsOwed(on);
                  if (on && !owed) setOwed(amount);
                }}
              />
              {isOwed && (
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <Field label="How much?">
                    <input className="field" inputMode="decimal" autoComplete="off" value={owed} onChange={(e) => setOwed(e.target.value)} />
                  </Field>
                  <Field label="Who?">
                    <input className="field" value={owedBy} maxLength={60} autoComplete="off" onChange={(e) => setOwedBy(e.target.value)} />
                  </Field>
                </div>
              )}
            </div>
          </>
        )}
        {editing && (
          <div className="flex flex-wrap gap-3 border-t border-line pt-5">
            {editing.kind === "spend" && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const left = editing.owed > 0 ? stillOwed(editing, paybacks) : leftToRefund(editing, wallet.expenses);
                  onOpen({
                    kind: editing.owed > 0 ? "payback" : "refund",
                    amount: left,
                    currency: editing.currency,
                    category: editing.category,
                    note: editing.owed > 0 ? editing.owedBy : editing.note,
                    pace: editing.pace,
                    refundOf: editing.id,
                  });
                }}
              >
                Money came back
              </button>
            )}
            <button
              type="button"
              className="btn"
              onClick={() => {
                onClose();
                void wallet.remove(wallet.expenses.find((e) => e.id === editing.id) ?? editing);
              }}
            >
              Delete
            </button>
            {settings.twoCurrencies && (
              <p className="w-full text-sm text-soft">
                Worth <Amount amount={convert(editing, editing.currency === "INR" ? "AED" : "INR", editing.rate)} currency={editing.currency === "INR" ? "AED" : "INR"} /> at that day&apos;s rate of ₹{editing.rate.toFixed(2)} per dirham.
              </p>
            )}
          </div>
        )}
      </form>
    </Sheet>
  );
}
