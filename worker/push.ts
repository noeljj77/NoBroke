import type { PushDevice } from "../shared/schemas.ts";

/** What a phone needs to show one notification. */
export interface Notice {
  title: string;
  body: string;
  /** The part of the address after the #. */
  open: string;
}
interface Device extends PushDevice {
  origin: string;
}
type Outcome = "sent" | "gone" | "failed";

const MAX_DEVICES = 5;
const CURVE = { name: "ECDH", namedCurve: "P-256" };
const utf8 = new TextEncoder();

export const toBase64Url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
export const fromBase64Url = (text: string) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (letter) => letter.charCodeAt(0));

function join(...pieces: Uint8Array[]) {
  const all = new Uint8Array(pieces.reduce((sum, piece) => sum + piece.length, 0));
  let at = 0;
  for (const piece of pieces) {
    all.set(piece, at);
    at += piece.length;
  }
  return all;
}

async function derive(secret: BufferSource, salt: BufferSource, info: Uint8Array, length: number) {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

/** Encrypts for one device, as RFC 8291 describes. Only that device can read it, not Apple or Google. */
export async function encrypt(
  text: string,
  device: Pick<PushDevice, "p256dh" | "auth">,
  // Given only in the test that checks this against the standard's own example.
  fixed?: { keys: CryptoKeyPair; salt: Uint8Array<ArrayBuffer> },
) {
  const keys = fixed?.keys ?? ((await crypto.subtle.generateKey(CURVE, true, ["deriveBits"])) as CryptoKeyPair);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const theirs = fromBase64Url(device.p256dh);
  const ours = new Uint8Array((await crypto.subtle.exportKey("raw", keys.publicKey)) as ArrayBuffer);
  const theirKey = await crypto.subtle.importKey("raw", theirs, CURVE, false, []);
  const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: theirKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, keys.privateKey, 256);

  const secret = await derive(shared, fromBase64Url(device.auth), join(utf8.encode("WebPush: info\0"), theirs, ours), 32);
  const [contentKey, nonce] = await Promise.all([
    derive(secret, salt, utf8.encode("Content-Encoding: aes128gcm\0"), 16),
    derive(secret, salt, utf8.encode("Content-Encoding: nonce\0"), 12),
  ]);
  const aes = await crypto.subtle.importKey("raw", contentKey, "AES-GCM", false, ["encrypt"]);
  // The 2 marks the end of the message.
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, join(utf8.encode(text), new Uint8Array([2])));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, new Uint8Array(sealed));
}

/** Made once and kept. A new one would silently stop every device that already signed up. */
export async function getPushKey(db: D1Database): Promise<{ publicKey: string; privateKey: string }> {
  const read = () =>
    db.prepare("SELECT public_key AS publicKey, private_key AS privateKey FROM push_key").first<{ publicKey: string; privateKey: string }>();
  const saved = await read();
  if (saved) return saved;
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const publicKey = toBase64Url((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  const privateKey = JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey));
  await db.prepare("INSERT INTO push_key (id, public_key, private_key) VALUES (1, ?, ?) ON CONFLICT (id) DO NOTHING").bind(publicKey, privateKey).run();
  // Another request may have been first.
  return (await read()) ?? { publicKey, privateKey };
}

async function sign(privateKey: string, claims: { aud: string; exp: number; sub: string }) {
  const { kty, crv, x, y, d } = JSON.parse(privateKey) as JsonWebKey;
  const key = await crypto.subtle.importKey("jwk", { kty, crv, x, y, d } as JsonWebKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const head = [{ typ: "JWT", alg: "ES256" }, claims].map((part) => toBase64Url(utf8.encode(JSON.stringify(part)))).join(".");
  return `${head}.${toBase64Url(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, utf8.encode(head)))}`;
}

async function sendTo(device: Device, notice: Notice, key: { publicKey: string; privateKey: string }, now: number): Promise<Outcome> {
  const token = await sign(key.privateKey, {
    aud: new URL(device.endpoint).origin,
    // Apple refuses anything over a day.
    exp: Math.floor(now / 1000) + 12 * 3600,
    sub: device.origin,
  });
  // This form is one iOS can show by itself. Other browsers hand it to the service worker.
  const message = {
    web_push: 8030,
    notification: { title: notice.title, body: notice.body, lang: "en", navigate: `${device.origin}/#${notice.open}` },
  };
  try {
    const response = await fetch(device.endpoint, {
      method: "POST",
      headers: {
        Authorization: `vapid t=${token}, k=${key.publicKey}`,
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "86400",
        Urgency: "normal",
      },
      body: await encrypt(JSON.stringify(message), device),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) return "sent";
    if (response.status === 404 || response.status === 410) return "gone";
    // The reason says what to fix. The endpoint is left out, because it works like a key.
    console.error(`A reminder was refused with ${response.status}: ${(await response.text()).slice(0, 200)}`);
  } catch (error) {
    console.error("A reminder could not be sent.", error instanceof Error ? error.name : "");
  }
  return "failed";
}

const listDevices = async (db: D1Database, endpoint?: string) =>
  (
    await db
      .prepare(`SELECT endpoint, p256dh, auth, origin FROM push_devices ${endpoint ? "WHERE endpoint = ?" : ""} ORDER BY created_at DESC LIMIT ${MAX_DEVICES}`)
      .bind(...(endpoint ? [endpoint] : []))
      .all<Device>()
  ).results;

/** Sends to every device, or only one. Forgets the ones that have gone. True if any got it. */
export async function push(db: D1Database, notice: Notice, now: number, endpoint?: string): Promise<boolean> {
  const devices = await listDevices(db, endpoint);
  if (devices.length === 0) return false;
  const key = await getPushKey(db);
  const outcomes = await Promise.all(devices.map((device) => sendTo(device, notice, key, now)));
  for (const [i, device] of devices.entries()) if (outcomes[i] === "gone") await removeDevice(db, device.endpoint);
  return outcomes.includes("sent");
}

export const hasDevices = async (db: D1Database) => (await db.prepare("SELECT 1 AS found FROM push_devices LIMIT 1").first()) !== null;

export async function saveDevice(db: D1Database, { endpoint, p256dh, auth }: PushDevice, origin: string, now: number) {
  await db.batch([
    db
      .prepare(
        `INSERT INTO push_devices (endpoint, p256dh, auth, origin, created_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, origin = excluded.origin, created_at = excluded.created_at`,
      )
      .bind(endpoint, p256dh, auth, origin, now),
    // Old phones and reinstalls would pile up otherwise.
    db.prepare(`DELETE FROM push_devices WHERE endpoint NOT IN (SELECT endpoint FROM push_devices ORDER BY created_at DESC LIMIT ${MAX_DEVICES})`),
  ]);
}

export const removeDevice = (db: D1Database, endpoint: string) => db.prepare("DELETE FROM push_devices WHERE endpoint = ?").bind(endpoint).run();
