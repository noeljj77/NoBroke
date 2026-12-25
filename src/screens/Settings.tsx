import { type ChangeEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { type Backup, backupSchema, toCsv, toRestore } from "../../shared/backup.ts";
import { amountProblem, convert, type Currency, formatMoney, MAX_AMOUNT, switchCurrency, toMinor } from "../../shared/money.ts";
import { ONLY_DEMO } from "../data/demo.ts";
import { stamp, useWallet } from "../data/wallet.ts";
import { CaptureSetup } from "./CaptureSetup.tsx";
import { Reminders } from "./Reminders.tsx";
import { Choice, Field, Sheet, Switch } from "../ui/bits.tsx";
import { CURRENCY_NAMES, plainDay, PLACES, toTyped, zoneOf } from "../ui/text.ts";

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="tile grid grid-cols-1 content-start gap-5">
      <h2 className="text-lg font-bold">{title}</h2>
      {children}
    </section>
  );
}

/** What is typed but not saved yet, for one tab. A refresh gives no chance to save it properly. */
const draftKey = (label: string) => `draft:${label}`;

/** A box that saves when he leaves it or presses return, and when he leaves the page or refreshes. */
function SavedField(props: {
  label: string;
  hint?: string;
  value: string;
  numeric?: boolean;
  onSave: (text: string) => string | null;
}) {
  const { isDemo, say } = useWallet();
  const key = draftKey(props.label);
  const [text, setText] = useState(() => (isDemo ? null : sessionStorage.getItem(key)) ?? props.value);
  const [seen, setSeen] = useState(props.value);
  const [problem, setProblem] = useState<string | null>(null);
  if (seen !== props.value) {
    setSeen(props.value);
    setText(props.value);
  }
  function save() {
    sessionStorage.removeItem(key);
    const wrong = text === props.value ? null : props.onSave(text);
    setProblem(wrong);
    return wrong;
  }
  const latest = useRef(save);
  useEffect(() => {
    latest.current = save;
  });
  useEffect(() => {
    // Typed before a refresh.
    if (sessionStorage.getItem(key) !== null) latest.current();
    // Going back removes this box without leaving it first.
    return () => {
      const wrong = latest.current();
      if (wrong) say(`${props.label} was not changed. ${wrong}`);
    };
  }, [key, props.label, say]);
  return (
    <div>
      <Field label={props.label} {...(props.hint && { hint: props.hint })}>
        <input
          className="field"
          value={text}
          maxLength={40}
          inputMode={props.numeric ? "decimal" : "text"}
          autoComplete="off"
          onChange={(e) => {
            setText(e.target.value);
            if (!isDemo) sessionStorage.setItem(key, e.target.value);
          }}
          onBlur={save}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
      </Field>
      {problem && (
        <p role="alert" className="mt-1.5 text-sm font-semibold">
          {problem}
        </p>
      )}
    </div>
  );
}

export function SettingsScreen({ onImport }: { onImport: () => void }) {
  const wallet = useWallet();
  const { settings, marketRate, rate } = wallet;
  const [sheet, setSheet] = useState<"backup" | "reprice" | "leave" | null>(null);
  const budgetCurrency = settings.budget?.currency ?? settings.home;
  const set = (change: Partial<typeof settings>) => void wallet.saveSettings({ ...settings, ...change });

  return (
    <div className="grid grid-cols-1 gap-x-12 lg:grid-cols-2">
      <h1 className="col-span-full pb-5 text-xl font-bold">Settings</h1>
      <Group title="Budget">
        <SavedField
          label={`Monthly budget in ${budgetCurrency === "INR" ? "rupees" : "dirhams"}`}
          hint="Leave it empty for no budget."
          numeric
          value={settings.budget ? toTyped(settings.budget.amount) : ""}
          onSave={(text) => {
            if (text.trim() === "") {
              set({ budget: null });
              return null;
            }
            const amount = toMinor(text);
            if (!amount || amount > MAX_AMOUNT) return amountProblem(text, "Type an amount above zero.");
            set({ budget: { amount, currency: budgetCurrency } });
            return null;
          }}
        />
        {settings.twoCurrencies && settings.budget && (
          <Choice
            label="Budget currency"
            showLabel
            value={budgetCurrency}
            options={CURRENCY_NAMES}
            onChange={(currency) => {
              if (!settings.budget) return;
              set({ budget: switchCurrency(settings.budget, currency, rate) });
            }}
          />
        )}
      </Group>

      <Group title="You">
        <SavedField
          label="Name"
          value={settings.name}
          onSave={(name) => {
            set({ name: name.trim() });
            return null;
          }}
        />
        <Choice
          label="Where you are now"
          showLabel
          value={settings.timeZone === "Asia/Dubai" ? "AED" : "INR"}
          options={PLACES}
          onChange={(place: Currency) => set({ timeZone: zoneOf(place), ...(settings.twoCurrencies && { spending: place }) })}
        />
      </Group>

      <Group title="Currencies">
        <Switch label="I spend in rupees and dirhams" checked={settings.twoCurrencies} onChange={(on) => set({ twoCurrencies: on, ...(!on && { spending: settings.home }) })} />
        <Choice label={settings.twoCurrencies ? "Show totals in" : "Your currency"} showLabel value={settings.home} options={CURRENCY_NAMES} onChange={(home) => set({ home, ...(!settings.twoCurrencies && { spending: home }) })} />
        {settings.twoCurrencies && (
          <>
            <SavedField
              label="Your own rate, in rupees per dirham"
              hint="For when your card or exchange house charges differently. Leave it empty to use the daily rate."
              numeric
              value={settings.ownRate === null ? "" : String(settings.ownRate)}
              onSave={(text) => {
                if (text.trim() === "") {
                  set({ ownRate: null });
                  return null;
                }
                const own = Number(text.trim());
                if (!Number.isFinite(own) || own < 1 || own > 1000) return "Type rupees for one dirham, such as 25.10.";
                set({ ownRate: own });
                return null;
              }}
            />
            {settings.ownRate !== null && (
              <button type="button" className="btn justify-self-start" onClick={() => setSheet("reprice")}>
                Use it for past expenses too
              </button>
            )}
            <p className="text-sm text-soft">
              {marketRate ? `Daily rate: ₹${marketRate.rate.toFixed(2)} per dirham, from ${plainDay(marketRate.day)}. ` : "The daily rate has not arrived yet. "}
              <a className="text-text underline underline-offset-4" href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer">
                Rates By Exchange Rate API
              </a>
            </p>
          </>
        )}
      </Group>

      <Group title="Bank statement">
        <p className="text-soft">Bring in past payments from a CSV or PDF, instead of typing them. NoBroke asks what each one was.</p>
        <button type="button" className="btn justify-self-start" onClick={onImport}>
          Import a statement
        </button>
      </Group>

      <Group title="Your data">
        <p className="text-soft">{settings.lastBackup ? `Last backup: ${plainDay(settings.lastBackup)}.` : "You haven't saved a backup yet."}</p>
        <button type="button" className="btn justify-self-start" onClick={() => setSheet("backup")}>
          Save a backup or spreadsheet
        </button>
        <Import />
      </Group>

      {/* These grow when the server answers, so everything he might be about to tap is above them. */}
      {!wallet.isDemo && <Reminders />}
      {!wallet.isDemo && <CaptureSetup />}

      <Group title={wallet.isDemo ? "Sample data" : "This device"}>
        <p className="text-soft">{wallet.isDemo ? "These numbers are made up, and changes disappear when you leave or refresh." : "You stay signed in for 90 days."}</p>
        <button type="button" className="btn justify-self-start" onClick={() => (wallet.sync.waiting.size > 0 ? setSheet("leave") : void wallet.signOut())}>
          {ONLY_DEMO ? "Start again" : wallet.isDemo ? "Leave the sample" : "Sign out"}
        </button>
      </Group>

      {sheet === "backup" && <BackupSheet onClose={() => setSheet(null)} />}
      {sheet === "leave" && <LeaveSheet onClose={() => setSheet(null)} />}
      {sheet === "reprice" && <RepriceSheet onClose={() => setSheet(null)} />}
    </div>
  );
}

/** The files are made before the button is shown, because iOS only opens its share sheet straight from a tap. */
function BackupSheet({ onClose }: { onClose: () => void }) {
  const wallet = useWallet();
  const { backend, failed, today, settings } = wallet;
  const [data, setData] = useState<Backup | null>(null);
  useEffect(() => {
    backend.backup().then(setData, (error: unknown) => {
      failed(error);
      onClose();
    });
  }, [backend, failed, onClose]);

  async function give(file: File, isBackup: boolean) {
    const touch = matchMedia("(pointer: coarse)").matches;
    if (touch && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) wallet.say("The file could not be shared. Try again.");
        return;
      }
    } else {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(file);
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    }
    if (isBackup) await wallet.saveSettings({ ...settings, lastBackup: today });
  }

  return (
    <Sheet title="Save your data" onClose={onClose}>
      {data ? (
        <div className="grid gap-5">
          <p className="text-soft">{data.expenses.length} entries are ready. Keep the file somewhere private.</p>
          <div className="grid gap-2">
            <button type="button" className="btn-main min-h-12" onClick={() => void give(new File([JSON.stringify(data)], `nobroke-export-${today}.json`, { type: "application/json" }), true)}>
              Save backup
            </button>
            <p className="text-sm text-soft">Everything, in a file NoBroke can bring back.</p>
          </div>
          <div className="grid gap-2">
            <button type="button" className="btn min-h-12" onClick={() => void give(new File([toCsv(data.expenses)], `nobroke-export-${today}.csv`, { type: "text/csv" }), false)}>
              Save spreadsheet
            </button>
            <p className="text-sm text-soft">Your expenses as CSV, for Excel or Numbers.</p>
          </div>
        </div>
      ) : (
        <p role="status" className="text-soft">
          Getting your data ready
        </p>
      )}
    </Sheet>
  );
}

function Import() {
  const wallet = useWallet();
  const [busy, setBusy] = useState(false);
  async function read(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const parsed = backupSchema.safeParse(await file.text().then(JSON.parse).catch(() => null));
      if (!parsed.success) {
        wallet.say("That is not a NoBroke backup. Choose the .json file you saved from here.");
        return;
      }
      const current = await wallet.backend.backup();
      const now = Date.now();
      const expenses = toRestore(parsed.data.expenses, current.expenses, now);
      const subscriptions = toRestore(parsed.data.subscriptions, current.subscriptions, now);
      const rules = Object.entries(parsed.data.rules)
        .filter(([word]) => !Object.hasOwn(current.rules, word))
        .map(([word, category]) => ({ word, category }));
      await wallet.saveMany({ expenses, subscriptions, rules });
      wallet.say(expenses.length === 0 ? "Everything in that backup is already here" : `Brought in ${expenses.length} ${expenses.length === 1 ? "entry" : "entries"}`);
    } catch (error) {
      wallet.failed(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <label className="btn relative justify-self-start focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-text">
      {busy ? "Bringing it in" : "Bring in a backup"}
      <input type="file" accept="application/json,.json" disabled={busy} onChange={(e) => void read(e)} className="absolute -inset-px cursor-pointer opacity-0" />
    </label>
  );
}

function LeaveSheet({ onClose }: { onClose: () => void }) {
  const wallet = useWallet();
  const [busy, setBusy] = useState(false);
  const count = wallet.sync.waiting.size;
  async function sync() {
    setBusy(true);
    try {
      await wallet.refresh();
    } catch (error) {
      wallet.failed(error);
    }
    setBusy(false);
  }
  return (
    <Sheet title="Sign out?" onClose={onClose}>
      <div className="grid gap-4">
        <p>
          {count === 0
            ? "Everything has synced. It's safe to sign out."
            : `${count} ${count === 1 ? "change has" : "changes have"} not synced yet. Signing out now deletes ${count === 1 ? "it" : "them"} from this device for good.`}
        </p>
        {count > 0 && (
          <button type="button" className="btn-main min-h-12" disabled={busy} onClick={() => void sync()}>
            {busy ? "Syncing" : "Sync first"}
          </button>
        )}
        <button type="button" className="btn min-h-12" disabled={busy} onClick={() => void wallet.signOut()}>
          {count > 0 ? "Sign out and delete" : "Sign out"}
        </button>
      </div>
    </Sheet>
  );
}

function RepriceSheet({ onClose }: { onClose: () => void }) {
  const wallet = useWallet();
  const own = wallet.settings.ownRate;
  const [busy, setBusy] = useState(false);
  if (own === null) return null;
  async function apply(rate: number) {
    setBusy(true);
    try {
      const { expenses } = await wallet.backend.backup();
      const changed = expenses.filter((e) => e.rate !== rate).map((e) => ({ ...e, rate, updatedAt: stamp(e.updatedAt) }));
      await wallet.saveMany({ expenses: changed, subscriptions: [], rules: [] });
      wallet.say(`Changed the rate on ${changed.length} ${changed.length === 1 ? "entry" : "entries"}`);
      onClose();
    } catch (error) {
      wallet.failed(error);
      setBusy(false);
    }
  }
  return (
    <Sheet title="Change past expenses?" onClose={onClose}>
      <div className="grid gap-5">
        <p>
          Every past expense will use ₹{own} per dirham, so {formatMoney({ amount: 10000, currency: "AED" })} becomes {formatMoney({ amount: convert({ amount: 10000, currency: "AED" }, "INR", own), currency: "INR" })}. Past totals will move, and the old daily rates are replaced for good.
        </p>
        <p className="text-soft">Save a backup first if you might want them back.</p>
        <button type="button" className="btn-main min-h-12" disabled={busy} onClick={() => void apply(own)}>
          Change past expenses
        </button>
      </div>
    </Sheet>
  );
}
