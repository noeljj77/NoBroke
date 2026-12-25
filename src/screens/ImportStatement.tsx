import { type ChangeEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { CATEGORIES, type Category } from "../../shared/categories.ts";
import { addDays, monthOf } from "../../shared/dates.ts";
import { groupByShop, type History, identify, type ImportAnswer, type ImportGroup, type ImportItem, ruleFor, sortOut, toExpense } from "../../shared/import.ts";
import { convert, CURRENCIES, type Currency, type Money, rateOn } from "../../shared/money.ts";
import type { Statement } from "../../shared/statement.ts";
import { device, HALF_DONE } from "../data/device.ts";
import { SAMPLE_STATEMENT } from "../data/sampleStatement.ts";
import { type FileReading, readStatementFile } from "../data/statementFile.ts";
import { stamp, useWallet } from "../data/wallet.ts";
import { Amount, Choice, Field, Sheet, Switch } from "../ui/bits.tsx";
import { CURRENCY_NAMES, plainDay, shortDay } from "../ui/text.ts";

/** Everything he has done so far. Kept on this device only, until the payments are added. */
interface Work {
  statement: Statement;
  currency: Currency;
  answers: Record<string, ImportAnswer>;
  split: string[];
  /** Ask again about what he left out before. */
  again: boolean;
}

const PROBLEMS: Record<Exclude<Extract<FileReading, { ok: false }>["problem"], "locked">, string> = {
  "wrong-password": "That password didn't open it. The bank's email usually says what it is.",
  spreadsheet: "That is an Excel file. Open it in Numbers or Excel, export it as CSV, then choose the CSV.",
  picture: "That PDF is a picture, so there are no words to read. Download the statement from your bank's app or website instead.",
  unknown: "NoBroke couldn't find a table of payments in that file. It needs columns for the date, the details, and the amount or debit.",
  "no-reader": "The PDF reader could not load. Check your connection, and refresh NoBroke if an update is ready.",
  "too-big": "That file is too big to be a statement. Try a shorter time range.",
  empty: "There are no payments going out in that file.",
};

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

function totals(items: Money[]): Money[] {
  return CURRENCIES.map((currency) => ({ currency, amount: items.filter((i) => i.currency === currency).reduce((sum, i) => sum + i.amount, 0) })).filter((t) => t.amount > 0);
}

function Totals({ items, className }: { items: Money[]; className?: string }) {
  return totals(items).map((total, i) => (
    <span key={total.currency}>
      {i > 0 && " and "}
      <Amount {...total} {...(className && { className })} />
    </span>
  ));
}

export function ImportStatement({ onClose }: { onClose: () => void }) {
  const wallet = useWallet();
  const { isDemo, today, settings, backend } = wallet;
  const [work, setWork] = useState<Work | null>(null);
  const [resume, setResume] = useState<Work | null>(null);
  const [locked, setLocked] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isDemo) void device.get<Work>(HALF_DONE).then((saved) => saved && setResume(saved), () => undefined);
  }, [isDemo]);

  function keep(next: Work | null) {
    setWork(next);
    if (isDemo) return;
    // Losing this only means answering again, so it never gets in the way.
    void (next ? device.set(HALF_DONE, next) : device.remove(HALF_DONE)).catch(() => undefined);
  }

  async function read(file: Blob, typed = "") {
    setBusy(true);
    setProblem("");
    try {
      const reading = await readStatementFile(file, typed, today);
      if (reading.ok) {
        const { statement } = reading;
        setLocked(null);
        setPassword("");
        setResume(null);
        keep({ statement, currency: statement.currency ?? (settings.twoCurrencies ? settings.spending : settings.home), answers: {}, split: [], again: false });
      } else if (reading.problem === "locked") setLocked(file as File);
      else {
        if (reading.problem !== "wrong-password") setLocked(null);
        setProblem(PROBLEMS[reading.problem]);
      }
    } catch (error) {
      console.warn("The statement could not be read.", error);
      setLocked(null);
      setProblem("That file could not be read. It may be damaged. Download it again, then try once more.");
    }
    setBusy(false);
  }

  if (work) return <Questions work={work} onChange={keep} onClose={onClose} />;

  const alert = problem && (
    <p role="alert" className="rounded-xl bg-raised px-4 py-3 font-semibold">
      {problem}
    </p>
  );
  if (locked) {
    return (
      <Sheet title="Unlock the statement" onClose={onClose}>
        <form
          className="grid gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            void read(locked, password);
          }}
        >
          <p>This PDF has a password. The bank&apos;s email usually says what it is.</p>
          {alert}
          <Field label="Statement password" hint="It's used once on this device, and not saved.">
            <input type="password" className="field" autoComplete="off" autoCapitalize="none" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <button type="submit" className="btn-main min-h-12" disabled={busy || password === ""}>
            {busy ? "Opening it" : "Open it"}
          </button>
        </form>
      </Sheet>
    );
  }
  return (
    <Sheet title="Import a statement" onClose={onClose}>
      <div className="grid gap-5">
        <p>Choose a bank statement and NoBroke asks what each payment was, once per shop or person.</p>
        <p className="text-soft">
          The file is read on this device and never uploaded{backend.fixedToday ? "" : ". NoBroke saves only the date, amount and name of each payment, never account numbers or balances"}.
        </p>
        {alert}
        {resume && (
          <div className="grid gap-3 rounded-xl bg-raised p-4">
            <p>You were part-way through a statement.</p>
            <button type="button" className="btn-main min-h-12" onClick={() => setWork(resume)}>
              Carry on
            </button>
          </div>
        )}
        <div className="grid gap-2">
          <label className={`${resume ? "btn" : "btn-main"} relative min-h-12 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-text`}>
            {busy ? "Reading it" : "Choose a file"}
            <input
              type="file"
              accept=".csv,.pdf,.txt,text/csv,text/plain,application/pdf"
              disabled={busy}
              className="absolute -inset-px cursor-pointer opacity-0"
              onChange={(event: ChangeEvent<HTMLInputElement>) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void read(file);
              }}
            />
          </label>
          <p className="text-sm text-soft">CSV or PDF, with or without a password. If it came by email, save it to Files first.</p>
        </div>
        {isDemo && (
          <button type="button" className="btn min-h-12" disabled={busy} onClick={() => void read(new Blob([SAMPLE_STATEMENT]))}>
            Use a made-up statement
          </button>
        )}
      </div>
    </Sheet>
  );
}

/** Finds what is new, asks about it, and adds it. */
function Questions({ work, onChange, onClose }: { work: Work; onChange: (work: Work | null) => void; onClose: () => void }) {
  const wallet = useWallet();
  const { backend, settings, today, rules, subscriptions, expenses } = wallet;
  const { statement, currency, answers } = work;
  const [facts, setFacts] = useState<{ items: ImportItem[]; history: History } | null>(null);
  const [step, setStep] = useState<"found" | "ask" | "check">("found");
  const [at, setAt] = useState(0);
  const [counts, setCounts] = useState(true);
  const [problem, setProblem] = useState("");
  const [tries, setTries] = useState(0);
  const [saving, setSaving] = useState(false);

  const days = useMemo(() => statement.payments.map((p) => p.paidOn).sort(), [statement]);
  const from = days[0] ?? today;
  const to = days.at(-1) ?? today;
  useEffect(() => {
    let current = true;
    Promise.all([identify(statement.payments, currency), backend.history(addDays(from, -4), addDays(to, 4))]).then(
      ([items, history]) => current && setFacts({ items, history }),
      (error: unknown) => current && setProblem(error instanceof Error ? error.message : "That did not work. Try again."),
    );
    return () => {
      current = false;
    };
  }, [backend, statement, currency, from, to, tries]);

  // Each step starts at the top, and VoiceOver starts with its title.
  useEffect(() => {
    const dialog = document.querySelector("dialog.sheet[open]");
    dialog?.scrollTo(0, 0);
    if (step !== "ask") dialog?.querySelector("h2")?.focus();
  }, [step]);

  const sorted = useMemo(() => facts && sortOut(facts.items, facts.history, subscriptions), [facts, subscriptions]);
  const groups = useMemo(() => {
    if (!sorted || !facts) return [];
    return groupByShop(work.again ? [...sorted.fresh, ...sorted.leftOut] : sorted.fresh, [...facts.history.expenses, ...expenses], rules, new Set(work.split));
  }, [sorted, facts, expenses, rules, work.again, work.split]);

  const alert = problem && (
    <p role="alert" className="rounded-xl bg-raised px-4 py-3 font-semibold">
      {problem}
    </p>
  );
  if (!sorted || !facts) {
    return (
      <Sheet title="Import a statement" onClose={onClose}>
        <div className="grid gap-5">
          {alert || (
            <p role="status" className="text-soft">
              Checking what you already have
            </p>
          )}
          {problem && (
            <button
              type="button"
              className="btn-main min-h-12"
              onClick={() => {
                setProblem("");
                setTries(tries + 1);
              }}
            >
              Try again
            </button>
          )}
        </div>
      </Sheet>
    );
  }

  const questions = groups.filter((group) => group.guess === null);
  const answerFor = (group: ImportGroup): ImportAnswer => answers[group.key] ?? { category: group.guess ?? "Other", note: group.shop, owedBy: null };
  const answer = (group: ImportGroup, next: ImportAnswer) => onChange({ ...work, answers: { ...answers, [group.key]: next } });
  const items = groups.flatMap((group) => group.items);
  const adding = groups.filter((group) => answerFor(group).category !== null).flatMap((group) => group.items);

  async function save() {
    if (!facts) return;
    const { history } = facts;
    const rateFor = (day: string) => settings.ownRate ?? rateOn(history.rates, day);
    if (rateFor(today) === undefined) return setProblem("There is no exchange rate yet. Set your own in Settings, then try again.");
    setSaving(true);
    setProblem("");
    try {
      const before = new Map([...history.expenses, ...expenses].map((e) => [e.id, e]));
      const now = Date.now();
      const made = groups.flatMap((group) =>
        group.items.map((item) =>
          toExpense(item, answerFor(group), rateFor(item.paidOn) ?? wallet.rate, now, before.get(item.id), counts || monthOf(item.paidOn) !== monthOf(today)),
        ),
      );
      const learned = groups.flatMap((group) => {
        const { category } = answerFor(group);
        const rule = category && category !== "Other" && category !== group.guess && group.key.startsWith("shop:") ? ruleFor(group, category) : null;
        return rule ? [rule] : [];
      });
      // One he left out should not keep waiting in the review list either.
      const waiting = new Set(wallet.captures.map((capture) => capture.id));
      for (const e of made) if (e.deleted && waiting.has(e.id)) await backend.ignoreCapture(e.id, true);
      await wallet.saveMany({ expenses: made, subscriptions: [], rules: learned });
      onChange(null);
      onClose();
      const added = made.filter((e) => !e.deleted);
      const undo = () =>
        wallet
          .saveMany({ expenses: added.map((e) => ({ ...e, deleted: true, updatedAt: stamp(e.updatedAt) })), subscriptions: [], rules: [] })
          .then(() => wallet.say("Took them back out"), wallet.failed);
      wallet.say(added.length === 0 ? "Nothing was added" : `Added ${count(added.length, "expense")}`, added.length === 0 ? [] : [{ label: "Undo", run: () => void undo() }]);
    } catch (error) {
      // Some may have been saved already. Their IDs are fixed, so trying again never adds them twice.
      setProblem(`${error instanceof Error ? error.message : "That did not work."} Your answers are still here.`);
      setSaving(false);
    }
  }

  if (step === "ask") {
    const group = questions[at];
    if (group) {
      const next = () => (at + 1 < questions.length ? setAt(at + 1) : setStep("check"));
      const left = questions.length - at;
      return (
        <Sheet title={`Question ${at + 1} of ${questions.length}`} onClose={onClose}>
          <Question
            key={group.key}
            group={group}
            answer={answers[group.key]}
            onAnswer={(chosen) => {
              answer(group, chosen);
              next();
            }}
            onSplit={() => onChange({ ...work, split: [...work.split, group.key] })}
          >
            <div className="flex flex-wrap items-center justify-between gap-x-5 border-t border-line pt-3">
              <button type="button" className="btn-text" onClick={() => (at === 0 ? setStep("found") : setAt(at - 1))}>
                Back
              </button>
              {left > 3 && (
                <button
                  type="button"
                  className="btn-text"
                  onClick={() => {
                    const rest = questions.slice(at).map((g) => [g.key, answers[g.key] ?? { category: "Other" as const, note: g.shop, owedBy: null }] as const);
                    onChange({ ...work, answers: { ...answers, ...Object.fromEntries(rest) } });
                    setStep("check");
                  }}
                >
                  Put the last {left} in Other
                </button>
              )}
            </div>
          </Question>
        </Sheet>
      );
    }
  }

  if (step === "check") {
    const recent = adding.filter((item) => monthOf(item.paidOn) === monthOf(today));
    const worth = recent.reduce((sum, item) => sum + convert(item, settings.home, wallet.rate), 0);
    return (
      <Sheet
        title="Check, then add"
        onClose={onClose}
        action={
          <button type="button" className="btn-main" disabled={saving} onClick={() => void save()}>
            {saving ? "Adding" : adding.length === 0 ? "Finish" : `Add ${adding.length}`}
          </button>
        }
      >
        <div className="grid gap-4">
          {alert}
          {settings.budget && recent.length > 0 && (
            <div className="rounded-xl bg-raised px-4 py-3">
              <p>
                <Amount amount={worth} currency={settings.home} className="font-semibold" /> of this is from this month{counts ? ", so you'll have less that's safe to spend." : ". It still counts in the month's total."}
              </p>
              <Switch label="Count it in safe to spend" checked={counts} onChange={setCounts} />
            </div>
          )}
          <ul className="divide-y divide-line">
            {groups.map((group) => {
              const { category, note, owedBy } = answerFor(group);
              const name = note || group.shop || "Unknown";
              return (
                <li key={group.key} className="flex items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold wrap-anywhere">{name}</h3>
                    <p className="text-sm text-soft">
                      <Totals items={group.items} />
                      {group.items.length > 1 ? `, ${count(group.items.length, "payment")}` : `, ${shortDay(group.items[0]?.paidOn ?? today)}`}
                      {owedBy !== null && category !== null && `, ${owedBy || "someone"} owes you`}
                    </p>
                  </div>
                  <select
                    aria-label={`Category for ${name}`}
                    className="min-h-11 w-36 shrink-0 rounded-xl bg-raised px-3 font-semibold"
                    value={category ?? ""}
                    onChange={(e) => answer(group, { note, owedBy, category: e.target.value === "" ? null : (e.target.value as Category) })}
                  >
                    {CATEGORIES.map((option) => (
                      <option key={option}>{option}</option>
                    ))}
                    <option value="">Leave out</option>
                  </select>
                </li>
              );
            })}
          </ul>
          {questions.length > 0 && (
            <button
              type="button"
              className="btn-text justify-self-start"
              onClick={() => {
                setAt(questions.length - 1);
                setStep("ask");
              }}
            >
              Back to the questions
            </button>
          )}
        </div>
      </Sheet>
    );
  }

  const { already, leftOut } = sorted;
  const answered = questions.filter((group) => answers[group.key]).length;
  return (
    <Sheet title="What's in it" onClose={onClose}>
      <div className="grid gap-5">
        <div>
          {items.length > 0 ? (
            <>
              <p className="figure text-4xl">
                <Totals items={items} />
              </p>
              <p className="mt-2">
                {count(items.length, "new payment")}, {plainDay(from)} to {plainDay(to)}
              </p>
            </>
          ) : (
            <p className="text-lg font-semibold">There&apos;s nothing new in this statement.</p>
          )}
        </div>
        {alert}
        {settings.twoCurrencies && statement.payments.some((p) => p.currency === null) && (
          <Choice label="These amounts are in" showLabel value={currency} options={CURRENCY_NAMES} onChange={(value) => onChange({ ...work, currency: value })} />
        )}
        <ul className="grid gap-1 text-soft">
          {already.length > 0 && (
            <li>
              <details>
                <summary className="min-h-11 content-center underline decoration-line underline-offset-4">{count(already.length, "payment")} already in NoBroke, so skipped</summary>
                <ul className="mb-3 divide-y divide-line border-y border-line text-sm">
                  {already.map(({ item, as }) => (
                    <li key={item.id} className="flex justify-between gap-4 py-2">
                      <span className="min-w-0 wrap-anywhere">
                        {item.shop || "Unknown"}, {shortDay(item.paidOn)}
                        {as.toLowerCase() !== item.shop.toLowerCase() && `, saved as ${as}`}
                      </span>
                      <Amount amount={item.amount} currency={item.currency} className="columns" />
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          )}
          {statement.credits > 0 && <li>{count(statement.credits, "payment")} coming in, left out</li>}
          {leftOut.length > 0 && !work.again && (
            <li className="flex flex-wrap items-center gap-x-4">
              {count(leftOut.length, "payment")} you left out before
              <button type="button" className="btn-text" onClick={() => onChange({ ...work, again: true })}>
                Ask about {leftOut.length === 1 ? "it" : "them"} again
              </button>
            </li>
          )}
          {statement.unread > 0 && (
            <li className="text-text">
              {count(statement.unread, "row")} couldn&apos;t be read. Look for {statement.unread === 1 ? "it" : "them"} in the statement and add {statement.unread === 1 ? "it" : "them"} by hand.
            </li>
          )}
        </ul>
        {items.length > 0 ? (
          <div className="grid gap-2">
            <button
              type="button"
              className="btn-main min-h-12"
              onClick={() => {
                // Starts at the first one he has not answered.
                setAt(answered === questions.length ? 0 : questions.findIndex((group) => !answers[group.key]));
                setStep(questions.length === 0 ? "check" : answered === questions.length ? "check" : "ask");
              }}
            >
              {questions.length > answered ? `Answer ${count(questions.length - answered, "question")}` : "Check them"}
            </button>
            {questions.length < groups.length && <p className="text-sm text-soft">NoBroke knows {count(groups.length - questions.length, "of the names", "of the names")} already. You can check {groups.length - questions.length === 1 ? "it" : "them"} at the end.</p>}
          </div>
        ) : (
          <button
            type="button"
            className="btn-main min-h-12"
            onClick={() => {
              onChange(null);
              onClose();
            }}
          >
            Done
          </button>
        )}
        <button type="button" className="btn-text justify-self-start" onClick={() => onChange(null)}>
          Choose another file
        </button>
      </div>
    </Sheet>
  );
}

function Question({ group, answer, onAnswer, onSplit, children }: {
  group: ImportGroup;
  answer: ImportAnswer | undefined;
  onAnswer: (answer: ImportAnswer) => void;
  onSplit: () => void;
  children: ReactNode;
}) {
  const [note, setNote] = useState(answer?.note ?? group.shop);
  const [owedBy, setOwedBy] = useState(answer?.owedBy ?? null);
  const title = useRef<HTMLHeadingElement>(null);
  // The second half of a double tap on the last question must not answer this one.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(true), 500);
    return () => clearTimeout(timer);
  }, []);
  // Moves VoiceOver to the new question, and back to the top on a small phone.
  useEffect(() => {
    title.current?.focus();
    title.current?.closest("dialog")?.scrollTo(0, 0);
  }, []);
  const [first] = group.items;
  const choose = (category: Category | null) => onAnswer({ category, note: note.trim() || group.shop, owedBy });
  return (
    <div className={`grid gap-5 ${settled ? "" : "pointer-events-none"}`}>
      <div>
        <h3 ref={title} tabIndex={-1} className="text-2xl font-bold leading-tight outline-none wrap-anywhere">
          {group.shop === "" ? "What was this payment?" : group.toPerson ? `What did you pay ${group.shop} for?` : `What was ${group.shop}?`}
        </h3>
        {group.items.length === 1 && first ? (
          <p className="mt-2 text-soft">
            <Amount amount={first.amount} currency={first.currency} className="font-semibold text-text" /> on {plainDay(first.paidOn)}
          </p>
        ) : (
          <details className="mt-1">
            <summary className="min-h-11 content-center text-soft">
              <Totals items={group.items} className="font-semibold text-text" /> in {count(group.items.length, "payment")}. <span className="underline decoration-line underline-offset-4">See each one</span>
            </summary>
            <ul className="divide-y divide-line border-y border-line text-sm">
              {group.items.map((item) => (
                <li key={item.id} className="flex justify-between gap-4 py-2">
                  <span>{plainDay(item.paidOn)}</span>
                  <Amount amount={item.amount} currency={item.currency} className="columns" />
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      <div role="group" aria-label="Category" className="grid grid-cols-3 gap-2">
        {CATEGORIES.map((category) => (
          <button
            key={category}
            type="button"
            aria-pressed={answer?.category === category}
            onClick={() => choose(category)}
            className={`min-h-12 rounded-xl bg-raised px-1 text-[min(0.875rem,3.75vw)] font-semibold ${answer?.category === category ? "outline-2 outline-text" : ""}`}
          >
            {category}
          </button>
        ))}
      </div>
      <div className="grid gap-1">
        <button type="button" aria-pressed={answer?.category === null} className={`btn min-h-12 ${answer?.category === null ? "outline-2 outline-text" : ""}`} onClick={() => choose(null)}>
          Not spending, leave it out
        </button>
        {group.items.length > 1 && (
          <button type="button" className="btn-text justify-self-start" onClick={onSplit}>
            They were different things
          </button>
        )}
      </div>
      <details open={typeof answer?.owedBy === "string"}>
        <summary className="min-h-11 content-center font-semibold underline decoration-line underline-offset-4">Rename it, or say it was for a friend</summary>
        <div className="grid gap-4 pt-2">
          <Field label="Call it">
            <input className="field" value={note} maxLength={60} autoComplete="off" onChange={(e) => setNote(e.target.value)} />
          </Field>
          <Switch label="Someone still has to pay me back" checked={owedBy !== null} onChange={(on) => setOwedBy(on ? "" : null)} />
          {owedBy !== null && (
            <Field label="Who?">
              <input className="field" value={owedBy} maxLength={60} autoComplete="off" onChange={(e) => setOwedBy(e.target.value)} />
            </Field>
          )}
          <p className="text-sm text-soft">Then pick a category above.</p>
        </div>
      </details>
      {children}
    </div>
  );
}
