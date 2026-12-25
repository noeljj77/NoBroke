import { createExecutionContext, createScheduledController, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { History } from "../../shared/import.ts";
import type { AppState, Expense } from "../../shared/schemas.ts";
import worker from "../../worker/index.ts";
import { call, clearDatabase, expense, mockRate, PASSCODE, settings, signIn, subscription } from "./helpers.ts";

let cookie = "";
let source: ReturnType<typeof mockRate>;

const setNow = (iso: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(iso) });
const put = (path: string, body: unknown) => call("PUT", path, { body, cookie });
const state = async () => (await call("GET", "/state", { cookie })).json<AppState>();
const range = async (from: string, to: string) =>
  (await call("GET", `/expenses?from=${from}&to=${to}`, { cookie })).json<Expense[]>();
const days = (list: Expense[]) => list.map((e) => e.spentOn).sort();

beforeEach(async () => {
  await clearDatabase();
  source = mockRate(25);
  setNow("2027-03-10T08:00:00Z");
  cookie = await signIn();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("gives what a bank statement is compared with: deleted and skipped ones too, and every daily rate", async () => {
  await state();
  await put("/expenses", expense());
  await put("/expenses", expense({ id: "expense-0002", deleted: true }));
  await put("/expenses", expense({ id: "expense-0003", spentOn: "2027-02-01" }));
  await env.DB.prepare("INSERT INTO captures (id, source, amount, currency, shop, to_person, paid_on, received_at, ignored) VALUES ('cap-1', 'upi', 1, 'INR', '', 0, '2027-03-09', 1, 1), ('cap-2', 'upi', 1, 'INR', '', 0, '2027-03-09', 1, 0)").run();
  const history = await (await call("GET", "/history?from=2027-03-01&to=2027-03-31", { cookie })).json<History>();
  expect(history.expenses.map((e) => [e.id, e.deleted])).toEqual([["expense-0001", false], ["expense-0002", true]]);
  expect(history.ignored).toEqual(["cap-1"]);
  expect(history.rates).toEqual([{ day: "2027-03-10", rate: 25 }]);
  expect((await call("GET", "/history?from=2027-03-01&to=2027-03-31")).status).toBe(401);
  expect((await call("GET", "/history?from=x&to=y", { cookie })).status).toBe(400);
});

describe("expenses", () => {
  it("saves one and gives it back exactly", async () => {
    const dinner = expense({ owed: 900, owedBy: "Asha", rate: 25.2753 });
    expect((await put("/expenses", dinner)).status).toBe(200);
    expect((await state()).expenses).toEqual([dinner]);
  });

  it("gives one by its ID, even after it was deleted", async () => {
    await put("/expenses", expense({ deleted: true }));
    expect(await (await call("GET", "/expenses/expense-0001", { cookie })).json()).toMatchObject({ id: "expense-0001", deleted: true });
    expect(await (await call("GET", "/expenses/never-saved", { cookie })).json()).toBeNull();
    expect((await call("GET", "/expenses/expense-0001")).status).toBe(401);
  });

  it("saves once however often it is retried", async () => {
    await Promise.all([put("/expenses", expense()), put("/expenses", expense()), put("/expenses", expense())]);
    expect((await state()).expenses).toHaveLength(1);
  });

  it("keeps the newest change, and does not bring back a deleted expense", async () => {
    await put("/expenses", expense({ updatedAt: 1000 }));
    await put("/expenses", expense({ updatedAt: 3000, deleted: true }));
    const late = await put("/expenses", expense({ updatedAt: 2000, note: "late edit" }));
    expect(await late.json()).toMatchObject({ deleted: true, updatedAt: 3000 });
    expect((await state()).expenses).toEqual([]);
    await put("/expenses", expense({ updatedAt: 4000 }));
    expect((await state()).expenses).toHaveLength(1);
  });

  it.each([
    ["zero", { amount: 0 }],
    ["negative", { amount: -5 }],
    ["part of a fils", { amount: 1.5 }],
    ["huge", { amount: 1e15 }],
    ["another currency", { currency: "USD" }],
    ["an impossible date", { spentOn: "2027-02-30" }],
    ["an upside-down rate", { rate: 0.04 }],
    ["more owed than paid", { owed: 1801 }],
    ["a borrowed subscription ID", { subscriptionId: "netflix-0001" }],
    ["an unknown field", { admin: true }],
  ])("rejects %s", async (_, change) => {
    expect((await put("/expenses", { ...expense(), ...change })).status).toBe(400);
    expect((await state()).expenses).toEqual([]);
  });

  it("rejects broken JSON, other content types and oversized bodies", async () => {
    expect((await call("PUT", "/expenses", { cookie, body: "{" })).status).toBe(400);
    expect((await call("PUT", "/expenses", { cookie, body: expense(), type: "text/plain" })).status).toBe(415);
    expect((await put("/expenses", { note: "x".repeat(300_000) })).status).toBe(413);
  });

  it("treats SQL in a note as plain text", async () => {
    const note = "'); DROP TABLE expenses; --";
    await put("/expenses", expense({ note }));
    expect((await state()).expenses[0]?.note).toBe(note);
  });

  it("lists a range and refuses a bad one", async () => {
    await put("/expenses", expense({ spentOn: "2026-05-05" }));
    expect(await range("2026-05-01", "2026-05-31")).toHaveLength(1);
    expect(await range("2026-06-01", "2026-06-30")).toHaveLength(0);
    expect((await call("GET", "/expenses?from=2027-02-01&to=2027-01-01", { cookie })).status).toBe(400);
  });
});

describe("money owed and backups", () => {
  it("finds money owed from any month, with its paybacks", async () => {
    const old = expense({ spentOn: "2026-05-05", owed: 900, owedBy: "Asha" });
    const back = expense({ id: "payback-0001", kind: "payback", amount: 400, refundOf: old.id });
    await put("/expenses", old);
    await put("/expenses", back);
    await put("/expenses", expense({ id: "expense-0002" }));
    expect((await state()).owing.map((e) => e.id)).toEqual([back.id, old.id]);
  });

  it("gives everything back in one backup, and takes it in again", async () => {
    await put("/settings", settings());
    const old = expense({ spentOn: "2020-01-01" });
    const rules = [{ word: "mess", category: "Bills" }];
    const batch = { expenses: [old], subscriptions: [subscription({ nextRenewal: "2027-12-31" })], rules };
    expect((await call("POST", "/batch", { cookie, body: batch })).status).toBe(200);
    const backup = await (await call("GET", "/backup", { cookie })).json();
    expect(backup).toEqual({
      app: "nobroke",
      version: 1,
      settings: settings(),
      rules: { mess: "Bills" },
      subscriptions: batch.subscriptions,
      expenses: [old],
    });
  });

  it("saves none of a batch if one item is wrong", async () => {
    const batch = { expenses: [expense(), expense({ id: "expense-0002", amount: 0 })], subscriptions: [], rules: [] };
    expect((await call("POST", "/batch", { cookie, body: batch })).status).toBe(400);
    expect((await state()).expenses).toEqual([]);
  });
});

describe("renewals", () => {
  const start = async (change = {}, now = "2027-01-15T08:00:00Z") => {
    setNow(now);
    await state();
    await put("/subscriptions", subscription(change));
  };

  it("logs months of missed charges exactly once, on two devices at once", async () => {
    await start();
    setNow("2027-04-02T08:00:00Z");
    await Promise.all([state(), state(), state()]);
    await state();
    expect(days(await range("2027-01-01", "2027-12-31"))).toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
    expect((await state()).subscriptions[0]?.nextRenewal).toBe("2027-04-30");
  });

  it("logs charges from the daily job, once, without the app being opened", async () => {
    await start();
    // Just after midnight in the UAE on the 31st, when it is still the 30th in UTC.
    setNow("2027-01-30T20:05:00Z");
    for (let i = 0; i < 2; i++) {
      const context = createExecutionContext();
      await worker.scheduled(createScheduledController({ cron: "5 20 * * *" }), { ...env, APP_PASSCODE: PASSCODE }, context);
      await waitOnExecutionContext(context);
    }
    const { results } = await env.DB.prepare("SELECT id FROM expenses").all();
    expect(results).toEqual([{ id: "netflix-0001:2027-01-31" }]);
  });

  it("uses the rate from the charge's own day", async () => {
    await start();
    await env.DB.batch(
      [
        ["2027-01-30", 24],
        ["2027-02-27", 26],
      ].map((row) => env.DB.prepare("INSERT INTO market_rates (day, rate, fetched_at) VALUES (?, ?, 0)").bind(...row)),
    );
    setNow("2027-03-01T08:00:00Z");
    await state();
    const logged = await range("2027-01-01", "2027-03-01");
    expect(Object.fromEntries(logged.map((e) => [e.spentOn, e.rate]))).toEqual({ "2027-01-31": 24, "2027-02-28": 26 });
  });

  it("does not log a charge again after he deletes it", async () => {
    await start();
    setNow("2027-02-01T08:00:00Z");
    const [charge] = (await state()).expenses;
    await put("/expenses", { ...charge, deleted: true, updatedAt: Date.now() + 1 });
    await put("/subscriptions", subscription({ updatedAt: Date.now() }));
    const after = await state();
    expect(after.expenses).toEqual([]);
    expect(after.subscriptions[0]?.nextRenewal).toBe("2027-02-28");
  });

  it("turns a trial into a normal charge", async () => {
    await start({ trial: true });
    expect((await state()).subscriptions[0]?.trial).toBe(true);
    setNow("2027-01-31T08:00:00Z");
    const after = await state();
    expect(after.expenses).toHaveLength(1);
    expect(after.subscriptions[0]?.trial).toBe(false);
  });

  it("charges on his date, not the UTC date", async () => {
    await start();
    setNow("2027-01-30T19:00:00Z");
    await put("/settings", settings({ timeZone: "Asia/Dubai" }));
    expect((await state()).expenses).toHaveLength(0);
    await put("/settings", settings({ timeZone: "Asia/Kolkata" }));
    expect((await state()).expenses).toHaveLength(1);
  });

  it("stops after cancelling, and keeps the history", async () => {
    await start();
    setNow("2027-02-05T08:00:00Z");
    const current = (await state()).subscriptions[0];
    await put("/subscriptions", { ...current, cancelledOn: "2027-02-05", updatedAt: Date.now() });
    setNow("2027-06-01T08:00:00Z");
    await state();
    expect(days(await range("2027-01-01", "2027-12-31"))).toEqual(["2027-01-31"]);
  });

  it("takes back a charge logged after an offline cancellation", async () => {
    await start();
    setNow("2027-02-05T08:00:00Z");
    expect((await state()).expenses).toHaveLength(1);
    await put("/subscriptions", subscription({ cancelledOn: "2027-01-20", updatedAt: 2000 }));
    expect((await state()).expenses).toHaveLength(0);
  });

  it("logs what was due at the old price before a price change", async () => {
    await start();
    setNow("2027-02-05T08:00:00Z");
    await put("/subscriptions", subscription({ amount: 5000, nextRenewal: "2027-02-28", updatedAt: 2000 }));
    expect((await state()).expenses[0]?.amount).toBe(3900);
  });

  it("rejects an unsafe cancel link and a mismatched day", async () => {
    expect((await put("/subscriptions", subscription({ cancelUrl: "javascript:alert(1)" }))).status).toBe(400);
    expect((await put("/subscriptions", subscription({ anchorDay: 12 }))).status).toBe(400);
    expect((await put("/subscriptions", subscription({ cancelUrl: "https://example.com/cancel" }))).status).toBe(200);
  });
});

describe("exchange rate", () => {
  it("asks at most twice a day, even when opened often", async () => {
    await Promise.all([state(), state()]);
    await state();
    expect(source).toHaveBeenCalledTimes(1);
    setNow("2027-03-10T20:00:01Z");
    await state();
    expect(source).toHaveBeenCalledTimes(2);
  });

  it("keeps the last rate and its date when the source is down", async () => {
    await state();
    source = mockRate(null);
    setNow("2027-03-12T08:00:00Z");
    expect((await state()).rate).toEqual({ rate: 25, day: "2027-03-10" });
  });

  it("never logs a charge with an invented rate", async () => {
    source = mockRate(null);
    await put("/subscriptions", subscription());
    expect(await state()).toMatchObject({ rate: null, expenses: [] });
    source = mockRate(25);
    setNow("2027-03-10T08:06:00Z");
    expect((await state()).rate?.rate).toBe(25);
    expect(await range("2027-01-01", "2027-03-31")).toHaveLength(2);
  });
});

describe("settings and corrections", () => {
  it("remembers both", async () => {
    expect((await state()).settings).toBeNull();
    await put("/settings", settings());
    await put("/rules", { word: "Mess", category: "Bills" });
    expect(await state()).toMatchObject({ settings: settings(), rules: { mess: "Bills" } });
  });

  it("rejects a budget without a currency", async () => {
    expect((await put("/settings", { ...settings(), budget: { amount: 100 } })).status).toBe(400);
  });
});
