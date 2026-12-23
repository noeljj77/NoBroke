import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { vi } from "vitest";
import type { Expense, Settings, Subscription } from "../../shared/schemas.ts";
import app from "../../worker/index.ts";

export const PASSCODE = "test-passcode-only";

export async function call(
  method: string,
  path: string,
  options: { body?: unknown; cookie?: string; key?: string; ip?: string; passcode?: string; type?: string } = {},
) {
  const context = createExecutionContext();
  const headers = new Headers({ "content-type": options.type ?? "application/json" });
  if (options.cookie) headers.set("cookie", options.cookie);
  if (options.key) headers.set("authorization", `Bearer ${options.key}`);
  headers.set("cf-connecting-ip", options.ip ?? "192.0.2.1");
  const body =
    options.body === undefined ? null : typeof options.body === "string" ? options.body : JSON.stringify(options.body);
  const response = await app.fetch(
    new Request(`https://nobroke.test/api${path}`, { method, headers, body }),
    { ...env, APP_PASSCODE: options.passcode ?? PASSCODE },
    context,
  );
  await waitOnExecutionContext(context);
  return response;
}

export async function signIn(): Promise<string> {
  const response = await call("POST", "/session", { body: { passcode: PASSCODE } });
  return (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
}

export async function clearDatabase() {
  await env.DB.batch([
    ...["expenses", "subscriptions", "settings", "category_rules", "market_rates", "login_failures", "captures", "capture_key", "push_devices", "push_key", "reminders_sent"].map((table) =>
      env.DB.prepare(`DELETE FROM ${table}`),
    ),
    env.DB.prepare("UPDATE rate_check SET at = 0"),
  ]);
}

/** Stands in for the exchange rate source, so tests never use the network. */
export const mockRate = (rate: number | null) =>
  vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () =>
      rate === null
        ? new Response("down", { status: 500 })
        : Response.json({ result: "success", rates: { INR: rate } }),
    );

export const expense = (change: Partial<Expense> = {}): Expense => ({
  id: "expense-0001",
  kind: "spend",
  amount: 1800,
  currency: "AED",
  rate: 25,
  category: "Food",
  note: "shawarma",
  spentOn: "2027-03-10",
  pace: "normal",
  refundOf: null,
  owed: 0,
  owedBy: "",
  subscriptionId: null,
  updatedAt: 1000,
  deleted: false,
  ...change,
});

export const subscription = (change: Partial<Subscription> = {}): Subscription => ({
  id: "netflix-0001",
  kind: "subscription",
  name: "Netflix",
  amount: 3900,
  currency: "AED",
  category: "Subscriptions",
  cycle: "monthly",
  nextRenewal: "2027-01-31",
  anchorDay: 31,
  trial: false,
  cancelBy: null,
  cancelUrl: null,
  cancelledOn: null,
  updatedAt: 1000,
  deleted: false,
  ...change,
});

export const settings = (change: Partial<Settings> = {}): Settings => ({
  name: "Test",
  twoCurrencies: true,
  home: "INR",
  spending: "AED",
  budget: { amount: 3000000, currency: "INR" },
  ownRate: null,
  timeZone: "Asia/Dubai",
  lastBackup: null,
  ...change,
});
