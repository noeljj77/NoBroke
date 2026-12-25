import { type FormEvent, useId, useState } from "react";
import { CATEGORIES, type Category } from "../../shared/categories.ts";
import { addDays, addMonths, monthEnd, parts } from "../../shared/dates.ts";
import { amountProblem, type Currency, toMinor } from "../../shared/money.ts";
import { chargesUntil, type Cycle } from "../../shared/renewals.ts";
import { type Subscription, subscriptionSchema } from "../../shared/schemas.ts";
import { stamp, useWallet } from "../data/wallet.ts";
import { Choice, Field, Sheet, Switch } from "./bits.tsx";
import { CURRENCY_NAMES, toTyped } from "./text.ts";

const CYCLE_NAMES = [
  ["weekly", "Every week"],
  ["monthly", "Every month"],
  ["quarterly", "Every 3 months"],
  ["yearly", "Every year"],
] as const satisfies readonly (readonly [Cycle, string])[];

/** Lets him type netflix.com/cancel without the https part. */
function toLink(text: string): string | null {
  const typed = text.trim();
  if (!typed) return null;
  return /^[a-z][a-z\d+.-]*:/i.test(typed) ? typed : `https://${typed}`;
}

export function SubscriptionSheet({ editing, onClose }: { editing?: Subscription; onClose: () => void }) {
  const wallet = useWallet();
  const { settings, today } = wallet;
  const formId = useId();
  const restarting = Boolean(editing?.cancelledOn);
  // Starting again must never log the months in between.
  const firstDate = editing ? (restarting ? chargesUntil(editing, addDays(today, -1)).next : editing.nextRenewal) : addMonths(today, 1);
  const [kind, setKind] = useState(editing?.kind ?? "subscription");
  const [name, setName] = useState(editing?.name ?? "");
  const [amount, setAmount] = useState(editing ? toTyped(editing.amount) : "");
  const [currency, setCurrency] = useState<Currency>(editing?.currency ?? settings.spending);
  const [cycle, setCycle] = useState<Cycle>(editing?.cycle ?? "monthly");
  const [nextRenewal, setNextRenewal] = useState(firstDate);
  const [lastDay, setLastDay] = useState((editing?.anchorDay ?? 0) === 31);
  const [trial, setTrial] = useState(editing !== undefined && !restarting && editing.trial);
  const [picked, setPicked] = useState<Category | null>(editing?.category ?? null);
  const [cancelBy, setCancelBy] = useState((!restarting && editing?.cancelBy) || "");
  const [cancelUrl, setCancelUrl] = useState(editing?.cancelUrl ?? "");
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);

  const category = picked ?? (kind === "bill" ? "Bills" : "Subscriptions");
  const isLastDay = nextRenewal !== "" && cycle !== "weekly" && nextRenewal === monthEnd(nextRenewal) && parts(nextRenewal).day < 31;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const minor = toMinor(amount);
    if (!name.trim()) return setProblem("Type a name.");
    if (!minor) return setProblem(amountProblem(amount, "Type a price above zero."));
    if (!nextRenewal) return setProblem("Pick the next charge date.");
    const moved = !editing || restarting || nextRenewal !== editing.nextRenewal;
    if (moved && nextRenewal < today) return setProblem("The next charge can't be in the past.");
    if (cancelBy && cancelBy > nextRenewal) return setProblem("Cancel by should be on or before the next charge.");
    const day = parts(nextRenewal).day;
    const always31 = isLastDay && lastDay;
    // Next due on 28 February but really on the 30th: keep that, unless he changed the date.
    const keepDay = editing && !moved && cycle === editing.cycle && (!isLastDay || editing.anchorDay < 31);
    const checked = subscriptionSchema.safeParse({
      id: editing?.id ?? crypto.randomUUID(),
      kind,
      name: name.trim(),
      amount: minor,
      currency,
      category,
      cycle,
      nextRenewal,
      anchorDay: always31 ? 31 : keepDay ? editing.anchorDay : day,
      trial,
      cancelBy: cancelBy || null,
      cancelUrl: toLink(cancelUrl),
      cancelledOn: null,
      updatedAt: stamp(editing?.updatedAt),
      deleted: false,
    });
    if (!checked.success) {
      const field = checked.error.issues[0]?.path[0];
      return setProblem(field === "cancelUrl" ? "That link doesn't look right. Copy it from your browser." : "Check the details, then try again.");
    }
    setSaving(true);
    const saved = await wallet.saveSubscription(checked.data, editing);
    setSaving(false);
    if (!saved) return;
    wallet.say(`${restarting ? "Started" : "Saved"} ${checked.data.name}${wallet.syncNote(checked.data.id)}`);
    onClose();
  }

  return (
    <Sheet
      title={restarting ? "Start it again" : editing ? "Edit" : "Add a regular payment"}
      onClose={onClose}
      action={
        <button type="submit" form={formId} disabled={saving} className="btn-main">
          {restarting ? "Start again" : "Save"}
        </button>
      }
    >
      <form id={formId} onSubmit={(e) => void submit(e)} className="grid gap-5" noValidate>
        {problem && (
          <p role="alert" className="rounded-xl bg-raised px-4 py-3 font-semibold">
            {problem}
          </p>
        )}
        <Choice
          label="What is it?"
          value={kind}
          options={[
            ["subscription", "Subscription"],
            ["bill", "Regular bill"],
          ]}
          onChange={setKind}
        />
        <Field label="Name">
          <input className="field" value={name} maxLength={60} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="grid gap-3">
          <Field label="Price">
            <input className="field text-2xl! font-bold" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          {settings.twoCurrencies && <Choice label="Currency" value={currency} options={CURRENCY_NAMES} onChange={setCurrency} />}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="How often?">
            <select className="field" value={cycle} onChange={(e) => setCycle(e.target.value as Cycle)}>
              {CYCLE_NAMES.map(([value, text]) => (
                <option key={value} value={value}>
                  {text}
                </option>
              ))}
            </select>
          </Field>
          <Field label={trial ? "Trial ends" : "Next charge"}>
            <input type="date" className="field appearance-none" value={nextRenewal} onChange={(e) => setNextRenewal(e.target.value)} />
          </Field>
        </div>
        {isLastDay && <Switch label="Always the last day of the month" checked={lastDay} onChange={setLastDay} />}
        <Switch label="It's a free trial for now" checked={trial} onChange={setTrial} />
        <Field label="Category">
          <select className="field" value={category} onChange={(e) => setPicked(e.target.value as Category)}>
            {CATEGORIES.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        </Field>
        <Field label="Cancel by (optional)" hint="Some companies want notice a few days before the charge.">
          <input type="date" className="field appearance-none" value={cancelBy} onChange={(e) => setCancelBy(e.target.value)} />
        </Field>
        <Field label="Link to cancel it (optional)">
          <input className="field" type="url" inputMode="url" autoCapitalize="none" autoComplete="off" maxLength={480} value={cancelUrl} onChange={(e) => setCancelUrl(e.target.value)} />
        </Field>
        {editing && (
          <div className="grid gap-3 border-t border-line pt-5">
            {!restarting && <p className="text-sm text-soft">&ldquo;I cancelled it&rdquo; stops NoBroke logging it. It doesn&apos;t cancel with the company, so do that first.</p>}
            <div className="flex flex-wrap gap-3">
              {editing.cancelUrl && !restarting && (
                <a href={editing.cancelUrl} target="_blank" rel="noreferrer" className="btn">
                  Go to cancel page
                </a>
              )}
              {!restarting && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    onClose();
                    void wallet.cancelSubscription(editing);
                  }}
                >
                  I cancelled it
                </button>
              )}
              <button
                type="button"
                className="btn"
                onClick={() => {
                  onClose();
                  void wallet.deleteSubscription(editing);
                }}
              >
                Delete
              </button>
            </div>
            <p className="text-sm text-soft">Past charges stay in your expenses either way.</p>
          </div>
        )}
      </form>
    </Sheet>
  );
}
