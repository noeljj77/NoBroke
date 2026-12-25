import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { amountProblem, convert, type Currency, formatMoney, MAX_AMOUNT, toMinor } from "../../shared/money.ts";
import type { Settings } from "../../shared/schemas.ts";
import { signIn } from "../data/api.ts";
import { InstallGuide } from "../ui/InstallGuide.tsx";
import { CURRENCY_NAMES, zoneOf } from "../ui/text.ts";

const page = "mx-auto grid min-h-dvh w-full max-w-md content-center gap-6 px-6 pb-[calc(env(safe-area-inset-bottom)+2rem)] pt-[calc(env(safe-area-inset-top)+2rem)]";

export function SignIn({ onSignedIn, onDemo }: { onSignedIn: () => void; onDemo: () => void }) {
  const [passcode, setPasscode] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await signIn(passcode);
      onSignedIn();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "That did not work. Try again.");
      setBusy(false);
    }
  }
  return (
    <main className={page}>
      <div>
        <h1 className="figure text-7xl">NoBroke</h1>
        <p className="mt-4 text-lg text-soft">Know what you can spend today, in rupees and dirhams.</p>
      </div>
      <form onSubmit={(e) => void submit(e)} className="grid gap-3">
        <input type="text" name="username" autoComplete="username" value="NoBroke" readOnly hidden />
        <label className="text-sm text-soft" htmlFor="passcode">
          Passcode
        </label>
        <input id="passcode" type="password" autoComplete="current-password" className="field" value={passcode} onChange={(e) => setPasscode(e.target.value)} aria-describedby="problem" />
        <p id="problem" role="alert" className="empty:hidden">
          {problem}
        </p>
        <button type="submit" className="btn-main min-h-12" disabled={busy || passcode === ""}>
          Sign in
        </button>
      </form>
      <button type="button" className="btn-text justify-self-start" onClick={onDemo}>
        Try it with sample data
      </button>
      <InstallGuide />
    </main>
  );
}

/** Shown once, right after setup. */
export function ImportOffer({ onImport, onSkip }: { onImport: () => void; onSkip: () => void }) {
  return (
    <main className={page}>
      <h1 className="text-3xl font-bold leading-tight">Want to start with your past spending?</h1>
      <p className="text-soft">Choose a bank statement and NoBroke asks what each payment was, so you don&apos;t have to type them in. The file is read on this device and never uploaded.</p>
      <div className="grid gap-3">
        <button type="button" className="btn-main min-h-12" onClick={onImport}>
          Import a statement
        </button>
        <button type="button" className="btn min-h-12" onClick={onSkip}>
          Start empty
        </button>
      </div>
      <p className="text-sm text-soft">You can also do this later, from Expenses or Settings.</p>
    </main>
  );
}

export function Setup({ rate, onDone }: { rate: number | null; onDone: (settings: Settings) => Promise<boolean> }) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [two, setTwo] = useState(true);
  const [home, setHome] = useState<Currency>("INR");
  const [spending, setSpending] = useState<Currency>("AED");
  const [budget, setBudget] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  // Each question is a step in the history, so the phone's Back goes to the one before it.
  useEffect(() => {
    // Refreshing starts again from the first question.
    history.replaceState(null, "");
    const onBack = () => setStep((now) => Math.min(now, (history.state as { step?: number } | null)?.step ?? 0));
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, []);

  async function finish(withBudget: boolean) {
    const amount = withBudget ? toMinor(budget) : null;
    if (withBudget && (!amount || amount > MAX_AMOUNT)) return setProblem(amountProblem(budget, "Type an amount above zero, or skip this."));
    setBusy(true);
    const place = two ? spending : home;
    const ok = await onDone({
      name: name.trim(),
      twoCurrencies: two,
      home,
      spending: place,
      budget: amount ? { amount, currency: home } : null,
      ownRate: null,
      timeZone: zoneOf(spending),
      lastBackup: null,
    });
    if (ok) history.go(-step);
    else setBusy(false);
  }

  const other: Currency = home === "INR" ? "AED" : "INR";
  const sample = { amount: other === "AED" ? 4500 : 100000, currency: other };
  const pick = (label: string, chosen: boolean, onClick: () => void) => (
    <button key={label} type="button" aria-pressed={chosen} onClick={onClick} className={`min-h-14 rounded-2xl border bg-tile px-5 text-left text-lg font-semibold ${chosen ? "border-text" : "border-line text-soft"}`}>
      {label}
    </button>
  );

  const steps: { title: string; body: ReactNode }[] = [
    {
      title: "What should I call you?",
      body: <input aria-label="Your name" className="field" value={name} maxLength={40} autoComplete="given-name" onChange={(e) => setName(e.target.value)} />,
    },
    {
      title: "Do you spend in more than one currency?",
      body: [pick("Yes, rupees and dirhams", two, () => setTwo(true)), pick("Just one", !two, () => setTwo(false))],
    },
    {
      title: two ? "Which one should totals be in?" : "Which one do you use?",
      body: (
        <>
          {CURRENCY_NAMES.map(([value, text]) => pick(text, home === value, () => setHome(value)))}
          {two && rate !== null && (
            <p className="text-soft">
              {formatMoney(sample)} shows as about {formatMoney({ amount: Math.round(convert(sample, home, rate) / 100) * 100, currency: home })}.
            </p>
          )}
        </>
      ),
    },
    {
      title: "Where are you spending right now?",
      body: [pick("India", spending === "INR", () => setSpending("INR")), pick("UAE", spending === "AED", () => setSpending("AED"))],
    },
    {
      title: "What's your monthly budget?",
      body: (
        <>
          <input aria-label={`Monthly budget in ${home === "INR" ? "rupees" : "dirhams"}`} className="field" inputMode="decimal" placeholder={home === "INR" ? "₹" : "AED"} value={budget} autoComplete="off" onChange={(e) => setBudget(e.target.value)} />
          {two && <p className="text-soft">One budget covers both currencies.</p>}
          <p role="alert" className="empty:hidden">
            {problem}
          </p>
        </>
      ),
    },
  ];
  const current = steps[step];
  const last = step === steps.length - 1;
  if (!current) return null;

  return (
    <main className={page}>
      <form
        className="grid gap-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (last) void finish(true);
          else {
            history.pushState({ step: step + 1 }, "");
            setStep(step + 1);
          }
        }}
      >
        <p className="text-soft">
          {step + 1} of {steps.length}
        </p>
        <h1 className="text-3xl font-bold leading-tight">{current.title}</h1>
        <div className="grid gap-3">{current.body}</div>
        <div className="flex gap-3">
          {step > 0 && (
            <button type="button" className="btn min-h-12" onClick={() => history.back()}>
              Back
            </button>
          )}
          <button type="submit" className="btn-main min-h-12 flex-1" disabled={busy}>
            {last ? "Finish" : "Next"}
          </button>
        </div>
        {last && (
          <button type="button" className="btn-text justify-self-center" disabled={busy} onClick={() => void finish(false)}>
            Skip the budget
          </button>
        )}
      </form>
    </main>
  );
}
