import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppState, Capture } from "../../shared/schemas.ts";
import { call, clearDatabase, expense, mockRate, settings, signIn } from "./helpers.ts";

// Every name and number here is made up.
const debit = (reference = "000000000001", shop = "EXAMPLE STORE", kind = "P2M") =>
  `INR 20.00 debited\nA/c no. XX0000\n09-03-27, 19:20:03\nUPI/${kind}/${reference}/${shop}\nNot you? SMS BLOCKUPI Cust ID to 900000000000\nAxis Bank`;

let cookie = "";
let key = "";
const send = async (body: unknown, withKey = key) => (await call("POST", "/capture", { body, key: withKey })).text();
const waiting = async () => (await (await call("GET", "/state", { cookie })).json<AppState>()).captures;
const newKey = async () => (await (await call("POST", "/capture-key", { cookie })).json<{ key: string }>()).key;
const put = (path: string, body: unknown) => call("PUT", path, { body, cookie });
const review = (capture: Capture | undefined, change = {}) =>
  put("/expenses", expense({ id: capture?.id ?? "", amount: 2000, currency: "INR", ...change }));

beforeEach(async () => {
  await clearDatabase();
  mockRate(25);
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-03-10T08:00:00Z") });
  cookie = await signIn();
  key = await newKey();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the capture key", () => {
  it("cannot read data, change anything or sign in", async () => {
    for (const [method, path] of [["GET", "/state"], ["GET", "/backup"], ["PUT", "/expenses"], ["POST", "/capture-key"], ["GET", "/capture-key"]] as const) {
      expect((await call(method, path, { key, ...(method !== "GET" && { body: {} }) })).status).toBe(401);
    }
  });

  it("stops working when replaced or turned off, and a session is no substitute", async () => {
    const old = key;
    key = await newKey();
    expect((await call("POST", "/capture", { body: { text: "test" }, key: old })).status).toBe(401);
    expect(await send({ text: "test" })).toBe("NoBroke is connected.");
    await call("DELETE", "/capture-key", { cookie });
    expect((await call("POST", "/capture", { body: { text: "test" }, key })).status).toBe(401);
    expect((await call("POST", "/capture", { body: { text: "test" }, cookie })).status).toBe(401);
  });

  it("is stored only as a hash", async () => {
    const row = await env.DB.prepare("SELECT * FROM capture_key").first();
    expect(JSON.stringify(row)).not.toContain(key);
  });
});

describe("captures", () => {
  it("puts a UPI text up for review without logging it", async () => {
    expect(await send({ text: debit() })).toBe("₹20 at Example Store is ready to review in NoBroke.");
    expect(await waiting()).toEqual([
      { id: expect.stringMatching(/^cap-/), source: "upi", amount: 2000, currency: "INR", shop: "Example Store", toPerson: false, paidOn: "2027-03-09", last: null },
    ]);
    const state = await (await call("GET", "/state", { cookie })).json<AppState>();
    expect(state.expenses).toEqual([]);
  });

  it("takes the same text once, even at the same moment or after review", async () => {
    await Promise.all([send({ text: debit() }), send({ text: debit() })]);
    const [capture, ...more] = await waiting();
    expect(more).toEqual([]);
    await review(capture);
    expect(await send({ text: debit() })).toBe("NoBroke already has this payment.");
    expect(await waiting()).toEqual([]);
  });

  it("keeps nothing private from the message", async () => {
    await send({ text: debit("123456789012") });
    const { results } = await env.DB.prepare("SELECT * FROM captures").all();
    for (const secret of ["123456789012", "XX0000", "900000000000", "BLOCKUPI"]) {
      expect(JSON.stringify(results)).not.toContain(secret);
    }
  });

  it("reads Apple Pay in his current currency, and keeps two equal taps apart", async () => {
    await put("/settings", settings({ spending: "AED" }));
    await send({ shop: "Example Cafe", amount: "AED 5.00" });
    await send({ shop: "Example Cafe", amount: 5 });
    const list = await waiting();
    expect(list).toHaveLength(2);
    expect(list[1]).toMatchObject({ source: "wallet", amount: 500, currency: "AED", shop: "Example Cafe", paidOn: "2027-03-10" });
  });

  it("skips codes and credits, and says when it cannot read something", async () => {
    expect(await send({ text: "123456 is your OTP" })).toContain("skipped");
    expect(await send({ text: "INR 5.00 credited" })).toContain("skipped");
    expect(await send({ shop: "Example", amount: "$5" })).toContain("could not read");
    expect(await send({})).toContain("could not read");
    expect(await waiting()).toEqual([]);
    const status = await (await call("GET", "/capture-key", { cookie })).json();
    expect(status).toMatchObject({ lastResult: "unreadable", lastAt: Date.now() });
  });

  it("remembers what he said about a shop", async () => {
    await send({ text: debit("000000000001") });
    await review((await waiting())[0], { note: "bus home", category: "Transport" });
    await send({ text: debit("000000000002", "example store") });
    expect((await waiting())[0]?.last).toEqual({ note: "bus home", category: "Transport" });
  });

  it("can be ignored, brought back, and remembers that too", async () => {
    await send({ text: debit("000000000001", "MR SAMPLE", "P2A") });
    const [capture] = await waiting();
    expect(capture?.toPerson).toBe(true);
    await put("/captures", { id: capture?.id, ignored: true });
    expect(await waiting()).toEqual([]);
    await send({ text: debit("000000000002", "MR SAMPLE", "P2A") });
    expect((await waiting())[0]?.last).toBe("ignored");
    await put("/captures", { id: capture?.id, ignored: false });
    expect(await waiting()).toHaveLength(2);
  });

  it("comes back for review when adding it is undone", async () => {
    await send({ text: debit() });
    const [capture] = await waiting();
    await review(capture, { updatedAt: 1000 });
    await review(capture, { updatedAt: 2000, deleted: true });
    expect(await waiting()).toHaveLength(1);
  });
});
