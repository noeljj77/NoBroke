const DAY_MS = 86_400_000;
export const SESSION_DAYS = 90;
export const MIN_PASSCODE = 10;

const LOCK_MS = 15 * 60_000;
const MAX_TRIES = 5;

const bytes = (text: string) => new TextEncoder().encode(text);
const toHex = (buffer: ArrayBuffer) =>
  [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

export const hashText = async (text: string) => toHex(await crypto.subtle.digest("SHA-256", bytes(text)));

// The key comes from the passcode, so changing the passcode ends every session.
const signingKey = (passcode: string) =>
  crypto.subtle.importKey("raw", bytes(`nobroke-session:${passcode}`), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);

export async function createSession(passcode: string, now: number): Promise<string> {
  const expires = String(now + SESSION_DAYS * DAY_MS);
  return `${expires}.${toHex(await crypto.subtle.sign("HMAC", await signingKey(passcode), bytes(expires)))}`;
}

export async function isValidSession(token: string, passcode: string, now: number): Promise<boolean> {
  const match = /^(\d{1,15})\.([0-9a-f]{64})$/.exec(token);
  if (!match?.[1] || !match[2] || Number(match[1]) <= now) return false;
  const signature = Uint8Array.from(match[2].match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
  return crypto.subtle.verify("HMAC", await signingKey(passcode), signature, bytes(match[1]));
}

/** Hashing first gives equal lengths, so the comparison takes the same time for any guess. */
export async function isSamePasscode(guess: string, passcode: string): Promise<boolean> {
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", bytes(guess)),
    crypto.subtle.digest("SHA-256", bytes(passcode)),
  ]);
  return crypto.subtle.timingSafeEqual(a, b);
}

/** One home or phone usually owns a whole IPv6 /64, so all of it counts as one address. */
export function addressKey(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [head = "", tail] = ip.toLowerCase().split("::");
  const start = head ? head.split(":") : [];
  const end = tail ? tail.split(":") : [];
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - start.length - end.length);
  const groups = [...start, ...Array<string>(zeros).fill("0"), ...end];
  return groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":");
}

const countTries = (db: D1Database, ip: string, now: number) =>
  db
    .prepare("SELECT COUNT(*) AS tries FROM login_failures WHERE ip = ? AND at > ?")
    .bind(ip, now - LOCK_MS)
    .first<number>("tries");

/**
 * Records a try before the passcode is checked, so many guesses sent at once
 * cannot slip past the limit. Returns false when the address is blocked.
 */
export async function startTry(db: D1Database, ip: string, now: number): Promise<boolean> {
  if (((await countTries(db, ip, now)) ?? 0) >= MAX_TRIES) return false;
  await db.batch([
    db.prepare("DELETE FROM login_failures WHERE at <= ?").bind(now - LOCK_MS),
    db.prepare("INSERT INTO login_failures (ip, at) VALUES (?, ?)").bind(ip, now),
  ]);
  return ((await countTries(db, ip, now)) ?? 0) <= MAX_TRIES;
}

export const clearTries = (db: D1Database, ip: string) =>
  db.prepare("DELETE FROM login_failures WHERE ip = ?").bind(ip).run();
