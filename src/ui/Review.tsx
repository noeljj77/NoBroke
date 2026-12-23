import { useState } from "react";
import { findTwin } from "../../shared/capture.ts";
import { daysBetween } from "../../shared/dates.ts";
import { CATEGORIES, type Category, guessCategory } from "../../shared/categories.ts";
import { findRenewal } from "../../shared/renewals.ts";
import type { Capture } from "../../shared/schemas.ts";
import { useWallet } from "../data/wallet.ts";
import { Amount } from "./bits.tsx";
import type { Draft } from "./ExpenseSheet.tsx";
import { shortDay } from "./text.ts";

const AT_ONCE = 4;

export function Review({ onForm }: { onForm: (draft: Draft) => void }) {
  const { captures } = useWallet();
  const [all, setAll] = useState(false);
  if (captures.length === 0) return null;
  const shown = all ? captures : captures.slice(0, AT_ONCE);
  return (
    <section className="tile col-span-full" aria-labelledby="review-title">
      <h2 id="review-title" className="text-lg font-semibold">
        {captures.length === 1 ? "1 payment to review" : `${captures.length} payments to review`}
      </h2>
      <ul className="mt-1 divide-y divide-line lg:grid lg:grid-cols-2 lg:gap-x-10">
        {shown.map((capture) => (
          <ReviewItem key={capture.id} capture={capture} onForm={onForm} />
        ))}
      </ul>
      {captures.length > shown.length && (
        <button type="button" className="btn-text" onClick={() => setAll(true)}>
          Show {captures.length - shown.length} more
        </button>
      )}
    </section>
  );
}

function ReviewItem({ capture, onForm }: { capture: Capture; onForm: (draft: Draft) => void }) {
  const wallet = useWallet();
  const { last } = capture;
  const known = last !== null && last !== "ignored" ? last : null;
  const guess = known?.category ?? guessCategory(capture.shop, wallet.rules);
  // "Other" is only a fallback, so ask instead of filing it there quietly.
  const [category, setCategory] = useState<Category | "">(known || guess !== "Other" ? guess : "");
  const spends = wallet.expenses.filter((e) => e.kind === "spend");
  const twin =
    findTwin(capture, spends, (e) => e.spentOn) ??
    // Renewals log themselves, and the bank can be a few days early or late.
    spends.find(
      (e) =>
        e.subscriptionId &&
        e.amount === capture.amount &&
        e.currency === capture.currency &&
        Math.abs(daysBetween(e.spentOn, capture.paidOn)) <= 3,
    );
  const renewal = twin ? undefined : findRenewal(capture, wallet.subscriptions);
  const note = known?.note || capture.shop;
  const name = capture.shop || "Unknown shop";

  const draft: Draft = {
    id: capture.id,
    kind: "spend",
    amount: capture.amount,
    currency: capture.currency,
    note,
    spentOn: capture.paidOn,
    ...(category !== "" && { category }),
  };

  async function add() {
    if (category === "") return;
    const saved = await wallet.add({
      id: capture.id,
      kind: "spend",
      amount: capture.amount,
      currency: capture.currency,
      note,
      category,
      spentOn: capture.paidOn,
      pace: "normal",
      refundOf: null,
      owed: 0,
      owedBy: "",
      subscriptionId: null,
    });
    if (!saved) return;
    wallet.say(`Added ${name}${wallet.syncNote(saved.id)}`, [
      { label: "Undo", run: () => void wallet.remove(saved, "Back in your review list") },
    ]);
  }

  const question = twin
    ? `You already have ${twin.note || twin.category} for the same amount ${twin.spentOn === capture.paidOn ? "that day" : `on ${shortDay(twin.spentOn)}`}. Is this the same one?`
    : renewal
      ? `NoBroke will log ${renewal.name} by itself on ${shortDay(renewal.nextRenewal)}. Is this that payment?`
    : last === "ignored"
      ? "Last time you said this wasn't spending."
      : capture.toPerson && !known
        ? "This went to a person. Was it something you bought, for a friend, or your own account?"
        : null;

  return (
    <li className="py-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="font-semibold wrap-anywhere">{name}</h3>
          <p className="text-sm text-soft">
            {capture.source === "upi" ? "UPI" : "Apple Pay"}, {capture.paidOn === wallet.today ? "today" : shortDay(capture.paidOn)}
          </p>
        </div>
        <Amount amount={capture.amount} currency={capture.currency} className="figure pt-0.5 text-2xl" />
      </div>
      {question && <p className="mt-2 text-sm">{question}</p>}
      <div className="mt-3 flex gap-2">
        <select aria-label={`Category for ${name}`} className="min-h-11 flex-1 rounded-xl bg-raised px-3 font-semibold" value={category} onChange={(e) => setCategory(e.target.value as Category)}>
          <option value="" disabled>
            Pick a category
          </option>
          {CATEGORIES.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
        <button type="button" className="btn-main px-6" disabled={category === ""} onClick={() => void add()}>
          Add
        </button>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-5">
        <button type="button" className="btn-text" onClick={() => onForm({ ...draft, owed: capture.amount })}>
          For a friend
        </button>
        <button type="button" className="btn-text" onClick={() => onForm(draft)}>
          Edit first
        </button>
        <button type="button" className="btn-text" onClick={() => void wallet.ignore(capture)}>
          {twin || renewal ? "Same one, skip it" : "Not spending"}
        </button>
      </div>
    </li>
  );
}
