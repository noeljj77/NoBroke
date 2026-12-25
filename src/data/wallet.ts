import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Category } from "../../shared/categories.ts";
import { addMonths, type Day, monthEnd, monthOf, monthStart, todayIn } from "../../shared/dates.ts";
import { moneyBack } from "../../shared/links.ts";
import { formatMoney } from "../../shared/money.ts";
import { type AppState, BATCH_SIZE, type Batch, type Capture, type Expense, type Settings, type Subscription } from "../../shared/schemas.ts";
import { ApiError, type Backend } from "./api.ts";

export interface Toast {
  id: number;
  text: string;
  actions: { label: string; run: () => void }[];
}

/** A payment under review brings its own ID, so it can only be added once. */
type NewExpense = Omit<Expense, "id" | "rate" | "updatedAt" | "deleted"> & { id?: string };

/** Always newer than the version it replaces, even if this device's clock is behind. */
export const stamp = (previous = 0) => Math.max(Date.now(), previous + 1);

/** How long to wait for the newest version before saving on top of what this device has. */
const PATIENCE = 2500;

const twoMonths = (today: Day) => [monthOf(today), monthOf(addMonths(monthStart(today), -1))];
const byId = (list: Expense[]) => new Map(list.map((e) => [e.id, e]));

/** Adds loaded expenses without undoing changes that have not synced yet. */
function keepNewest(now: Map<string, Expense>, loaded: Expense[]) {
  const next = new Map(now);
  for (const expense of loaded) {
    if ((now.get(expense.id)?.updatedAt ?? 0) <= expense.updatedAt) next.set(expense.id, expense);
  }
  return next;
}

export function useWalletState(backend: Backend, first: AppState, onSignedOut: () => void) {
  const sync = useSyncExternalStore(backend.sync.subscribe, backend.sync.get);
  const [state, setState] = useState(first);
  const [expenses, setExpenses] = useState(() => byId([...first.owing, ...first.expenses]));
  const [months, setMonths] = useState<ReadonlySet<string> | "all">(() => new Set(twoMonths(first.today)));
  const [today, setToday] = useState(first.today);
  const [ignored, setIgnored] = useState<ReadonlySet<string>>(new Set());
  const [toast, setToast] = useState<Toast | null>(null);
  const toastId = useRef(0);

  const say = useCallback((text: string, actions: Toast["actions"] = []) => {
    toastId.current += 1;
    setToast({ id: toastId.current, text, actions });
  }, []);
  const hideToast = useCallback(() => setToast(null), []);

  const failed = useCallback(
    (error: unknown) => {
      if (error instanceof ApiError && error.status === 401) onSignedOut();
      else say(error instanceof Error ? error.message : "That did not work. Try again.");
    },
    [onSignedOut, say],
  );

  const refresh = useCallback(async () => {
    const fresh = await backend.load();
    setState(fresh);
    setToday(fresh.today);
    setExpenses(byId([...fresh.owing, ...fresh.expenses]));
    setMonths(new Set(twoMonths(fresh.today)));
  }, [backend]);

  const timeZone = state.settings?.timeZone ?? "Asia/Dubai";
  useEffect(() => {
    if (backend.fixedToday) return;
    // An installed app can stay open for days, so look again whenever he comes back.
    const onReturn = () => {
      if (document.visibilityState !== "visible") return;
      setToday(todayIn(timeZone));
      // This also sends anything waiting. iOS cannot do that while the app is closed.
      refresh().catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 401) onSignedOut();
      });
    };
    // What is on screen may be from this device's memory, so check it straight away.
    onReturn();
    let seen = todayIn(timeZone);
    const timer = setInterval(() => {
      const now = todayIn(timeZone);
      // A new day can bring new charges.
      if (now !== seen || backend.sync.get().waiting.size > 0) onReturn();
      seen = now;
      setToday(now);
    }, 30_000);
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("online", onReturn);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("online", onReturn);
    };
  }, [backend, timeZone, refresh, onSignedOut]);

  const needMonth = useCallback(
    async (month: string) => {
      const day = `${month}-01`;
      const list = await backend.range(day, monthEnd(day));
      setExpenses((now) => keepNewest(now, list));
      setMonths((now) => (now === "all" ? now : new Set([...now, month])));
    },
    [backend],
  );

  const needEverything = useCallback(async () => {
    const list = await backend.range("2000-01-01", "9999-12-31");
    setExpenses((now) => keepNewest(now, list));
    setMonths("all");
  }, [backend]);

  // A slow reply about an older version must not replace a newer change.
  const put = useCallback((expense: Expense) => setExpenses((now) => keepNewest(now, [expense])), []);

  /** Shows the change at once, and puts things back if it could not be saved. */
  const save = useCallback(
    async (expense: Expense, previous?: Expense): Promise<boolean> => {
      // An older message's Undo must never be tapped by mistake for this change.
      setToast(null);
      put(expense);
      try {
        put(await backend.saveExpense(expense));
        return true;
      } catch (error) {
        setExpenses((now) => {
          if (now.get(expense.id)?.updatedAt !== expense.updatedAt) return now;
          const next = new Map(now);
          if (previous) next.set(previous.id, previous);
          else next.delete(expense.id);
          return next;
        });
        failed(error);
        return false;
      }
    },
    [backend, failed, put],
  );

  const rate = state.settings?.ownRate ?? state.rate?.rate ?? null;

  const add = useCallback(
    async (details: NewExpense): Promise<Expense | null> => {
      if (rate === null) {
        say("There is no exchange rate yet. Set your own in Settings, then try again.");
        return null;
      }
      const expense: Expense = {
        ...details,
        id: details.id ?? crypto.randomUUID(),
        rate,
        // It may have been added and undone before, and this must be newer than that.
        updatedAt: stamp(details.id ? expenses.get(details.id)?.updatedAt : 0),
        deleted: false,
      };
      return (await save(expense)) ? expense : null;
    },
    [expenses, rate, save, say],
  );

  const change = useCallback(
    (previous: Expense, details: Partial<Expense>) =>
      save({ ...previous, ...details, updatedAt: stamp(previous.updatedAt) }, previous),
    [save],
  );

  /**
   * Saves what he changed in a form, on top of the newest version. The form may have been open
   * for a while, and another device may have changed the rest since.
   */
  const edit = useCallback(
    async (opened: Expense, typed: Partial<Expense>): Promise<"saved" | "failed" | "deleted"> => {
      const changed = Object.fromEntries(Object.entries(typed).filter(([key, value]) => value !== opened[key as keyof Expense])) as Partial<Expense>;
      const here = expenses.get(opened.id) ?? opened;
      const late = new Promise<null>((resolve) => setTimeout(resolve, PATIENCE, null));
      const there = await Promise.race([backend.expense(opened.id), late]).catch(() => null);
      const newest = there && there.updatedAt > here.updatedAt ? there : here;
      if (newest.deleted) {
        put(newest);
        return "deleted";
      }
      return (await change(newest, changed)) ? "saved" : "failed";
    },
    [backend, change, expenses, put],
  );

  const setIgnoredOnServer = useCallback(
    async (id: string, on: boolean) => {
      setIgnored((now) => {
        const next = new Set(now);
        if (on) next.add(id);
        else next.delete(id);
        return next;
      });
      await backend.ignoreCapture(id, on).catch(failed);
    },
    [backend, failed],
  );

  /** Takes a payment off the review list without logging it. */
  const ignore = useCallback(
    async (capture: Capture) => {
      setToast(null);
      await setIgnoredOnServer(capture.id, true);
      say("Skipped, not counted as spending", [
        { label: "Undo", run: () => void setIgnoredOnServer(capture.id, false).then(refresh).catch(failed) },
      ]);
    },
    [failed, refresh, say, setIgnoredOnServer],
  );

  const remove = useCallback(
    async (expense: Expense, text = "Deleted") => {
      const gone = { ...expense, deleted: true, updatedAt: stamp(expense.updatedAt) };
      if (await save(gone, expense)) {
        // Money that came back for it means nothing without it, and would make the totals too low.
        // It may have come back in a month that is not loaded.
        const isOld = months !== "all" && !twoMonths(today).includes(monthOf(expense.spentOn));
        const later = isOld ? await backend.range(expense.spentOn, "9999-12-31").catch(() => []) : [];
        const back = moneyBack(expense.id, [...keepNewest(expenses, later).values()]).filter((e) => !e.deleted);
        const goneBack: Expense[] = [];
        for (const e of back) {
          const next = { ...e, deleted: true, updatedAt: stamp(e.updatedAt) };
          if (await save(next, e)) goneBack.push(next);
        }
        // Undoing a review puts the payment back on the list. Deleting it later should not.
        const skip = expense.id.startsWith("cap-") && text === "Deleted";
        if (skip) void setIgnoredOnServer(expense.id, true);
        const [one, ...others] = goneBack;
        const also = !one ? "" : `, with the ${others.length > 0 ? "money" : formatMoney(one)} that came back`;
        say(text + also, [
          {
            label: "Undo",
            run: () => {
              if (skip) void setIgnoredOnServer(expense.id, false);
              void save({ ...expense, updatedAt: stamp(gone.updatedAt) }, gone);
              for (const e of goneBack) void save({ ...e, deleted: false, updatedAt: stamp(e.updatedAt) }, e);
            },
          },
        ]);
      }
    },
    [backend, expenses, months, save, say, setIgnoredOnServer, today],
  );

  const saveSubscription = useCallback(
    async (subscription: Subscription, previous?: Subscription): Promise<boolean> => {
      setToast(null);
      const show = (item: Subscription | undefined) =>
        setState((now) => {
          const others = now.subscriptions.filter((s) => s.id !== subscription.id);
          return { ...now, subscriptions: item ? [...others, item] : others };
        });
      show(subscription);
      try {
        await backend.saveSubscription(subscription);
      } catch (error) {
        show(previous);
        failed(error);
        return false;
      }
      // The server may have logged or taken back a charge. Offline, that shows after the next sync.
      if (!backend.sync.get().waiting.has(subscription.id)) await refresh().catch(() => undefined);
      return true;
    },
    [backend, failed, refresh],
  );

  /** Saves a change to a subscription, with a way back. */
  const changeSubscription = useCallback(
    async (before: Subscription, change: Partial<Subscription>, text: string) => {
      const after = { ...before, ...change, updatedAt: stamp(before.updatedAt) };
      if (!(await saveSubscription(after, before))) return;
      say(text, [{ label: "Undo", run: () => void saveSubscription({ ...before, updatedAt: stamp(after.updatedAt) }, after) }]);
    },
    [saveSubscription, say],
  );
  const cancelSubscription = (s: Subscription) => changeSubscription(s, { cancelledOn: today }, `NoBroke won't log ${s.name} any more`);
  const deleteSubscription = (s: Subscription) => changeSubscription(s, { deleted: true }, `Deleted ${s.name}`);

  const saveSettings = useCallback(
    async (settings: Settings): Promise<boolean> => {
      const before = state.settings;
      setState((now) => ({ ...now, settings }));
      if (!backend.fixedToday) setToday(todayIn(settings.timeZone));
      try {
        await backend.saveSettings(settings);
        return true;
      } catch (error) {
        setState((now) => ({ ...now, settings: before }));
        failed(error);
        return false;
      }
    },
    [backend, failed, state.settings],
  );

  const remember = useCallback(
    async (word: string, category: Category) => {
      setState((now) => ({ ...now, rules: { ...now.rules, [word]: category } }));
      await backend.saveRule(word, category).catch(failed);
    },
    [backend, failed],
  );

  /** Sends many changes in small groups, then loads everything again. */
  const saveMany = useCallback(
    async ({ expenses: list, subscriptions, rules }: Batch) => {
      const longest = Math.max(list.length, subscriptions.length, rules.length);
      for (let i = 0; i < longest; i += BATCH_SIZE) {
        const group = <T,>(items: T[]) => items.slice(i, i + BATCH_SIZE);
        await backend.saveBatch({
          expenses: group(list),
          subscriptions: group(subscriptions),
          rules: group(rules),
        });
      }
      await refresh();
    },
    [backend, refresh],
  );

  /** For the end of a "Saved" message, when it is only on this device so far. */
  const syncNote = (id: string) => (backend.sync.get().waiting.has(id) ? ", waiting to sync" : "");

  const signOut = useCallback(async () => {
    try {
      await backend.signOut();
      onSignedOut();
    } catch (error) {
      failed(error);
    }
  }, [backend, failed, onSignedOut]);

  const live = useMemo(
    () =>
      [...expenses.values()]
        .filter((e) => !e.deleted)
        .sort((a, b) => b.spentOn.localeCompare(a.spentOn) || b.updatedAt - a.updatedAt),
    [expenses],
  );

  const subscriptions = useMemo(
    () =>
      state.subscriptions
        .filter((s) => !s.deleted)
        .sort((a, b) => a.nextRenewal.localeCompare(b.nextRenewal) || a.name.localeCompare(b.name)),
    [state.subscriptions],
  );

  return {
    backend,
    sync,
    refresh,
    isDemo: backend.fixedToday !== null,
    settings: state.settings,
    marketRate: state.rate,
    rate,
    rules: state.rules,
    subscriptions,
    saveSubscription,
    cancelSubscription,
    deleteSubscription,
    expenses: live,
    captures: state.captures.filter((c) => !ignored.has(c.id) && (expenses.get(c.id)?.deleted ?? true)),
    ignore,
    today,
    hasMonth: (month: string) => months === "all" || months.has(month),
    hasEverything: months === "all",
    needMonth,
    needEverything,
    add,
    change,
    edit,
    remove,
    saveSettings,
    remember,
    saveMany,
    signOut,
    syncNote,
    toast,
    say,
    hideToast,
    failed,
  };
}

export type Wallet = ReturnType<typeof useWalletState>;

export const WalletContext = createContext<Wallet | null>(null);

/** For screens shown after setup, when the settings are always there. */
export function useWallet(): Wallet & { settings: Settings; rate: number } {
  const wallet = useContext(WalletContext);
  if (!wallet?.settings) throw new Error("This screen needs a wallet that has been set up.");
  // The rate is only missing before the source has ever answered. Totals still need a number to show.
  return { ...wallet, settings: wallet.settings, rate: wallet.rate ?? 25 };
}
