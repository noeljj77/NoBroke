import { expect, type Page, test } from "@playwright/test";
import { add, onServer, openSignedIn, row } from "./signed-in.ts";

test.beforeEach(({ page }) => openSignedIn(page));

test("expenses added offline sync once, with later edits and deletes", async ({ page, context }) => {
  await context.setOffline(true);
  await add(page, "11 tunnel tea");
  await expect(row(page, "tunnel tea")).toContainText("Waiting to sync");
  await expect(page.getByText("You're offline.")).toBeVisible();
  await add(page, "12 tunnel cake");
  await expect(row(page, "tunnel cake")).toContainText("Waiting to sync");

  await row(page, "tunnel tea").click();
  await page.getByRole("dialog").getByLabel("Amount").fill("13");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(row(page, "tunnel tea")).toContainText("AED 13");
  await row(page, "tunnel cake").click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(row(page, "tunnel cake")).toHaveCount(0);

  await context.setOffline(false);
  await expect(row(page, "tunnel tea")).not.toContainText("Waiting to sync");
  await expect(page.getByText("You're offline.")).toHaveCount(0);
  expect(await onServer(page, "tunnel tea")).toEqual([1300]);
  expect(await onServer(page, "tunnel cake")).toEqual([]);
});

test("a save whose reply is lost is sent again without a duplicate", async ({ page }) => {
  let sends = 0;
  await page.route("**/api/expenses", async (route) => {
    sends += 1;
    if (sends > 3) return route.continue();
    await route.fetch();
    await route.abort();
  });
  await add(page, "14 lost reply");
  await expect(row(page, "lost reply")).toContainText("Waiting to sync");
  for (let i = 0; i < 4; i++) {
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.waitForTimeout(150);
  }
  await expect(row(page, "lost reply")).not.toContainText("Waiting to sync");
  expect(sends).toBeGreaterThan(3);
  expect(await onServer(page, "lost reply")).toEqual([1400]);
});

test("a very slow save lets him carry on", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/expenses", async (route) => {
    await held;
    await route.continue();
  });
  await add(page, "15 slow lift");
  await expect(page.getByText("Saved AED 15 for slow lift, waiting to sync")).toBeVisible();
  release();
  await expect(row(page, "slow lift")).not.toContainText("Waiting to sync");
  expect(await onServer(page, "slow lift")).toEqual([1500]);
});

test("the country can be changed offline, on a travel day", async ({ page, context }) => {
  await context.setOffline(true);
  await page.getByRole("button", { name: "I'm in India" }).click();
  await add(page, "80 airport auto");
  await expect(row(page, "airport auto")).toContainText("₹80");
  await context.setOffline(false);
  await expect(row(page, "airport auto")).not.toContainText("Waiting to sync");
  await page.reload();
  await expect(page.getByRole("button", { name: "I'm in the UAE" })).toBeVisible();
});

test("signing out warns about unsynced changes, and clears this device", async ({ page }) => {
  await page.route("**/api/expenses", (route) => route.abort());
  await add(page, "16 unsent");
  await expect(row(page, "unsent")).toContainText("Waiting to sync");
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText("1 change has not synced yet.")).toBeVisible();
  await page.unroute("**/api/expenses");
  await page.getByRole("button", { name: "Sync first" }).click();
  await expect(page.getByText("Everything has synced.")).toBeVisible();
  expect(await onServer(page, "unsent")).toEqual([1600]);
  await page.getByRole("dialog").getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Passcode")).toBeVisible();
  const left = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const request = indexedDB.open("nobroke");
        request.onsuccess = () => {
          const count = request.result.transaction("items").objectStore("items").count();
          count.onsuccess = () => resolve(count.result);
        };
      }),
  );
  expect(left).toBe(0);
});

test("losing the session keeps unsent expenses for after sign-in", async ({ page, context }) => {
  await context.setOffline(true);
  await add(page, "17 kept safe");
  await expect(row(page, "kept safe")).toContainText("Waiting to sync");
  await context.clearCookies();
  await context.setOffline(false);
  await page.getByLabel("Passcode").fill("e2e-test-passcode");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(row(page, "kept safe")).toBeVisible();
  await expect(row(page, "kept safe")).not.toContainText("Waiting to sync");
  expect(await onServer(page, "kept safe")).toEqual([1700]);
});

test.describe("in Safari on an iPhone", () => {
  test.use({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Version/27.0 Mobile/15E148 Safari/604.1" });
  test("the install guide shows until dismissed", async ({ page }) => {
    await expect(page.getByRole("heading", { name: "Put NoBroke on your Home Screen" })).toBeVisible();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/guide.png` });
    await page.getByRole("button", { name: "Got it" }).click();
    await page.reload();
    await expect(page.getByLabel("Add an expense")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Put NoBroke on your Home Screen" })).toHaveCount(0);
  });
});

test("a refresh that was already on its way cannot undo a newer change", async ({ page }) => {
  await page.waitForLoadState("networkidle");
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/state", async (route) => {
    const old = await route.fetch();
    await held;
    await route.fulfill({ response: old });
  });
  const asked = page.waitForRequest("**/api/state");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await asked;
  await page.waitForTimeout(200);
  await page.getByRole("button", { name: "I'm in India" }).click();
  await add(page, "18 race");
  await expect(page.getByText("Saved ₹18 for race")).toBeVisible();
  release();
  await page.waitForTimeout(500);
  await expect(page.getByRole("button", { name: "I'm in the UAE" })).toBeVisible();
  await expect(row(page, "race")).toContainText("₹18");
});

test("coming back online during a failing save sends it again straight away", async ({ page }) => {
  await page.waitForLoadState("networkidle");
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let sends = 0;
  await page.route("**/api/expenses", async (route) => {
    sends += 1;
    if (sends > 1) return route.continue();
    await held;
    await route.abort();
  });
  const asked = page.waitForRequest("**/api/expenses");
  await add(page, "19 lift lobby");
  await asked;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.waitForTimeout(200);
  release();
  await expect.poll(() => onServer(page, "lift lobby")).toEqual([1900]);
  await expect(row(page, "lift lobby")).not.toContainText("Waiting to sync");
});

test("a second change made just as the first finishes sending is kept", async ({ page }) => {
  await page.waitForLoadState("networkidle");
  // Changes the country back at the moment the app checks whether the first change is still the newest.
  await page.evaluate(() => {
    const get = IDBObjectStore.prototype.get;
    let armed = true;
    IDBObjectStore.prototype.get = function (key) {
      const request = get.call(this, key) as IDBRequest<unknown>;
      if (armed && key === "waiting:settings") {
        armed = false;
        request.addEventListener("success", () => {
          [...document.querySelectorAll("button")].find((b) => b.textContent === "I'm in the UAE")?.click();
        });
      }
      return request;
    };
  });
  await page.getByRole("button", { name: "I'm in India" }).click();
  await expect(page.getByText("You're in the UAE")).toBeVisible();
  await expect
    .poll(async () => ((await (await page.request.get("/api/backup")).json()) as { settings: { spending: string } }).settings.spending)
    .toBe("AED");
  await page.reload();
  await expect(page.getByText("You're in the UAE")).toBeVisible();
});

/** Changes one straight on the server, as another device would. */
async function elsewhere(page: Page, note: string, change: object) {
  const { expenses } = (await (await page.request.get("/api/backup")).json()) as { expenses: { note: string; updatedAt: number }[] };
  const found = expenses.find((e) => e.note === note);
  if (!found) throw new Error(`${note} is not on the server.`);
  expect((await page.request.put("/api/expenses", { data: { ...found, ...change, updatedAt: found.updatedAt + 1 } })).ok()).toBe(true);
}

test("saving an old form keeps what another device changed", async ({ page }) => {
  await add(page, "40 stale shoes");
  await expect(page.getByText("Saved AED 40 for stale shoes")).toBeVisible();
  await row(page, "stale shoes").click();
  await elsewhere(page, "stale shoes", { amount: 40000 });
  await page.getByRole("dialog").getByLabel("What was it?").fill("stale running shoes");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  // The list shows it before it is sent. This message comes after.
  await expect(page.getByText("Changes saved")).toBeVisible();
  await expect(row(page, "stale running shoes")).toContainText("AED 400");
  expect(await onServer(page, "stale running shoes")).toEqual([40000]);

  await row(page, "stale running shoes").click();
  await elsewhere(page, "stale running shoes", { deleted: true });
  await page.getByRole("dialog").getByLabel("Amount").fill("41");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("deleted on another device");
  expect(await onServer(page, "stale running shoes")).toEqual([]);
});

test("a budget typed just before a refresh is kept", async ({ page }) => {
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByLabel("Monthly budget in rupees").fill("55000");
  await page.reload();
  await expect(page.getByLabel("Monthly budget in rupees")).toHaveValue("55000");
  await expect.poll(async () => ((await (await page.request.get("/api/backup")).json()) as { settings: { budget: unknown } }).settings.budget).toEqual({ amount: 5500000, currency: "INR" });
});
