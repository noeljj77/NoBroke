import type { Backup } from "../../shared/backup.ts";
import type { Category } from "../../shared/categories.ts";
import type { Day } from "../../shared/dates.ts";
import type { History } from "../../shared/import.ts";
import type { AppState, Batch, Expense, PushDevice, Settings, Subscription } from "../../shared/schemas.ts";

export interface CaptureStatus {
  createdAt: number;
  lastAt: number | null;
  lastResult: "saved" | "repeat" | "ignored" | "unreadable" | "test" | "full" | null;
}

export interface SyncStatus {
  /** IDs of expenses and subscriptions, and other changes, that have not reached the server. */
  waiting: ReadonlySet<string>;
  offline: boolean;
}

/** For storage that never has anything to sync. */
export const NOTHING_TO_SYNC = (() => {
  const status: SyncStatus = { waiting: new Set(), offline: false };
  return { get: () => status, subscribe: () => () => undefined };
})();

/** What the screens need from storage. The real API and the demo both provide it. */
export interface Backend {
  /** Set in the demo, where every day is the same day. */
  fixedToday: Day | null;
  sync: { get: () => SyncStatus; subscribe: (listener: () => void) => () => void };
  /** What this device remembers, for opening straight away. */
  cached(): Promise<AppState | null>;
  load(): Promise<AppState>;
  range(from: Day, to: Day): Promise<Expense[]>;
  /** The newest saved version, even if it was deleted. */
  expense(id: string): Promise<Expense | null>;
  /** What is already here around these dates, for comparing with a bank statement. */
  history(from: Day, to: Day): Promise<History>;
  backup(): Promise<Backup>;
  saveExpense(expense: Expense): Promise<Expense>;
  saveSubscription(subscription: Subscription): Promise<Subscription>;
  saveBatch(batch: Batch): Promise<void>;
  saveSettings(settings: Settings): Promise<void>;
  saveRule(word: string, category: Category): Promise<void>;
  ignoreCapture(id: string, ignored: boolean): Promise<void>;
  captureKey: {
    status(): Promise<CaptureStatus | null>;
    create(): Promise<string>;
    remove(): Promise<void>;
  };
  push: {
    key(): Promise<string>;
    save(device: PushDevice): Promise<void>;
    remove(endpoint: string): Promise<void>;
    /** False when the notification could not be sent. */
    test(endpoint: string): Promise<boolean>;
  };
  signOut(): Promise<void>;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      signal: AbortSignal.timeout(15_000),
      ...(body !== undefined && {
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    });
  } catch {
    throw new ApiError("You seem to be offline. Check your connection, then try again.", 0);
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = (data as { error?: string } | null)?.error;
    throw new ApiError(message ?? "The server did not answer properly. Try again.", response.status);
  }
  return data as T;
}

export const signIn = (passcode: string) => request<unknown>("POST", "/session", { passcode });

export const api: Backend = {
  fixedToday: null,
  sync: NOTHING_TO_SYNC,
  cached: async () => null,
  load: () => request("GET", "/state"),
  range: (from, to) => request("GET", `/expenses?from=${from}&to=${to}`),
  expense: (id) => request("GET", `/expenses/${encodeURIComponent(id)}`),
  history: (from, to) => request("GET", `/history?from=${from}&to=${to}`),
  backup: () => request("GET", "/backup"),
  saveExpense: (expense) => request("PUT", "/expenses", expense),
  saveSubscription: (subscription) => request("PUT", "/subscriptions", subscription),
  saveBatch: async (batch) => void (await request("POST", "/batch", batch)),
  saveSettings: async (settings) => void (await request("PUT", "/settings", settings)),
  saveRule: async (word, category) => void (await request("PUT", "/rules", { word, category })),
  ignoreCapture: async (id, ignored) => void (await request("PUT", "/captures", { id, ignored })),
  captureKey: {
    status: () => request("GET", "/capture-key"),
    create: async () => (await request<{ key: string }>("POST", "/capture-key")).key,
    remove: async () => void (await request("DELETE", "/capture-key")),
  },
  push: {
    key: async () => (await request<{ publicKey: string }>("GET", "/push")).publicKey,
    save: async (device) => void (await request("PUT", "/push", device)),
    remove: async (endpoint) => void (await request("DELETE", "/push", { endpoint })),
    test: async (endpoint) => (await request<{ sent: boolean }>("POST", "/push/test", { endpoint })).sent,
  },
  signOut: async () => void (await request("DELETE", "/session")),
};
