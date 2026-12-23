import type { Backend } from "./api.ts";
import { isApple, isInstalled } from "./install.ts";

/** Kept on this device, because each device is asked separately. */
const WANTED = "nobroke-reminders";

export type Support = "yes" | "install" | "no";
export function reminderSupport(): Support {
  if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) return "yes";
  // iPhones only offer notifications to web apps on the Home Screen.
  return isApple() && !isInstalled() ? "install" : "no";
}

const fromBase64Url = (text: string) => Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (letter) => letter.charCodeAt(0));

async function current(): Promise<PushSubscription | null> {
  if (reminderSupport() !== "yes") return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

async function tell(backend: Backend, subscription: PushSubscription) {
  const { endpoint, keys } = subscription.toJSON();
  if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error("This browser did not give an address for reminders.");
  await backend.push.save({ endpoint, p256dh: keys.p256dh, auth: keys.auth });
}

export const remindersOn = async () => localStorage.getItem(WANTED) !== null && Notification.permission === "granted" && (await current()) !== null;

/** Everything slow, done before the switch can be tapped, because iOS only asks straight from a tap. */
export async function prepareReminders(backend: Backend) {
  const [registration, key] = await Promise.all([navigator.serviceWorker.ready, backend.push.key()]);
  return { registration, key: fromBase64Url(key) };
}

export async function startReminders(backend: Backend, { registration, key }: Awaited<ReturnType<typeof prepareReminders>>) {
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await tell(backend, subscription);
  localStorage.setItem(WANTED, "on");
}

export async function stopReminders(backend: Pick<Backend, "push">) {
  localStorage.removeItem(WANTED);
  const subscription = await current();
  if (!subscription) return;
  const { endpoint } = subscription;
  await subscription.unsubscribe();
  await backend.push.remove(endpoint);
}

export async function testReminder(backend: Backend) {
  const subscription = await current();
  return subscription !== null && (await backend.push.test(subscription.endpoint));
}

/** The address for a device can change, so it is sent again each time the app opens. */
export async function renewReminders(backend: Backend) {
  if (!(await remindersOn())) return;
  const subscription = await current();
  if (subscription) await tell(backend, subscription);
}
