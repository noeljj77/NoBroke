import { readFileSync, writeFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { add, onServer, openSignedIn, row } from "./signed-in.ts";

const ready = (page: Page) =>
  page.waitForFunction(() => navigator.serviceWorker.controller !== null);

const file = "dist/client/sw.js";
/** Puts another service worker on the server, which restarts it, so this waits until it answers steadily. */
async function serve(page: Page, source: string) {
  writeFileSync(file, source);
  let steady = 0;
  await expect(async () => {
    try {
      expect(await (await page.request.get("/sw.js")).text()).toBe(source);
      expect((await page.request.get("/api/state")).status()).toBeLessThan(500);
      steady += 1;
    } catch (error) {
      steady = 0;
      throw error;
    }
    expect(steady).toBeGreaterThanOrEqual(5);
  }).toPass({ timeout: 20_000, intervals: [200] });
}

test("opens with no signal, and remembers what was added there", async ({ page, context }) => {
  await openSignedIn(page);
  await ready(page);
  await context.setOffline(true);
  await page.reload();
  await add(page, "21 plane snack");
  await expect(row(page, "plane snack")).toContainText("Waiting to sync");
  await page.reload();
  await expect(row(page, "plane snack")).toContainText("Waiting to sync");
  await context.setOffline(false);
  await expect(row(page, "plane snack")).not.toContainText("Waiting to sync");
  expect(await onServer(page, "plane snack")).toEqual([2100]);
});

test("never keeps API answers in the app's cache", async ({ page }) => {
  await openSignedIn(page);
  await ready(page);
  const kept = await page.evaluate(async () => {
    const names = await caches.keys();
    const requests = await Promise.all(names.map(async (name) => (await caches.open(name)).keys()));
    return requests.flat().map((request) => new URL(request.url).pathname);
  });
  expect(kept).toContain("/");
  expect(kept.filter((path) => path.startsWith("/api"))).toEqual([]);
});

/** Stands in for Apple's push service, which tests must never contact. This Chromium refuses all notifications, so it allows them too. */
const pretendPush = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(Notification, "permission", { get: () => "granted" });
    let made: unknown = null;
    const keys = { p256dh: `B${"a".repeat(86)}`, auth: "a".repeat(22) };
    const subscription = {
      endpoint: "https://web.push.apple.com/example",
      toJSON: () => ({ endpoint: "https://web.push.apple.com/example", keys }),
      unsubscribe: async () => {
        made = null;
        localStorage.removeItem("made");
        return true;
      },
    };
    if (localStorage.getItem("made")) made = subscription;
    Object.assign(PushManager.prototype, {
      getSubscription: async () => made,
      subscribe: async () => {
        // iOS only asks straight from a tap.
        if (!navigator.userActivation.isActive) throw new DOMException("No tap", "NotAllowedError");
        localStorage.setItem("made", "yes");
        made = subscription;
        return made;
      },
    });
  });

test("reminders turn on from a tap, stay on, send a test and turn off", async ({ page }) => {
  await pretendPush(page);
  const asked: string[] = [];
  await page.route("**/api/push/test", async (route) => {
    asked.push(route.request().postData() ?? "");
    await route.fulfill({ json: { sent: true } });
  });
  await openSignedIn(page);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const toggle = page.getByRole("switch", { name: "Remind me before charges" });
  await expect(toggle).toBeEnabled();
  await expect(toggle).not.toBeChecked();
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/push") && r.request().method() === "PUT");
  await page.getByText("Remind me before charges").click();
  expect((await saved).status()).toBe(200);
  await expect(toggle).toBeChecked();
  await page.getByRole("button", { name: "Send a test" }).click();
  await expect(page.getByText("Sent. It should arrive")).toBeVisible();
  expect(asked).toEqual(['{"endpoint":"https://web.push.apple.com/example"}']);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/reminders.png`, fullPage: true });

  await page.reload();
  await expect(toggle).toBeChecked();
  const removed = page.waitForResponse((r) => r.url().endsWith("/api/push") && r.request().method() === "DELETE");
  await page.getByText("Remind me before charges").click();
  expect((await removed).status()).toBe(200);
  await expect(toggle).not.toBeChecked();
});

test("a reminder shows up, and tapping it opens that subscription", async ({ page, context, baseURL }) => {
  await openSignedIn(page);
  await ready(page);
  const next = new Date(Date.now() + 9 * 86_400_000).toISOString().slice(0, 10);
  const item = {
    id: "reminded-0001", kind: "subscription", name: "Reminded example", amount: 1300, currency: "AED", category: "Subscriptions", cycle: "monthly",
    nextRenewal: next, anchorDay: Number(next.slice(8)), trial: false, cancelBy: null, cancelUrl: null, cancelledOn: null, updatedAt: Date.now(), deleted: false,
  };
  expect((await page.request.put("/api/subscriptions", { data: item })).ok()).toBe(true);
  await page.reload();
  await page.getByRole("link", { name: "Subscriptions", exact: true }).click();
  await expect(row(page, "Reminded example")).toBeVisible();
  await page.getByRole("link", { name: "Home", exact: true }).click();

  const session = await context.newCDPSession(page);
  const id = new Promise<string>((resolve) => {
    session.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => registrations[0] && resolve(registrations[0].registrationId));
  });
  await session.send("ServiceWorker.enable");
  const deliver = async (data: string) => session.send("ServiceWorker.deliverPushMessage", { origin: baseURL ?? "", registrationId: await id, data });
  const [worker] = context.serviceWorkers();
  if (!worker) throw new Error("There is no service worker.");
  // This Chromium cannot show notifications, so they are kept in a list here instead.
  await worker.evaluate(() => {
    const list: object[] = [];
    Object.assign(globalThis, { list });
    Object.assign(ServiceWorkerRegistration.prototype, {
      showNotification: async (title: string, options: NotificationOptions) => {
        list.push({ title, body: options.body, data: options.data as unknown, close: () => list.splice(0) });
      },
    });
  });
  const shown = () => worker.evaluate(() => (globalThis as unknown as { list: { title: string; body: string }[] }).list.map(({ title, body }) => ({ title, body })));

  await deliver(JSON.stringify({ web_push: 8030, notification: { title: "Example charges", body: "Soon", navigate: `${baseURL}/#subscription=reminded-0001` } }));
  await expect.poll(shown).toEqual([{ title: "Example charges", body: "Soon" }]);
  await worker.evaluate(() => {
    const scope = globalThis as unknown as { list: object[]; dispatchEvent(event: Event): boolean; WindowClient: { prototype: object }; ExtendableEvent: new (type: string) => Event };
    // Only a real tap may bring a window forward, so that one step is left out here.
    Object.assign(scope.WindowClient.prototype, { focus: async () => undefined });
    scope.dispatchEvent(Object.assign(new scope.ExtendableEvent("notificationclick"), { notification: scope.list[0] }));
  });
  await expect(page.getByRole("dialog").getByLabel("Name")).toHaveValue("Reminded example");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await page.reload();
  await expect(row(page, "Reminded example")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(shown).toEqual([]);

  // Something must always be shown, even for a message it cannot read.
  await deliver("not json");
  await expect.poll(shown).toEqual([{ title: "NoBroke", body: "Open the app to see what's coming up." }]);

  // Opened from closed, the address alone has to be enough.
  await page.goto("about:blank");
  await page.goto("/#subscription=reminded-0001");
  await expect(page.getByRole("dialog").getByLabel("Name")).toHaveValue("Reminded example");
});

test("offers a new version instead of getting stuck on the old one", async ({ page }) => {
  const original = readFileSync(file, "utf8");
  await openSignedIn(page);
  await ready(page);
  await expect(page.getByText("Update ready")).toHaveCount(0);
  try {
    await serve(page, original.replace(/VERSION = "\w+"/, 'VERSION = "newer"'));
    await expect(async () => {
      await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
      await expect(page.getByText("Update ready")).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 10_000 });
    await Promise.all([page.waitForEvent("load"), page.getByRole("button", { name: "Refresh" }).click()]);
    await expect(page.getByLabel("Add an expense")).toBeVisible();
    await expect(page.getByText("Update ready")).toHaveCount(0);
    expect(await page.evaluate(() => caches.keys())).toEqual(["nobroke-app-newer"]);
  } finally {
    await serve(page, original);
  }
});

test("never keeps a half-finished update", async ({ page }) => {
  expect((await page.request.get("/assets/not-there.js")).status()).toBe(404);
  const original = readFileSync(file, "utf8");
  await openSignedIn(page);
  await ready(page);
  const outcome = () =>
    page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      await registration.update().catch(() => undefined);
      const worker = registration.installing ?? registration.waiting;
      if (!worker) return "nothing new";
      while (worker.state === "installing") await new Promise((done) => setTimeout(done, 50));
      return worker.state;
    });
  try {
    // The new list of files has arrived, but the page is still the old one.
    await serve(page, original.replace(/VERSION = "\w+"/, 'VERSION = "mixed"').replace(/"\/assets\/index-[^"]+\.js"/, '"/icon-192.png?new"'));
    await expect.poll(outcome, { timeout: 10_000 }).toBe("redundant");
    await expect(page.getByText("Update ready")).toHaveCount(0);
    await page.reload();
    await expect(page.getByLabel("Add an expense")).toBeVisible();
  } finally {
    await serve(page, original);
  }
});
