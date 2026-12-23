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
