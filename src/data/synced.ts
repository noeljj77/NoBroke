import type { Category } from "../../shared/categories.ts";
import type { AppState, Expense, Settings, Subscription } from "../../shared/schemas.ts";
import { api, ApiError, type Backend, type SyncStatus } from "./api.ts";
import { device, HALF_DONE } from "./device.ts";
import { stopReminders } from "./reminders.ts";

/** A change made on this device that the server has not confirmed yet. */
type Change = { key: string; turn: number } & (
  | { type: "expense"; value: Expense }
  | { type: "subscription"; value: Subscription }
  | { type: "settings"; value: Settings }
  | { type: "ignore"; value: { id: string; ignored: boolean } }
  | { type: "rule"; value: { word: string; category: Category } }
);
type NewChange = Change extends infer C ? (C extends Change ? Omit<C, "key" | "turn"> : never) : never;

const SNAPSHOT = "snapshot";
const WAITING = "waiting:";
/** How long a save may hold up the screen before it counts as waiting. */
const PATIENCE = 2500;

function keyOf(change: NewChange) {
  if (change.type === "settings") return `${WAITING}settings`;
  return `${WAITING}${change.type}:${change.type === "rule" ? change.value.word : change.value.id}`;
}

/** Puts changes on top of saved data. For expenses and subscriptions, the newest version wins. */
export function applyChanges(state: AppState, changes: (NewChange | Change)[]): AppState {
  const expenses = new Map([...state.owing, ...state.expenses].map((e) => [e.id, e]));
  const subscriptions = new Map(state.subscriptions.map((s) => [s.id, s]));
  // Data saved by an older version of the app has no captures.
  let { settings, rules, captures = [] } = state;
  for (const change of changes) {
    if (change.type === "settings") settings = change.value;
    else if (change.type === "subscription") {
      if ((subscriptions.get(change.value.id)?.updatedAt ?? 0) < change.value.updatedAt) subscriptions.set(change.value.id, change.value);
    } else if (change.type === "ignore") {
      const { id, ignored } = change.value;
      if (ignored) captures = captures.filter((capture) => capture.id !== id);
    } else if (change.type === "rule") rules = { ...rules, [change.value.word]: change.value.category };
    else if ((expenses.get(change.value.id)?.updatedAt ?? 0) < change.value.updatedAt) expenses.set(change.value.id, change.value);
  }
  return { ...state, settings, rules, captures, subscriptions: [...subscriptions.values()], expenses: [...expenses.values()] };
}

const send = (change: Change) => {
  if (change.type === "expense") return api.saveExpense(change.value);
  if (change.type === "subscription") return api.saveSubscription(change.value);
  if (change.type === "settings") return api.saveSettings(change.value);
  if (change.type === "ignore") return api.ignoreCapture(change.value.id, change.value.ignored);
  return api.saveRule(change.value.word, change.value.category);
};

const isRefusal = (error: unknown) => error instanceof ApiError && [400, 413, 415].includes(error.status);
const isSignedOut = (error: unknown) => error instanceof ApiError && error.status === 401;
const inTurn = (changes: Change[]) => changes.sort((a, b) => a.turn - b.turn);
const waitingChanges = async () => inTurn(await device.list<Change>(WAITING));

/**
 * The API, with this device's storage in front of it. Every change is written
 * to the device first, then sent. IDs are made here, so sending one twice is harmless.
 */
export function createSynced(): Backend {
  let status: SyncStatus = { waiting: new Set(), offline: false };
  const listeners = new Set<() => void>();
  let turn = Date.now();
  /** The newest change for each key this session, noted before anything slow happens. */
  const recent = new Map<string, Change>();
  let writing: Promise<unknown> = Promise.resolve();
  let sending: Promise<Map<string, unknown>> | null = null;
  let queued: Promise<Map<string, unknown>> | null = null;
  let loading: Promise<AppState> | null = null;

  async function report(offline = status.offline) {
    const waiting = new Set((await waitingChanges()).map((c) => (c.type === "expense" || c.type === "subscription" ? c.value.id : c.key)));
    status = { waiting, offline };
    for (const listener of listeners) listener();
  }

  async function sendAll(): Promise<Map<string, unknown>> {
    const refused = new Map<string, unknown>();
    for (const change of await waitingChanges()) {
      try {
        await send(change);
      } catch (error) {
        if (!isRefusal(error)) throw error;
        // The server will never take this one. Keep it here, and let the others through.
        refused.set(change.key, error);
        continue;
      }
      const saved = await device.get<AppState>(SNAPSHOT);
      if (saved) await device.set(SNAPSHOT, applyChanges(saved, [change]));
      // It may have been changed again while it was being sent.
      await device.removeIf<Change>(change.key, (now) => now.turn === change.turn);
    }
    return refused;
  }

  /** One at a time. Asking during a send starts another after it, even if that one fails. */
  function flush(): Promise<Map<string, unknown>> {
    if (sending) {
      queued ??= sending
        .catch(() => undefined)
        .then(() => {
          queued = null;
          return flush();
        });
      return queued;
    }
    sending = sendAll().finally(() => {
      sending = null;
    });
    return sending;
  }

  async function save(details: NewChange): Promise<void> {
    turn += 1;
    const change = { ...details, key: keyOf(details), turn } as Change;
    recent.set(change.key, change);
    writing = device.set(change.key, change);
    await writing;
    const sent = flush().then(
      async (refused) => {
        await report(false);
        return refused.get(change.key);
      },
      async (error: unknown) => {
        await report(!isSignedOut(error));
        return isSignedOut(error) ? error : undefined;
      },
    );
    const problem = await Promise.race([sent, new Promise<undefined>((resolve) => setTimeout(resolve, PATIENCE))]);
    await report();
    if (problem === undefined) return;
    if (isRefusal(problem)) {
      if (recent.get(change.key) === change) recent.delete(change.key);
      await device.removeIf<Change>(change.key, (now) => now.turn === change.turn);
      await report();
    }
    throw problem;
  }

  async function load(): Promise<AppState> {
    // Everything up to here is sent before asking, so the answer includes it.
    // Anything he changes while waiting is newer than the answer, and goes on top.
    const start = turn;
    const since = () => [...recent.values()].filter((change) => change.turn > start);
    try {
      await writing;
      await flush();
      const fresh = await api.load();
      await device.set(SNAPSHOT, applyChanges(fresh, since()));
      const waiting = await waitingChanges();
      await report(false);
      // Nothing may be awaited after this line, or a change made meanwhile would be lost.
      return applyChanges(fresh, inTurn([...waiting, ...since()]));
    } catch (error) {
      // Signed out from elsewhere: hide what was saved here, but keep what has not been sent.
      if (isSignedOut(error)) {
        await device.remove(SNAPSHOT);
        await device.remove(HALF_DONE);
      }
      await report(!isSignedOut(error));
      throw error;
    }
  }

  return {
    ...api,
    sync: {
      get: () => status,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    cached: async () => {
      const saved = await device.get<AppState>(SNAPSHOT);
      if (!saved) return null;
      await report();
      return applyChanges(saved, await waitingChanges());
    },
    load: () => {
      // One that began without a signal may fail just as the signal returns, so try again after it.
      const mine = (loading ? loading.catch(load) : load()).finally(() => {
        if (loading === mine) loading = null;
      });
      loading = mine;
      return mine;
    },
    expense: async (id) => {
      await flush();
      return api.expense(id);
    },
    history: async (from, to) => {
      await flush();
      return api.history(from, to);
    },
    backup: async () => {
      await flush();
      return api.backup();
    },
    saveExpense: async (value) => {
      await save({ type: "expense", value });
      return value;
    },
    saveSubscription: async (value) => {
      await save({ type: "subscription", value });
      return value;
    },
    saveSettings: (value) => save({ type: "settings", value }),
    saveRule: (word, category) => save({ type: "rule", value: { word, category } }),
    ignoreCapture: (id, ignored) => save({ type: "ignore", value: { id, ignored } }),
    signOut: async () => {
      // His spending should not keep appearing on a device he signed out of.
      await stopReminders(api).catch(() => undefined);
      await api.signOut();
      recent.clear();
      await device.clear();
      await report(false);
    },
  };
}
