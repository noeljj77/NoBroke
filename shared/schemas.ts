import { z } from "zod";
import { CATEGORIES } from "./categories.ts";
import { daysInMonth, isDay, parts } from "./dates.ts";
import { CURRENCIES, MAX_AMOUNT } from "./money.ts";
import { chargeId, CYCLES } from "./renewals.ts";
import { PACES } from "./stats.ts";

// Otherwise it tries building code from text, which the page's security rules block and report.
z.config({ jitless: true });

export const TIME_ZONES = ["Asia/Dubai", "Asia/Kolkata"] as const;

const day = z.string().refine(isDay, "Use a real date, written as YYYY-MM-DD.");
const amount = z.int().positive().max(MAX_AMOUNT);
const currency = z.enum(CURRENCIES);
const category = z.enum(CATEGORIES);
/** Rupees per dirham. The limits only catch a rate typed upside down or with a slip. */
const rate = z.number().min(1).max(1000);
const id = z.string().regex(/^[A-Za-z0-9-]{8,64}$/);
/** When it was changed on the device, in milliseconds. The newest change wins. */
const updatedAt = z.int().positive();

export const expenseSchema = z
  .strictObject({
    id: z.string().regex(/^[A-Za-z0-9-]{8,64}(:\d{4}-\d{2}-\d{2})?$/),
    kind: z.enum(["spend", "refund", "payback"]),
    amount,
    currency,
    rate,
    category,
    note: z.string().trim().max(200),
    spentOn: day,
    pace: z.enum(PACES),
    /** The expense this money came back from, if known. */
    refundOf: z.string().max(80).nullable(),
    /** How much of it someone will pay back. */
    owed: z.int().min(0).max(MAX_AMOUNT),
    owedBy: z.string().trim().max(60),
    subscriptionId: id.nullable(),
    updatedAt,
    deleted: z.boolean(),
  })
  .refine((e) => e.owed <= e.amount, "The amount owed cannot be more than the expense.")
  .refine((e) => e.kind === "spend" || e.owed === 0, "Only an expense can be owed back.")
  .refine((e) => e.kind !== "spend" || e.refundOf === null, "An expense cannot be a refund.")
  .refine(
    (e) =>
      e.subscriptionId === null
        ? !e.id.includes(":")
        : e.id.includes(":") && e.id === chargeId(e.subscriptionId, e.id.slice(-10)),
    "The ID does not match its subscription.",
  );
export type Expense = z.infer<typeof expenseSchema>;

export const subscriptionSchema = z
  .strictObject({
    id,
    kind: z.enum(["subscription", "bill"]),
    name: z.string().trim().min(1).max(60),
    amount,
    currency,
    category,
    cycle: z.enum(CYCLES),
    nextRenewal: day,
    anchorDay: z.int().min(1).max(31),
    trial: z.boolean(),
    cancelBy: day.nullable(),
    cancelUrl: z.url({ protocol: /^https?$/ }).max(500).nullable(),
    cancelledOn: day.nullable(),
    updatedAt,
    deleted: z.boolean(),
  })
  .refine((s) => {
    const next = parts(s.nextRenewal);
    return s.cycle === "weekly" || next.day === Math.min(s.anchorDay, daysInMonth(next.year, next.month));
  }, "The charge day does not match the next charge date.");
export type Subscription = z.infer<typeof subscriptionSchema>;

export const settingsSchema = z.strictObject({
  name: z.string().trim().max(40),
  twoCurrencies: z.boolean(),
  home: currency,
  spending: currency,
  budget: z.strictObject({ amount, currency }).nullable(),
  ownRate: rate.nullable(),
  timeZone: z.enum(TIME_ZONES),
  /** When he last saved a backup file. */
  lastBackup: day.nullable(),
});
export type Settings = z.infer<typeof settingsSchema>;

export const ruleSchema = z.strictObject({
  word: z.string().trim().toLowerCase().min(1).max(40),
  category,
});

/** Many changes at once. Small enough to stay well inside the free plan's limits. */
export const BATCH_SIZE = 50;
export const batchSchema = z.strictObject({
  expenses: z.array(expenseSchema).max(BATCH_SIZE),
  subscriptions: z.array(subscriptionSchema).max(BATCH_SIZE),
  rules: z.array(ruleSchema).max(BATCH_SIZE),
});
export type Batch = z.infer<typeof batchSchema>;

export const rangeSchema = z
  .object({ from: day, to: day })
  .refine((range) => range.from <= range.to, "The first date must come before the last.");

export const signInSchema = z.strictObject({ passcode: z.string().min(1).max(200) });

/** What an iPhone shortcut sends: a bank text, or the shop and amount from Wallet. */
export const captureInputSchema = z.object({
  text: z.string().max(2000).default(""),
  shop: z.string().max(300).default(""),
  amount: z.union([z.string().max(300), z.number().transform(String)]).default(""),
});

export const ignoreSchema = z.strictObject({ id: z.string().regex(/^cap-[a-f0-9-]{32,36}$/), ignored: z.boolean() });

/** Only the real push services, so the server can never be pointed at another address. */
const PUSH_HOSTS = /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
const endpoint = z
  .url({ protocol: /^https$/ })
  .max(1000)
  .refine((link) => {
    const { hostname, port, username } = new URL(link);
    return PUSH_HOSTS.test(hostname) && port === "" && username === "";
  }, "That is not a push service.");
export const pushDeviceSchema = z.strictObject({
  endpoint,
  p256dh: z.string().regex(/^B[\w-]{86}$/),
  auth: z.string().regex(/^[\w-]{22}$/),
});
export type PushDevice = z.infer<typeof pushDeviceSchema>;
export const pushEndpointSchema = z.strictObject({ endpoint });

/** A payment waiting for him to say what it was. Its ID becomes the expense's ID, so it can only be added once. */
export interface Capture {
  id: string;
  source: "upi" | "wallet";
  amount: number;
  currency: z.infer<typeof currency>;
  shop: string;
  toPerson: boolean;
  paidOn: string;
  /** What he chose the last time he paid here. */
  last: { note: string; category: z.infer<typeof category> } | "ignored" | null;
}

export const rateSourceSchema = z.object({
  result: z.literal("success"),
  rates: z.object({ INR: rate }),
});

/** Everything the app needs when it opens. */
export interface AppState {
  /** Null until setup is finished. */
  settings: Settings | null;
  today: string;
  /** Null only if the rate source has never answered. */
  rate: { rate: number; day: string } | null;
  rules: Record<string, Expense["category"]>;
  subscriptions: Subscription[];
  /** This month and last month. Older ones come from /api/expenses. */
  expenses: Expense[];
  /** Expenses a friend should pay back, from any month, with what has come back so far. */
  owing: Expense[];
  captures: Capture[];
}
