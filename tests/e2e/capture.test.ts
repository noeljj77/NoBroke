import { expect, type Page, test } from "@playwright/test";
import { onServer, openSignedIn, row } from "./signed-in.ts";

// Every name and number here is made up.
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
};
const card = (page: Page, name: string) => page.getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });
const review = (page: Page) => page.getByRole("heading", { name: /to review$/ });

let reference = 100_000_000_000;
function debit(amount: string, shop: string, kind = "P2M") {
  const [year = "", month, day] = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(new Date()).split("-");
  reference += 1;
  return `INR ${amount} debited\nA/c no. XX0000\n${day}-${month}-${year.slice(2)}, 00:00:01\nUPI/${kind}/${reference}/${shop}\nNot you? SMS BLOCKUPI Cust ID to 900000000000\nAxis Bank`;
}

/** Sends payments the way the iPhone's shortcuts do: with the key and no cookies. */
async function pay(page: Page, ...payments: object[]) {
  const { key } = (await (await page.request.post("/api/capture-key")).json()) as { key: string };
  for (const data of payments) {
    const reply = await fetch("http://localhost:4180/api/capture", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify(data),
    });
    expect(await reply.text()).toContain("ready to review");
  }
  await page.reload();
  await expect(review(page)).toBeVisible();
}

test.beforeEach(({ page }) => openSignedIn(page));

test("setting it up gives a key that works, and it can be turned off", async ({ page }) => {
  await page.getByRole("link", { name: "Settings" }).click();
  const made = page.waitForResponse((r) => r.url().endsWith("/api/capture-key") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Set it up" }).click();
  const { key } = (await (await made).json()) as { key: string };
  const guide = page.getByRole("dialog");
  await expect(guide.getByText("http://localhost:4180/api/capture")).toBeVisible();
  await expect(guide.getByText(key)).toHaveCount(0);
  await guide.getByRole("button", { name: "Copy key" }).click();
  await expect(guide.getByText("Copied")).toBeVisible();
  await shot(page, "setup-upi");
  await guide.getByRole("radio", { name: "Apple Pay" }).check();
  await expect(guide.getByText("Subtitle")).toBeVisible();
  await shot(page, "setup-wallet");

  const send = () =>
    fetch("http://localhost:4180/api/capture", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ text: "test" }),
    });
  expect((await send()).status).toBe(200);
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.getByText(/^Last received .*: a test, and it worked\.$/)).toBeVisible();
  await page.getByRole("button", { name: "Turn it off" }).click();
  await expect(page.getByRole("button", { name: "Set it up" })).toBeVisible();
  expect((await send()).status).toBe(401);
});

test("a payment is added with a category, undone, then added again", async ({ page }) => {
  await pay(page, { text: debit("33.00", "SAMPLE TRADERS") });
  const item = card(page, "Sample Traders");
  await expect(item).toContainText("₹33");
  await expect(item.getByRole("button", { name: "Add" })).toBeDisabled();
  await item.getByLabel("Category for Sample Traders").selectOption("Food");
  await item.getByRole("button", { name: "Add" }).click();
  await expect(item).toHaveCount(0);
  await expect.poll(() => onServer(page, "Sample Traders")).toEqual([3300]);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(item).toBeVisible();
  await item.getByLabel("Category for Sample Traders").selectOption("Food");
  await item.getByRole("button", { name: "Add" }).click();
  await expect(item).toHaveCount(0);
  // This only shows once the payment is stored on the device.
  await expect(page.getByText("Added Sample Traders")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Add an expense")).toBeVisible();
  await expect(item).toHaveCount(0);
  await expect.poll(() => onServer(page, "Sample Traders")).toEqual([3300]);

  // The next payment there already knows the answer.
  await pay(page, { text: debit("34.00", "SAMPLE TRADERS") });
  await expect(item.getByLabel("Category for Sample Traders")).toHaveValue("Food");
  await item.getByRole("button", { name: "Add" }).click();
  await expect(item).toHaveCount(0);
});

test("a person is asked about, and can be a friend or not spending", async ({ page }) => {
  await pay(page, { text: debit("450.00", "MR A SAMPLE", "P2A") }, { text: debit("900.00", "OWN ACCOUNT", "P2A") });
  const friend = card(page, "Mr A Sample");
  await expect(friend).toContainText("This went to a person.");
  await shot(page, "review");
  await friend.getByRole("button", { name: "For a friend" }).click();
  const form = page.getByRole("dialog");
  await expect(form.getByLabel("How much?")).toHaveValue("450");
  await form.getByLabel("Who?").fill("Sample");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(friend).toHaveCount(0);
  await expect.poll(() => onServer(page, "Mr A Sample")).toEqual([45000]);

  const own = card(page, "Own Account");
  await own.getByRole("button", { name: "Not spending" }).click();
  await expect(own).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(own).toBeVisible();
  await own.getByRole("button", { name: "Not spending" }).click();
  await expect(page.getByText("Skipped, not counted as spending")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Add an expense")).toBeVisible();
  await expect(own).toHaveCount(0);
  await expect.poll(() => onServer(page, "Own Account")).toEqual([]);
});

test("warns when it was already typed in", async ({ page }) => {
  await page.getByLabel("Add an expense").fill("37 noodles");
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(page.getByText("Saved AED 37 for noodles")).toBeVisible();
  await pay(page, { shop: "Noodle Example", amount: "AED 37.00" });
  const item = card(page, "Noodle Example");
  await expect(item).toContainText("You already have noodles for the same amount that day.");
  await item.getByRole("button", { name: "Same one, skip it" }).click();
  await expect(item).toHaveCount(0);
});

test("warns when it is a subscription that logs itself", async ({ page }) => {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(new Date());
  const next = new Date(Date.parse(today) + 2 * 86_400_000).toISOString().slice(0, 10);
  const saved = await page.request.put("/api/subscriptions", {
    data: {
      id: "sample-stream-1", kind: "subscription", name: "Sample Stream", amount: 4100, currency: "AED", category: "Subscriptions", cycle: "monthly",
      nextRenewal: next, anchorDay: Number(next.slice(8)), trial: false, cancelBy: null, cancelUrl: null, cancelledOn: null, updatedAt: Date.now(), deleted: false,
    },
  });
  expect(saved.ok()).toBe(true);
  await pay(page, { shop: "Stream Example", amount: "AED 41.00" });
  const item = card(page, "Stream Example");
  await expect(item).toContainText("NoBroke will log Sample Stream by itself");
  await item.getByRole("button", { name: "Same one, skip it" }).click();
  await expect(item).toHaveCount(0);
});

test("a deleted payment stays gone, and reviewing works offline", async ({ page, context }) => {
  await pay(page, { shop: "Tunnel Kiosk", amount: "AED 6.00" });
  const item = card(page, "Tunnel Kiosk");
  await expect(item).toBeVisible();
  await context.setOffline(true);
  await item.getByLabel("Category for Tunnel Kiosk").selectOption("Food");
  await item.getByRole("button", { name: "Add" }).click();
  await expect(row(page, "Tunnel Kiosk")).toContainText("Waiting to sync");
  await context.setOffline(false);
  await expect(row(page, "Tunnel Kiosk")).not.toContainText("Waiting to sync");
  await expect.poll(() => onServer(page, "Tunnel Kiosk")).toEqual([600]);

  await row(page, "Tunnel Kiosk").click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Deleted", { exact: true })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.reload();
  await expect(page.getByLabel("Add an expense")).toBeVisible();
  await expect(item).toHaveCount(0);
});

test("opens on data saved before payments existed", async ({ page }) => {
  await page.waitForLoadState("networkidle");
  const changed = await page.evaluate(async () => {
    const wait = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(new Error("IndexedDB failed"));
      });
    const [info] = await indexedDB.databases();
    const db = await wait(indexedDB.open(info?.name ?? ""));
    const store = db.transaction(db.objectStoreNames[0] ?? "", "readwrite").objectStore(db.objectStoreNames[0] ?? "");
    const saved = (await wait(store.get("snapshot"))) as Record<string, unknown>;
    delete saved.captures;
    await wait(store.put(saved, "snapshot"));
    db.close();
    return "settings" in saved;
  });
  expect(changed).toBe(true);
  // With no answer from the server, only the old data is there to open.
  await page.route("**/api/state", (route) => route.abort());
  await page.reload();
  await expect(page.getByLabel("Add an expense")).toBeVisible();
});
