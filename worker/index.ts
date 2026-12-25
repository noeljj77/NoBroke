import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";
import type { z } from "zod";
import type { Backup } from "../shared/backup.ts";
import { readBankText, readWallet } from "../shared/capture.ts";
import { addMonths, monthEnd, monthStart, todayIn } from "../shared/dates.ts";
import type { History } from "../shared/import.ts";
import { formatMoney } from "../shared/money.ts";
import {
  type AppState,
  batchSchema,
  captureInputSchema,
  expenseSchema,
  ignoreSchema,
  pushDeviceSchema,
  pushEndpointSchema,
  rangeSchema,
  ruleSchema,
  settingsSchema,
  signInSchema,
  subscriptionSchema,
} from "../shared/schemas.ts";
import {
  type CaptureResult,
  createKey,
  getKeyStatus,
  ignoreCapture,
  isKey,
  listCaptures,
  listIgnored,
  noteResult,
  removeKey,
  saveCapture,
} from "./captures.ts";
import { getPushKey, push, removeDevice, saveDevice } from "./push.ts";
import { latestRate, listRates, refreshRate } from "./rates.ts";
import { sendReminders } from "./reminders.ts";
import { logDueCharges, removeChargesAfter } from "./renewals.ts";
import {
  addressKey,
  clearTries,
  createSession,
  isSamePasscode,
  isValidSession,
  MIN_PASSCODE,
  SESSION_DAYS,
  startTry,
} from "./session.ts";
import {
  getExpense,
  getRules,
  getSettings,
  getSubscription,
  listAllExpenses,
  listExpenses,
  listOwing,
  listSubscriptions,
  saveExpense,
  saveRule,
  saveSettings,
  saveSubscription,
} from "./store.ts";

type App = { Bindings: Env };
const COOKIE = "nobroke_session";
/** 9am in each place, in UTC. These must match the timers in wrangler.jsonc. */
const NINE_AM = { "Asia/Kolkata": "30 3 * * *", "Asia/Dubai": "0 5 * * *" } as const;

const fail = (status: 400 | 401 | 415 | 429 | 503, message: string) => new HTTPException(status, { message });

function check<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const field = issue?.path.join(".");
  throw fail(400, `${field ? `${field}: ` : ""}${issue?.message ?? "That was not valid."}`);
}

async function body<S extends z.ZodType>(c: Context<App>, schema: S): Promise<z.output<S>> {
  if (!/^application\/json\b/i.test(c.req.header("content-type") ?? "")) throw fail(415, "Send JSON.");
  const value: unknown = await c.req.json().catch(() => {
    throw fail(400, "That was not valid JSON.");
  });
  return check(schema, value);
}

/** Safari refuses Secure cookies on plain-http localhost, so only local development goes without. */
function cookieOptions(c: Context<App>) {
  const local = ["localhost", "127.0.0.1"].includes(new URL(c.req.url).hostname);
  return { httpOnly: true, secure: !local, sameSite: "Strict", path: "/" } as const;
}

const app = new Hono<App>().basePath("/api");

app.use(
  secureHeaders({
    contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
    referrerPolicy: "no-referrer",
  }),
);
app.use(async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
});
app.use(bodyLimit({ maxSize: 256 * 1024 }));
app.use(async (c, next) => {
  if ((c.env.APP_PASSCODE ?? "").length < MIN_PASSCODE) {
    throw fail(503, `Set APP_PASSCODE to at least ${MIN_PASSCODE} characters, then try again.`);
  }
  await next();
});

app.post("/session", async (c) => {
  const now = Date.now();
  const ip = addressKey(c.req.header("cf-connecting-ip") ?? "unknown");
  const { passcode } = await body(c, signInSchema);
  if (!(await startTry(c.env.DB, ip, now))) throw fail(429, "Too many tries. Wait 15 minutes, then try again.");
  if (!(await isSamePasscode(passcode, c.env.APP_PASSCODE))) throw fail(401, "That passcode is not right.");
  await clearTries(c.env.DB, ip);
  setCookie(c, COOKIE, await createSession(c.env.APP_PASSCODE, now), {
    ...cookieOptions(c),
    maxAge: SESSION_DAYS * 86_400,
  });
  return c.json({ ok: true });
});

app.delete("/session", (c) => {
  deleteCookie(c, COOKIE, cookieOptions(c));
  return c.json({ ok: true });
});

const REPLIES: Record<Exclude<CaptureResult, "saved">, string> = {
  repeat: "NoBroke already has this payment.",
  ignored: "NoBroke skipped a message that was not a payment.",
  unreadable: "NoBroke could not read this payment. Add it in the app.",
  test: "NoBroke is connected.",
  full: "NoBroke has too many payments waiting. Review some first.",
};

// For the iPhone shortcuts. The key can only add to the review list: it cannot read anything or sign in.
// The reply is one plain sentence, ready to show as a notification.
app.post("/capture", async (c) => {
  const db = c.env.DB;
  if (!(await isKey(db, c.req.header("authorization")))) throw fail(401, "This capture key does not work. Make a new one in Settings.");
  const { text, shop, amount } = await body(c, captureInputSchema);
  const now = Date.now();
  const settings = await getSettings(db);
  const today = todayIn(settings?.timeZone ?? "Asia/Dubai", new Date(now));
  let result: CaptureResult;
  let reply = "";
  if (text.trim().toLowerCase() === "test") {
    result = "test";
  } else {
    const fromBank = text.trim() !== "";
    const reading = fromBank ? readBankText(text, today) : readWallet({ shop, amount }, settings?.spending ?? "AED", today);
    result = reading.ok ? await saveCapture(db, fromBank ? "upi" : "wallet", reading.payment, now) : reading.reason;
    if (reading.ok && result === "saved") {
      reply = `${formatMoney(reading.payment)}${reading.payment.shop ? ` at ${reading.payment.shop}` : ""} is ready to review in NoBroke.`;
    }
  }
  await noteResult(db, result, now);
  return c.text(result === "saved" ? reply : REPLIES[result]);
});

// Everything below needs a session, including addresses that do not exist.
app.use(async (c, next) => {
  if (!(await isValidSession(getCookie(c, COOKIE) ?? "", c.env.APP_PASSCODE, Date.now()))) {
    throw fail(401, "Sign in first.");
  }
  await next();
});

async function catchUp(db: D1Database, context: { waitUntil(promise: Promise<unknown>): void }) {
  const now = Date.now();
  const settings = await getSettings(db);
  const today = todayIn(settings?.timeZone ?? "Asia/Dubai", new Date(now));
  let rate = await latestRate(db);
  const refresh = refreshRate(db, today, rate !== null, now);
  if (rate) {
    // A saved rate is good enough to open with. The new one is ready next time.
    context.waitUntil(refresh);
  } else {
    await refresh;
    rate = await latestRate(db);
  }
  await logDueCharges(db, today, settings, now);
  return { settings, today, rate, now };
}

app.get("/state", async (c) => {
  const { settings, today, rate } = await catchUp(c.env.DB, c.executionCtx);
  const [rules, subscriptions, expenses, owing, captures] = await Promise.all([
    getRules(c.env.DB),
    listSubscriptions(c.env.DB),
    listExpenses(c.env.DB, addMonths(monthStart(today), -1), monthEnd(today)),
    listOwing(c.env.DB),
    listCaptures(c.env.DB),
  ]);
  return c.json({ settings, today, rate, rules, subscriptions, expenses, owing, captures } satisfies AppState);
});

app.get("/expenses", async (c) => {
  const { from, to } = check(rangeSchema, c.req.query());
  return c.json(await listExpenses(c.env.DB, from, to));
});

/** One expense, even a deleted one, so an old form never overwrites a newer change. Null if it was never saved. */
app.get("/expenses/:id", async (c) => c.json(await getExpense(c.env.DB, c.req.param("id"))));

/** For comparing a bank statement with what is already here. The statement itself never comes to the server. */
app.get("/history", async (c) => {
  const { from, to } = check(rangeSchema, c.req.query());
  const [expenses, ignored, rates] = await Promise.all([
    listAllExpenses(c.env.DB, from, to),
    listIgnored(c.env.DB, from, to),
    listRates(c.env.DB),
  ]);
  return c.json({ expenses, ignored, rates } satisfies History);
});

// Saves return the stored row, which is the newer one if this change came too late.
app.put("/expenses", async (c) => {
  const expense = await body(c, expenseSchema);
  await saveExpense(c.env.DB, expense).run();
  return c.json(await getExpense(c.env.DB, expense.id));
});

app.put("/subscriptions", async (c) => {
  const subscription = await body(c, subscriptionSchema);
  // Log what is already due at the old price before changing anything.
  const { now } = await catchUp(c.env.DB, c.executionCtx);
  const before = await getSubscription(c.env.DB, subscription.id);
  await saveSubscription(c.env.DB, subscription).run();
  const saved = await getSubscription(c.env.DB, subscription.id);
  if (saved?.cancelledOn && before && !before.cancelledOn) {
    await removeChargesAfter(c.env.DB, saved.id, saved.cancelledOn, now);
  }
  return c.json(saved);
});

app.put("/settings", async (c) => {
  const settings = await body(c, settingsSchema);
  await saveSettings(c.env.DB, settings);
  return c.json(settings);
});

app.put("/rules", async (c) => {
  const { word, category } = await body(c, ruleSchema);
  await saveRule(c.env.DB, word, category).run();
  return c.json({ word, category });
});

app.get("/backup", async (c) => {
  const [settings, rules, subscriptions, expenses] = await Promise.all([
    getSettings(c.env.DB),
    getRules(c.env.DB),
    listSubscriptions(c.env.DB),
    listExpenses(c.env.DB, "2000-01-01", "9999-12-31"),
  ]);
  return c.json({ app: "nobroke", version: 1, settings, rules, subscriptions, expenses } satisfies Backup);
});

app.post("/batch", async (c) => {
  const { expenses, subscriptions, rules } = await body(c, batchSchema);
  const changes = [
    ...expenses.map((expense) => saveExpense(c.env.DB, expense)),
    ...subscriptions.map((subscription) => saveSubscription(c.env.DB, subscription)),
    ...rules.map(({ word, category }) => saveRule(c.env.DB, word, category)),
  ];
  if (changes.length > 0) await c.env.DB.batch(changes);
  return c.json({ ok: true });
});

app.put("/captures", async (c) => {
  const { id, ignored } = await body(c, ignoreSchema);
  await ignoreCapture(c.env.DB, id, ignored);
  return c.json({ ok: true });
});

app.get("/capture-key", async (c) => c.json(await getKeyStatus(c.env.DB)));
app.post("/capture-key", async (c) => c.json({ key: await createKey(c.env.DB, Date.now()) }));
app.delete("/capture-key", async (c) => {
  await removeKey(c.env.DB);
  return c.json({ ok: true });
});

app.get("/push", async (c) => c.json({ publicKey: (await getPushKey(c.env.DB)).publicKey }));
app.put("/push", async (c) => {
  await saveDevice(c.env.DB, await body(c, pushDeviceSchema), new URL(c.req.url).origin, Date.now());
  return c.json({ ok: true });
});
app.delete("/push", async (c) => {
  await removeDevice(c.env.DB, (await body(c, pushEndpointSchema)).endpoint);
  return c.json({ ok: true });
});
app.post("/push/test", async (c) => {
  const { endpoint } = await body(c, pushEndpointSchema);
  const notice = { title: "Reminders are working", body: "This is how NoBroke will tell you before a charge.", open: "subscriptions" };
  return c.json({ sent: await push(c.env.DB, notice, Date.now(), endpoint) });
});

app.notFound((c) => c.json({ error: "There is nothing at this address." }, 404));

app.onError((error, c) => {
  if (error instanceof HTTPException) {
    return c.json({ error: error.message || "That request could not be handled." }, error.status);
  }
  console.error(error);
  return c.json({ error: "Something went wrong on the server. Try again." }, 500);
});

export default {
  fetch: app.fetch,
  /** Logs charges even when the app is not opened, and sends reminders at 9am where he is. */
  async scheduled(event, env, context) {
    const { settings, today, now } = await catchUp(env.DB, context);
    if (settings && event.cron === NINE_AM[settings.timeZone]) await sendReminders(env.DB, today, now);
  },
} satisfies ExportedHandler<Env>;
