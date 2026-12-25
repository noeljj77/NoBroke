import { useCallback, useEffect, useRef, useState } from "react";
import { monthOf } from "../shared/dates.ts";
import { stillToCharge } from "../shared/renewals.ts";
import type { AppState, Expense, Settings, Subscription } from "../shared/schemas.ts";
import { safeToSpend } from "../shared/stats.ts";
import { ApiError, type Backend } from "./data/api.ts";
import { createDemo, ONLY_DEMO } from "./data/demo.ts";
import { useUpdate } from "./data/install.ts";
import { renewReminders } from "./data/reminders.ts";
import { createSynced } from "./data/synced.ts";
import { useWallet, useWalletState, WalletContext } from "./data/wallet.ts";
import { Expenses } from "./screens/Expenses.tsx";
import { Home } from "./screens/Home.tsx";
import { ImportStatement } from "./screens/ImportStatement.tsx";
import { SettingsScreen } from "./screens/Settings.tsx";
import { Subscriptions } from "./screens/Subscriptions.tsx";
import { WrappedStory } from "./screens/WrappedStory.tsx";
import { ImportOffer, Setup, SignIn } from "./screens/Welcome.tsx";
import { Icon } from "./ui/bits.tsx";
import { type Draft, ExpenseSheet } from "./ui/ExpenseSheet.tsx";
import { QuickAdd } from "./ui/QuickAdd.tsx";
import { SubscriptionSheet } from "./ui/SubscriptionSheet.tsx";
import { inMonth } from "./ui/text.ts";
import { useKeyboardSpace } from "./ui/useKeyboardSpace.ts";

const synced = ONLY_DEMO ? createDemo() : createSynced();

type Stage =
  | { name: "loading" }
  | { name: "signed-out" }
  | { name: "problem"; message: string }
  | { name: "open"; backend: Backend; first: AppState };

export function App() {
  const [stage, setStage] = useState<Stage>({ name: "loading" });
  const open = useCallback(
    (backend: Backend) =>
      // What this device remembers comes first, so the app opens at once.
      backend
        .cached()
        .catch(() => null)
        .then((saved) => saved ?? backend.load())
        .then(
          (first) => setStage({ name: "open", backend, first }),
          (error: unknown) =>
            setStage(
              error instanceof ApiError && error.status === 401
                ? { name: "signed-out" }
                : { name: "problem", message: error instanceof Error ? error.message : "Something went wrong." },
            ),
        ),
    [],
  );
  const signedOut = useCallback(() => {
    // The public demo has nothing to sign in to, so leaving it starts it again.
    if (ONLY_DEMO) location.replace("/");
    else setStage({ name: "signed-out" });
  }, []);
  useEffect(() => void open(synced), [open]);

  switch (stage.name) {
    case "loading":
      return <p className="sr-only" role="status">Opening NoBroke</p>;
    case "signed-out":
      return <SignIn onSignedIn={() => void open(synced)} onDemo={() => void open(createDemo())} />;
    case "problem":
      return (
        <main className="mx-auto grid min-h-dvh max-w-md content-center gap-5 p-6">
          <h1 className="text-3xl font-bold">NoBroke could not open</h1>
          <p>{stage.message}</p>
          <button type="button" className="btn-main justify-self-start" onClick={() => void open(synced)}>
            Try again
          </button>
        </main>
      );
    case "open":
      return <Wallet backend={stage.backend} first={stage.first} onSignedOut={signedOut} />;
  }
}

function Wallet({ backend, first, onSignedOut }: { backend: Backend; first: AppState; onSignedOut: () => void }) {
  const wallet = useWalletState(backend, first, onSignedOut);
  /** Set once setup ends, so the offer to import comes right after it and never again. */
  const [start, setStart] = useState<"offer" | "import" | null>(null);
  const finish = async (settings: Settings) => {
    const saved = await wallet.saveSettings(settings);
    if (saved) setStart("offer");
    return saved;
  };
  return (
    <WalletContext value={wallet}>
      {!wallet.settings ? (
        <Setup rate={wallet.rate} onDone={finish} />
      ) : start === "offer" ? (
        <ImportOffer onImport={() => setStart("import")} onSkip={() => setStart(null)} />
      ) : (
        <Main startImport={start === "import"} />
      )}
      <ToastBar toast={wallet.toast} onHide={wallet.hideToast} raised={wallet.settings !== null} />
    </WalletContext>
  );
}

const TABS = [
  ["home", "Home", "home"],
  ["expenses", "Expenses", "list"],
  ["subscriptions", "Subscriptions", "repeat"],
  ["settings", "Settings", "settings"],
] as const;
type Tab = (typeof TABS)[number][0];

/** A reminder opens #subscription=<id>, which is the Subscriptions tab with that one open. */
const LINK = /^#subscription=([\w-]+)$/;
const readTab = (): Tab => (LINK.test(location.hash) ? "subscriptions" : (TABS.find(([id]) => `#${id}` === location.hash)?.[0] ?? "home"));

function Main({ startImport }: { startImport: boolean }) {
  const wallet = useWallet();
  const { settings, expenses, subscriptions, today, rate } = wallet;
  const [tab, setTab] = useState<Tab>(readTab);
  const [sheet, setSheet] = useState<{ key: number; editing?: Expense; start?: Draft } | null>(null);
  const [regular, setRegular] = useState<{ key: number; editing?: Subscription } | null>(null);
  const [importing, setImporting] = useState(startImport);
  const [story, setStory] = useState<string | null>(null);
  const typing = useKeyboardSpace();
  const update = useUpdate();

  const listed = useRef(subscriptions);
  useEffect(() => {
    listed.current = subscriptions;
  }, [subscriptions]);
  useEffect(() => {
    const onHash = () => {
      setTab(readTab());
      window.scrollTo(0, 0);
      const wanted = LINK.exec(location.hash)?.[1];
      if (!wanted) return;
      // So that going back, or opening the app again, does not open it a second time.
      history.replaceState(null, "", "#subscriptions");
      const editing = listed.current.find((s) => s.id === wanted);
      if (editing) setRegular({ key: Date.now(), editing });
    };
    onHash();
    const onMessage = (event: MessageEvent) => {
      const open = (event.data as { open?: unknown } | null)?.open;
      if (typeof open === "string") location.hash = open;
    };
    window.addEventListener("hashchange", onHash);
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("hashchange", onHash);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, []);
  const { backend } = wallet;
  useEffect(() => void (wallet.isDemo || renewReminders(backend).catch(() => undefined)), [backend, wallet.isDemo]);
  const go = (next: Tab) => {
    location.hash = next;
  };
  const edit = (expense: Expense) => setSheet({ key: Date.now(), editing: expense });
  const openRegular = (editing?: Subscription) => setRegular({ key: Date.now(), ...(editing && { editing }) });
  const start = (draft: Draft) => setSheet({ key: Date.now(), start: draft });

  const safe = safeToSpend({
    budget: settings.budget,
    entries: expenses.filter(inMonth(monthOf(today))),
    stillToCharge: stillToCharge(subscriptions, today, settings.budget?.currency ?? settings.home, rate),
    today,
    currency: settings.home,
    rate,
  });

  return (
    <div className="lg:grid lg:grid-cols-[13rem_minmax(0,1fr)]">
      <nav
        aria-label="Main"
        className={`fixed inset-x-0 bottom-0 z-30 bg-ink pb-[env(safe-area-inset-bottom)] lg:sticky lg:top-0 lg:block lg:h-dvh lg:border-r lg:border-line lg:p-5 ${typing ? "hidden" : ""}`}
      >
        <p className="figure mb-8 hidden text-3xl lg:block">NoBroke</p>
        <ul className="flex lg:grid lg:gap-1">
          {TABS.map(([id, label, icon]) => (
            <li key={id} className="flex-1">
              <a
                href={`#${id}`}
                aria-current={tab === id ? "page" : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-semibold lg:min-h-12 lg:flex-row lg:justify-start lg:gap-3 lg:rounded-xl lg:px-3 lg:text-base ${tab === id ? "text-text lg:bg-raised" : "text-soft"}`}
              >
                <Icon name={icon} />
                {label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <main className="mx-auto w-full max-w-5xl">
        <div
          className={`px-5 pt-[calc(env(safe-area-inset-top)+1rem)] sm:px-6 lg:pt-8 ${tab === "settings" ? "pb-[calc(env(safe-area-inset-bottom)+5rem)]" : "pb-[calc(env(safe-area-inset-bottom)+12.5rem)] lg:pb-4"}`}
        >
          {update && (
            <div role="status" className="tile mb-3 flex items-center justify-between gap-4 py-3!">
              <p>Update ready</p>
              <button type="button" className="btn-main" onClick={update}>
                Refresh
              </button>
            </div>
          )}
          {wallet.sync.offline && (
            <p role="status" className="mb-3 text-sm text-soft">
              You&apos;re offline. {wallet.sync.waiting.size > 0 ? "Your changes are saved here and will sync later." : "You can still add expenses."}
            </p>
          )}
          {wallet.isDemo && (
            <p className="mb-3 text-sm text-soft">
              You&apos;re looking at made-up data.
              {ONLY_DEMO && (
                <>
                  {" "}
                  Nothing you do here is saved.{" "}
                  <a className="text-text underline underline-offset-4" href="https://github.com/noeljj77/NoBroke" target="_blank" rel="noreferrer">
                    Run your own copy
                  </a>
                </>
              )}
            </p>
          )}
          {tab === "home" && <Home safe={safe} onForm={start} onOpen={edit} onWrapped={setStory} onSubscription={openRegular} onSettings={() => go("settings")} onExpenses={() => go("expenses")} onImport={() => setImporting(true)} />}
          {tab === "expenses" && <Expenses onOpen={edit} onWrapped={setStory} onImport={() => setImporting(true)} />}
          {tab === "subscriptions" && <Subscriptions onOpen={openRegular} />}
          {tab === "settings" && <SettingsScreen onImport={() => setImporting(true)} />}
        </div>
        {tab !== "settings" && (
          <div
            className={`fixed inset-x-0 z-20 border-t border-line bg-ink px-5 py-3 lg:sticky lg:bottom-0 lg:border-0 lg:px-6 lg:pb-6 ${typing ? "bottom-(--keyboard)" : "bottom-[calc(env(safe-area-inset-bottom)+3.5rem)]"}`}
          >
            {tab === "subscriptions" ? (
              <button type="button" className="btn-main min-h-13 w-full" onClick={() => openRegular()}>
                <Icon name="plus" />
                Add a subscription or bill
              </button>
            ) : (
              <QuickAdd share={safe.state === "no-budget" ? null : safe.share} onForm={start} />
            )}
          </div>
        )}
      </main>

      {sheet && (
        <ExpenseSheet
          key={sheet.key}
          {...(sheet.editing && { editing: sheet.editing })}
          {...(sheet.start && { start: sheet.start })}
          onClose={() => setSheet(null)}
          onOpen={start}
        />
      )}
      {importing && <ImportStatement onClose={() => setImporting(false)} />}
      {story && <WrappedStory month={story} onClose={() => setStory(null)} />}
      {regular && <SubscriptionSheet key={regular.key} {...(regular.editing && { editing: regular.editing })} onClose={() => setRegular(null)} />}
    </div>
  );
}

function ToastBar({ toast, onHide, raised }: {
  toast: { id: number; text: string; actions: { label: string; run: () => void }[] } | null;
  onHide: () => void;
  raised: boolean;
}) {
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(onHide, toast.actions.length > 0 ? 7000 : 4500);
    return () => clearTimeout(timer);
  }, [toast, onHide]);
  return (
    <div role="status" className={`pointer-events-none fixed inset-x-3 z-40 mx-auto max-w-md ${raised ? "bottom-[calc(env(safe-area-inset-bottom)+max(var(--keyboard,0px),3.5rem)+8.5rem)]" : "bottom-[calc(env(safe-area-inset-bottom)+1rem)]"} lg:bottom-28`}>
      {toast && (
        <div className="pointer-events-auto flex flex-wrap items-center gap-x-1 rounded-2xl bg-text py-1.5 pl-4 pr-1.5 text-ink">
          <span className="min-w-0 flex-1 py-2.5 font-semibold wrap-anywhere">{toast.text}</span>
          {toast.actions.map((action) => (
            <button
              key={action.label}
              type="button"
              className="min-h-11 rounded-xl px-3 font-bold underline underline-offset-4 focus-visible:outline-ink"
              onClick={() => {
                onHide();
                action.run();
              }}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
