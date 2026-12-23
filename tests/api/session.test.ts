import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addressKey } from "../../worker/session.ts";
import { call, clearDatabase, mockRate, PASSCODE, signIn } from "./helpers.ts";

const guess = (passcode: string, ip?: string) => call("POST", "/session", { body: { passcode }, ...(ip && { ip }) });

beforeEach(async () => {
  await clearDatabase();
  mockRate(25);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("sign-in", () => {
  it.each([
    ["GET", "/state"],
    ["GET", "/expenses?from=2027-01-01&to=2027-01-31"],
    ["PUT", "/expenses"],
    ["PUT", "/subscriptions"],
    ["PUT", "/settings"],
    ["PUT", "/rules"],
    ["GET", "/backup"],
    ["PUT", "/captures"],
    ["GET", "/capture-key"],
    ["POST", "/capture-key"],
    ["DELETE", "/capture-key"],
    ["POST", "/capture"],
    ["POST", "/batch"],
    ["GET", "/nothing-here"],
  ])("refuses %s %s when signed out", async (method, path) => {
    const response = await call(method, path, method !== "GET" ? { body: {} } : {});
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("sets a locked-down cookie that works", async () => {
    const response = await guess(PASSCODE);
    const cookie = response.headers.get("set-cookie") ?? "";
    for (const part of ["HttpOnly", "Secure", "SameSite=Strict", "Path=/", "Max-Age=7776000"]) {
      expect(cookie).toContain(part);
    }
    expect((await call("GET", "/state", { cookie: await signIn() })).status).toBe(200);
  });

  it("refuses a tampered, invented or unsigned cookie", async () => {
    const cookie = await signIn();
    const [name, value = ""] = cookie.split("=");
    const [expires, signature = ""] = value.split(".");
    const flipped = (signature.startsWith("0") ? "1" : "0") + signature.slice(1);
    for (const bad of [`${expires}.${flipped}`, `${Number(expires) + 1}.${signature}`, expires, "x", ""]) {
      expect((await call("GET", "/state", { cookie: `${name}=${bad}` })).status).toBe(401);
    }
  });

  it("ends after 90 days, or when the passcode changes", async () => {
    const cookie = await signIn();
    expect((await call("GET", "/state", { cookie, passcode: "another-passcode" })).status).toBe(401);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 91 * 86_400_000 });
    expect((await call("GET", "/state", { cookie })).status).toBe(401);
  });

  it("clears the cookie on sign-out", async () => {
    const response = await call("DELETE", "/session");
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
  });

  it("blocks an address for 15 minutes after 5 wrong tries, and no other address", async () => {
    for (let i = 0; i < 5; i++) expect((await guess("wrong-passcode")).status).toBe(401);
    expect((await guess(PASSCODE)).status).toBe(429);
    expect((await guess(PASSCODE, "192.0.2.99")).status).toBe(200);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 15 * 60_000 + 1000 });
    expect((await guess(PASSCODE)).status).toBe(200);
  });

  it("does not let many guesses at once past the limit", async () => {
    const statuses = await Promise.all(Array.from({ length: 12 }, async () => (await guess("wrong-passcode")).status));
    expect(statuses.filter((status) => status === 401).length).toBeLessThanOrEqual(5);
  });

  it("will not run with a missing or short passcode", async () => {
    for (const passcode of ["", "short"]) {
      const response = await call("POST", "/session", { body: { passcode }, passcode });
      expect(response.status).toBe(503);
    }
  });

  it("treats one IPv6 network as one address", () => {
    expect(addressKey("2001:db8:0:1::5")).toBe(addressKey("2001:0db8:0000:0001:ffff::9"));
    expect(addressKey("2001:db8::1")).toBe("2001:db8:0:0");
    expect(addressKey("2001:db8:0:2::5")).not.toBe(addressKey("2001:db8:0:1::5"));
    expect(addressKey("192.0.2.1")).toBe("192.0.2.1");
  });
});
