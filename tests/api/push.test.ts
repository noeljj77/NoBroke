import { createExecutionContext, createScheduledController, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../../worker/index.ts";
import { encrypt, fromBase64Url, toBase64Url } from "../../worker/push.ts";
import { call, clearDatabase, PASSCODE, settings, signIn, subscription } from "./helpers.ts";

// The worked example printed in RFC 8291, section 5.
const EXAMPLE = {
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  theirPrivate: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
  ourPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  ourPublic: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  result:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};
const CURVE = { name: "ECDH", namedCurve: "P-256" };
const privateJwk = (d: string, open: string) => {
  const point = fromBase64Url(open);
  return { kty: "EC", crv: "P-256", d, x: toBase64Url(point.slice(1, 33)), y: toBase64Url(point.slice(33)) } as JsonWebKey;
};

/** Reads a message the way the phone would. */
async function open(bytes: Uint8Array<ArrayBuffer>) {
  const [salt, theirs, sealed] = [bytes.slice(0, 16), bytes.slice(21, 86), bytes.slice(86)];
  const mine = await crypto.subtle.importKey("jwk", privateJwk(EXAMPLE.theirPrivate, EXAMPLE.p256dh), CURVE, false, ["deriveBits"]);
  const from = await crypto.subtle.importKey("raw", theirs, CURVE, false, []);
  const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: from } as unknown as SubtleCryptoDeriveKeyAlgorithm, mine, 256);
  const hkdf = async (secret: BufferSource, saltBytes: BufferSource, info: Uint8Array, length: number) =>
    crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: saltBytes, info }, await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]), length * 8);
  const text = new TextEncoder();
  const secret = await hkdf(shared, fromBase64Url(EXAMPLE.auth), new Uint8Array([...text.encode("WebPush: info\0"), ...fromBase64Url(EXAMPLE.p256dh), ...theirs]), 32);
  const key = await crypto.subtle.importKey("raw", await hkdf(secret, salt, text.encode("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["decrypt"]);
  const nonce = await hkdf(secret, salt, text.encode("Content-Encoding: nonce\0"), 12);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, key, sealed));
  return new TextDecoder().decode(plain.slice(0, -1));
}

const device = (name = "one") => ({ endpoint: `https://web.push.apple.com/${name}`, p256dh: EXAMPLE.p256dh, auth: EXAMPLE.auth });
let cookie = "";
let status = 201;
let sent: { url: string; headers: Headers; body: Uint8Array<ArrayBuffer> }[] = [];
const notices = async () => Promise.all(sent.map(async ({ body }) => (JSON.parse(await open(body)) as { notification: { title: string; body: string; navigate: string } }).notification));
const put = (path: string, body: unknown) => call("PUT", path, { body, cookie });
async function run(cron: string, at: string) {
  vi.setSystemTime(new Date(at));
  sent = [];
  const context = createExecutionContext();
  await worker.scheduled(createScheduledController({ cron }), { ...env, APP_PASSCODE: PASSCODE }, context);
  await waitOnExecutionContext(context);
}
const UAE = "0 5 * * *";
const INDIA = "30 3 * * *";

beforeEach(async () => {
  await clearDatabase();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-10T08:00:00Z") });
  status = 201;
  sent = [];
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    if (!url.includes("push.")) return Response.json({ result: "success", rates: { INR: 25 } });
    sent.push({ url, headers: new Headers(init?.headers), body: init?.body as Uint8Array<ArrayBuffer> });
    return new Response(null, { status });
  });
  cookie = await signIn();
  await put("/settings", settings());
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("encryption", () => {
  it("matches the standard's own example exactly", async () => {
    const keys = {
      privateKey: await crypto.subtle.importKey("jwk", privateJwk(EXAMPLE.ourPrivate, EXAMPLE.ourPublic), CURVE, true, ["deriveBits"]),
      publicKey: await crypto.subtle.importKey("raw", fromBase64Url(EXAMPLE.ourPublic), CURVE, true, []),
    };
    const sealed = await encrypt("When I grow up, I want to be a watermelon", EXAMPLE, { keys, salt: fromBase64Url(EXAMPLE.salt) });
    expect(toBase64Url(sealed)).toBe(EXAMPLE.result);
  });
});

describe("signing up a device", () => {
  it("needs a session, and never shows the private key", async () => {
    for (const [method, path] of [["GET", "/push"], ["PUT", "/push"], ["DELETE", "/push"], ["POST", "/push/test"]] as const) {
      expect((await call(method, path, method === "GET" ? {} : { body: device() })).status).toBe(401);
    }
    const reply = await (await call("GET", "/push", { cookie })).json<object>();
    expect(Object.keys(reply)).toEqual(["publicKey"]);
    expect(await (await call("GET", "/push", { cookie })).json()).toEqual(reply);
    expect(await (await call("GET", "/backup", { cookie })).text()).not.toContain("push");
  });

  it("only accepts real push services", async () => {
    for (const endpoint of ["https://example.com/x", "http://web.push.apple.com/x", "https://push.apple.com.example.com/x", "https://web.push.apple.com:8443/x", "https://localhost/x"]) {
      expect((await put("/push", { ...device(), endpoint })).status).toBe(400);
    }
    for (const host of ["web.push.apple.com", "fcm.googleapis.com", "updates.push.services.mozilla.com"]) {
      expect((await put("/push", { ...device(), endpoint: `https://${host}/x` })).status).toBe(200);
    }
  });

  it("sends a signed test to that device only", async () => {
    await put("/push", device("one"));
    await put("/push", device("two"));
    const reply = await call("POST", "/push/test", { body: { endpoint: device("two").endpoint }, cookie });
    expect(await reply.json()).toEqual({ sent: true });
    expect(sent.map(({ url }) => url)).toEqual([device("two").endpoint]);
    const { publicKey } = await (await call("GET", "/push", { cookie })).json<{ publicKey: string }>();
    const [, token = "", key] = /^vapid t=(.+), k=(.+)$/.exec(sent[0]?.headers.get("authorization") ?? "") ?? [];
    expect(key).toBe(publicKey);
    const [head = "", claims = "", signature = ""] = token.split(".");
    const verify = await crypto.subtle.importKey("raw", fromBase64Url(publicKey), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verify, fromBase64Url(signature), new TextEncoder().encode(`${head}.${claims}`))).toBe(true);
    const read = JSON.parse(new TextDecoder().decode(fromBase64Url(claims))) as { aud: string; exp: number };
    expect(read.aud).toBe("https://web.push.apple.com");
    expect(read.exp - Date.now() / 1000).toBeLessThanOrEqual(86_400);
  });

  it("keeps only the newest five", async () => {
    for (let i = 0; i < 7; i++) {
      vi.setSystemTime(Date.now() + 1000);
      await put("/push", device(`n${i}`));
    }
    const { results } = await env.DB.prepare("SELECT endpoint FROM push_devices ORDER BY created_at").all<{ endpoint: string }>();
    expect(results.map(({ endpoint }) => endpoint.slice(-2))).toEqual(["n2", "n3", "n4", "n5", "n6"]);
  });
});

describe("the 9am reminder", () => {
  // Renews on 31 January.
  const start = async () => {
    await put("/subscriptions", subscription());
    await put("/push", device());
  };

  it("goes out once, 2 days before, and opens that subscription", async () => {
    await start();
    await run(UAE, "2027-01-28T05:00:00Z");
    expect(sent).toHaveLength(0);
    await run(UAE, "2027-01-29T05:00:00Z");
    expect(await notices()).toEqual([
      expect.objectContaining({ title: "Netflix charges AED\u00a039 on Sunday", navigate: "https://nobroke.test/#subscription=netflix-0001" }),
    ]);
    await run(UAE, "2027-01-29T05:00:00Z");
    await run(UAE, "2027-01-30T05:00:00Z");
    expect(sent).toHaveLength(0);
  });

  it("follows him between the UAE and India without repeating", async () => {
    await start();
    await run(INDIA, "2027-01-29T03:30:00Z");
    await run("5 20 * * *", "2027-01-29T04:00:00Z");
    expect(sent).toHaveLength(0);
    await put("/settings", settings({ timeZone: "Asia/Kolkata" }));
    await run(INDIA, "2027-01-29T04:30:00Z");
    expect(sent).toHaveLength(1);
    await put("/settings", settings());
    await run(UAE, "2027-01-29T05:00:00Z");
    expect(sent).toHaveLength(0);
  });

  it("tries again the next morning if nothing got through", async () => {
    await start();
    status = 503;
    await run(UAE, "2027-01-29T05:00:00Z");
    status = 201;
    await run(UAE, "2027-01-30T05:00:00Z");
    expect((await notices())[0]?.title).toBe("Netflix charges AED\u00a039 tomorrow");
  });

  it("forgets a device that has gone", async () => {
    await start();
    status = 410;
    await run(UAE, "2027-01-29T05:00:00Z");
    expect(await env.DB.prepare("SELECT * FROM push_devices").first()).toBeNull();
  });

  it("puts many into one", async () => {
    await start();
    for (let i = 0; i < 5; i++) await put("/subscriptions", subscription({ id: `many-000${i}`, name: `Many ${i}` }));
    await run(UAE, "2027-01-29T05:00:00Z");
    expect((await notices()).map(({ title }) => title)).toEqual(["6 payments are coming up"]);
  });

  it("nudges once about payments left to review", async () => {
    await put("/push", device());
    const { key } = await (await call("POST", "/capture-key", { cookie })).json<{ key: string }>();
    await call("POST", "/capture", { body: { shop: "Example Cafe", amount: "AED 20" }, key });
    await run(UAE, "2027-01-11T05:00:00Z");
    expect((await notices()).map(({ title }) => title)).toEqual(["1 payment to review"]);
    await run(UAE, "2027-01-12T05:00:00Z");
    expect(sent).toHaveLength(0);
  });
});
