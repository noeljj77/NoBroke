import { type Category, guessCategory } from "../../shared/categories.ts";
import { addDays, addMonths, type Day, monthEnd, monthStart, parts } from "../../shared/dates.ts";
import type { Currency } from "../../shared/money.ts";
import { chargeId, chargesUntil } from "../../shared/renewals.ts";
import type { AppState, Capture, Expense, Settings, Subscription } from "../../shared/schemas.ts";
import { type Backend, NOTHING_TO_SYNC } from "./api.ts";

/** True in the public demo, which has no server and opens straight into the sample. */
export const ONLY_DEMO = import.meta.env.MODE === "demo";

const TODAY: Day = "2026-12-18";
const RATE = 25.27;

/** The same numbers every time, so the sample always looks identical. */
function sequence(seed: number) {
  let value = seed;
  return () => {
    value = (value * 48271) % 2147483647;
    return value / 2147483647;
  };
}

function sampleExpenses(): Expense[] {
  const next = sequence(77);
  const list: Expense[] = [];
  const add = (spentOn: Day, note: string, amount: number, currency: Currency, extra: Partial<Expense> = {}) =>
    list.push({
      id: `sample-${String(list.length).padStart(4, "0")}`,
      kind: "spend",
      amount: Math.round(amount * 100),
      currency,
      rate: RATE,
      category: guessCategory(note),
      note,
      spentOn,
      pace: "normal",
      refundOf: null,
      owed: 0,
      owedBy: "",
      subscriptionId: null,
      updatedAt: list.length + 1,
      deleted: false,
      ...extra,
    });

  const uae: [string, number][] = [
    ["shawarma", 9],
    ["metro", 5],
    ["Lulu groceries", 64],
    ["careem", 23],
    ["lunch", 26],
    ["coffee", 17.5],
  ];
  const india: [string, number][] = [
    ["biryani", 220],
    ["auto", 80],
    ["zepto", 340],
    ["dosa", 90],
    ["bus", 35],
    ["juice", 60],
  ];
  // In India from the 1st to the 10th of December, and in the UAE otherwise.
  for (let day = addMonths(monthStart(TODAY), -1); day <= TODAY; day = addDays(day, 1)) {
    const inIndia = day >= "2026-12-01" && day <= "2026-12-10";
    const quiet = next() < 0.15;
    if (quiet) continue;
    if (next() < 0.7) add(day, inIndia ? "chai" : "karak", inIndia ? 15 : 2, inIndia ? "INR" : "AED");
    const choices = inIndia ? india : uae;
    const count = 1 + Math.floor(next() * 2);
    for (let i = 0; i < count; i++) {
      const [note, price] = choices[Math.floor(next() * choices.length)] ?? ["lunch", 20];
      const varied = note === "metro" || note === "bus" ? price : Math.round(price * (0.8 + next() * 0.6));
      add(day, note, varied, inIndia ? "INR" : "AED");
    }
  }
  add("2026-12-17", "Lulu groceries", 58, "AED");
  add("2026-12-17", "metro", 5, "AED");
  add(TODAY, "karak", 2, "AED");
  add(TODAY, "lunch", 24, "AED");
  add("2026-11-14", "Running shoes", 249, "AED");
  add("2026-12-10", "Flight to Dubai", 11800, "INR", { pace: "excluded" });
  add("2026-12-12", "Movie night", 135, "AED", { category: "Fun", owed: 9000, owedBy: "Asha" });
  const movie = list.at(-1)?.id ?? null;
  add("2026-12-15", "Asha paid me back", 45, "AED", { kind: "payback", category: "Fun", refundOf: movie });
  add("2026-12-16", "Shirt returned", 60, "AED", { kind: "refund", category: "Shopping" });
  for (const [id, name, amount, day, category] of [
    ["sample-netflix", "Netflix", 39, 5, "Subscriptions"],
    ["sample-phone", "Phone plan", 125, 8, "Bills"],
  ] as const) {
    for (const month of ["2026-11", "2026-12"]) {
      const spentOn = `${month}-${String(day).padStart(2, "0")}`;
      add(spentOn, name, amount, "AED", { id: `${id}:${spentOn}`, category, subscriptionId: id });
    }
  }
  return list;
}

function sampleSubscriptions(): Subscription[] {
  const make = (
    id: string,
    name: string,
    amount: number,
    currency: Currency,
    nextRenewal: Day,
    extra: Partial<Subscription> = {},
  ): Subscription => ({
    id,
    kind: "subscription",
    name,
    amount: amount * 100,
    currency,
    category: "Subscriptions",
    cycle: "monthly",
    nextRenewal,
    anchorDay: parts(nextRenewal).day,
    trial: false,
    cancelBy: null,
    cancelUrl: null,
    cancelledOn: null,
    updatedAt: 1,
    deleted: false,
    ...extra,
  });
  return [
    make("sample-music", "Music trial", 22, "AED", "2026-12-21", { trial: true, cancelBy: "2026-12-20" }),
    make("sample-cricket", "Cricket pass", 299, "INR", "2026-12-28"),
    make("sample-netflix", "Netflix", 39, "AED", "2027-01-05"),
    make("sample-phone", "Phone plan", 125, "AED", "2027-01-08", { kind: "bill", category: "Bills" }),
  ];
}

function sampleCaptures(): Capture[] {
  return [
    { id: "cap-sample-1", source: "wallet", amount: 3150, currency: "AED", shop: "Corner Grill", toPerson: false, paidOn: TODAY, last: { note: "Corner Grill", category: "Food" } },
    { id: "cap-sample-2", source: "upi", amount: 45000, currency: "INR", shop: "Ravi K", toPerson: true, paidOn: "2026-12-10", last: null },
  ];
}

/** Made-up data held in memory. Nothing here ever reaches the API. */
export function createDemo(): Backend {
  const expenses = new Map(sampleExpenses().map((e) => [e.id, e]));
  const subscriptions = new Map(sampleSubscriptions().map((s) => [s.id, s]));
  const captures = new Map(sampleCaptures().map((c) => [c.id, c]));
  const ignored = new Set<string>();
  const rules: Record<string, Category> = {};
  let settings: Settings = {
    name: "Sam",
    twoCurrencies: true,
    home: "AED",
    spending: "AED",
    budget: { amount: 260000, currency: "AED" },
    ownRate: null,
    timeZone: "Asia/Dubai",
    lastBackup: TODAY,
  };
  const between = (from: Day, to: Day) =>
    [...expenses.values()]
      .filter((e) => !e.deleted && e.spentOn >= from && e.spentOn <= to)
      .sort((a, b) => b.spentOn.localeCompare(a.spentOn) || b.updatedAt - a.updatedAt);
  const saveExpense = async (expense: Expense) => {
    expenses.set(expense.id, expense);
    return expense;
  };

  return {
    fixedToday: TODAY,
    sync: NOTHING_TO_SYNC,
    cached: async () => null,
    load: async () => {
      const all = between("2000-01-01", "9999-12-31");
      const owed = new Set(all.filter((e) => e.owed > 0).map((e) => e.id));
      return {
        settings,
        today: TODAY,
        rate: { rate: RATE, day: TODAY },
        rules: { ...rules },
        subscriptions: [...subscriptions.values()].filter((s) => !s.deleted),
        expenses: between(addMonths(monthStart(TODAY), -1), monthEnd(TODAY)),
        owing: all.filter((e) => owed.has(e.id) || (e.refundOf !== null && owed.has(e.refundOf))),
        captures: [...captures.values()].filter((c) => !ignored.has(c.id) && (expenses.get(c.id)?.deleted ?? true)),
      } satisfies AppState;
    },
    range: async (from, to) => between(from, to),
    expense: async (id) => expenses.get(id) ?? null,
    history: async (from, to) => ({
      expenses: [...expenses.values()].filter((e) => e.spentOn >= from && e.spentOn <= to),
      ignored: [...ignored],
      rates: [{ day: TODAY, rate: RATE }],
    }),
    backup: async () => ({
      app: "nobroke",
      version: 1,
      settings,
      rules: { ...rules },
      subscriptions: [...subscriptions.values()],
      expenses: between("2000-01-01", "9999-12-31"),
    }),
    saveExpense,
    saveSubscription: async (subscription) => {
      let saved = subscription;
      if (!subscription.cancelledOn && !subscription.deleted) {
        const { days, next } = chargesUntil(subscription, TODAY);
        const { id, amount, currency, category, name } = subscription;
        for (const spentOn of days) {
          await saveExpense({
            id: chargeId(id, spentOn), kind: "spend", amount, currency, rate: RATE, category, note: name, spentOn, pace: "normal",
            refundOf: null, owed: 0, owedBy: "", subscriptionId: id, updatedAt: Date.now(), deleted: false,
          });
        }
        if (days.length > 0) saved = { ...subscription, nextRenewal: next, trial: false };
      }
      subscriptions.set(saved.id, saved);
      return saved;
    },
    saveBatch: async (batch) => {
      for (const expense of batch.expenses) await saveExpense(expense);
      for (const subscription of batch.subscriptions) subscriptions.set(subscription.id, subscription);
      for (const { word, category } of batch.rules) rules[word] = category;
    },
    saveSettings: async (changed) => {
      settings = changed;
    },
    saveRule: async (word, category) => {
      rules[word] = category;
    },
    ignoreCapture: async (id, ignore) => {
      if (ignore) ignored.add(id);
      else ignored.delete(id);
    },
    // Settings hides this in the demo, since there is nowhere to send anything.
    captureKey: { status: async () => null, create: async () => "", remove: async () => undefined },
    push: { key: async () => "", save: async () => undefined, remove: async () => undefined, test: async () => false },
    signOut: async () => undefined,
  };
}
