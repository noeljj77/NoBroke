import { readFileSync, writeFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { add, onServer, openSignedIn, row } from "./signed-in.ts";

const ready = (page: Page) =>
  page.waitForFunction(() => navigator.serviceWorker.controller !== null);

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
  const file = "dist/client/sw.js";
  const original = readFileSync(file, "utf8");
  await openSignedIn(page);
  await ready(page);
  await expect(page.getByText("Update ready")).toHaveCount(0);
  try {
    writeFileSync(file, original.replace(/VERSION = "\w+"/, 'VERSION = "newer"'));
    await expect(async () => {
      await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
      await expect(page.getByText("Update ready")).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 10_000 });
    await Promise.all([page.waitForEvent("load"), page.getByRole("button", { name: "Refresh" }).click()]);
    await expect(page.getByLabel("Add an expense")).toBeVisible();
    await expect(page.getByText("Update ready")).toHaveCount(0);
    expect(await page.evaluate(() => caches.keys())).toEqual(["nobroke-app-newer"]);
  } finally {
    writeFileSync(file, original);
  }
});
