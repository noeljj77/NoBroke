import { expect, type Page, test } from "@playwright/test";
import { onServer, openSignedIn, row } from "./signed-in.ts";

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
};
/** A date some days from today, in the UAE. */
const inDays = (days: number) => {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(new Date());
  return new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10);
};
const open = (page: Page) => page.getByRole("link", { name: "Subscriptions", exact: true }).click();
const form = (page: Page) => page.getByRole("dialog");

async function fill(page: Page, name: string, price: string, date: string, dateLabel = "Next charge") {
  await page.getByRole("button", { name: "Add a subscription or bill" }).click();
  await form(page).getByLabel("Name").fill(name);
  await form(page).getByLabel("Price").fill(price);
  await form(page).getByLabel(dateLabel).fill(date);
}
const save = (page: Page) => form(page).getByRole("button", { name: "Save" }).click();

test.beforeEach(async ({ page }) => {
  await openSignedIn(page);
  await open(page);
});

test("one that is due today is logged once, however often the app is opened", async ({ page }) => {
  await fill(page, "Gym example", "91", inDays(0));
  await save(page);
  await expect(page.getByText("Saved Gym example")).toBeVisible();
  await page.getByRole("link", { name: "Expenses", exact: true }).click();
  await expect(row(page, "Gym example")).toContainText("AED 91");
  await page.reload();
  await expect(row(page, "Gym example")).toBeVisible();
  await page.reload();
  await expect(row(page, "Gym example")).toBeVisible();
  expect(await onServer(page, "Gym example")).toEqual([9100]);
});

test("the form refuses a past date and a bad link", async ({ page }) => {
  await fill(page, "Refused example", "10", inDays(-1));
  await save(page);
  await expect(form(page).getByRole("alert")).toContainText("can't be in the past");
  await form(page).getByLabel("Next charge").fill(inDays(5));
  await form(page).getByLabel("Link to cancel it").fill("javascript:alert(1)");
  await save(page);
  await expect(form(page).getByRole("alert")).toContainText("link doesn't look right");
  await form(page).getByLabel("Link to cancel it").fill("example.com/cancel");
  await save(page);
  await expect(form(page)).toHaveCount(0);
  await row(page, "Refused example").click();
  await expect(form(page).getByRole("link", { name: "Go to cancel page" })).toHaveAttribute("href", "https://example.com/cancel");
  await expect(form(page).getByText("It doesn't cancel with the company")).toBeVisible();
  await page.waitForTimeout(300);
  await shot(page, "subscription-form");
});

test("a trial about to end stands out, and can be cancelled, undone and started again", async ({ page }) => {
  await page.getByRole("button", { name: "Add a subscription or bill" }).click();
  await form(page).getByText("It's a free trial for now").click();
  await form(page).getByLabel("Name").fill("Trial example");
  await form(page).getByLabel("Price").fill("22");
  await form(page).getByLabel("Trial ends").fill(inDays(3));
  await save(page);
  const notice = page.getByRole("region", { name: "Trial example needs a decision" });
  await expect(notice).toContainText("Trial example ends in 3 days");
  await shot(page, "subscriptions");
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "I cancelled it" }).click();
  await expect(notice).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "I cancelled it" }).click();
  await expect(notice).toHaveCount(0);

  await open(page);
  await expect(row(page, "Trial example")).toContainText("Cancelled");
  // The message about it can sit on top of the row until it goes.
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0, { timeout: 10_000 });
  await row(page, "Trial example").click();
  await form(page).getByRole("button", { name: "Start again" }).click();
  await expect(form(page)).toHaveCount(0);
  await expect(row(page, "Trial example")).toContainText("In 3 days");
  await expect(notice).toHaveCount(0);
});

test("one added and changed offline syncs, and can be deleted", async ({ page, context }) => {
  await page.waitForLoadState("networkidle");
  await context.setOffline(true);
  await fill(page, "Offline example", "17", inDays(9));
  await save(page);
  await expect(row(page, "Offline example")).toContainText("Waiting to sync");
  await row(page, "Offline example").click();
  await form(page).getByLabel("Price").fill("18");
  await save(page);
  await expect(row(page, "Offline example")).toContainText("AED 18");
  await context.setOffline(false);
  await expect(row(page, "Offline example")).not.toContainText("Waiting to sync");
  await page.reload();
  await expect(row(page, "Offline example")).toContainText("AED 18");
  await row(page, "Offline example").click();
  await form(page).getByRole("button", { name: "Delete" }).click();
  await expect(row(page, "Offline example")).toHaveCount(0);
  await expect(page.getByText("Deleted Offline example")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Subscriptions", level: 1 })).toBeVisible();
  await expect(row(page, "Offline example")).toHaveCount(0);
});

test("on an iPhone, reminders ask for the Home Screen first", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (iPhone; CPU iPhone OS 27_3 like Mac OS X) AppleWebKit/605.1.15" });
    Reflect.deleteProperty(window, "PushManager");
  });
  await page.reload();
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(page.getByText("Add NoBroke to your Home Screen and open it from there.")).toBeVisible();
  await expect(page.getByRole("switch", { name: "Remind me before charges" })).toHaveCount(0);
});

test("a press still counts when syncing finishes under it", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route("**/api/subscriptions", async (route) => {
    await held;
    await route.continue();
  });
  await fill(page, "Press example", "12", inDays(9));
  await save(page);
  const pressed = row(page, "Press example");
  await expect(pressed).toContainText("Waiting to sync");
  await pressed.scrollIntoViewIfNeeded();
  // The very words that are about to go.
  const at = await pressed.evaluate((button) => {
    const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      if (!walker.currentNode.textContent?.includes("Waiting to sync")) continue;
      const range = document.createRange();
      range.selectNodeContents(walker.currentNode);
      const box = range.getClientRects()[0];
      if (box) return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    }
    throw new Error("The words are not there.");
  });
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  release();
  await expect(pressed).not.toContainText("Waiting to sync");
  await page.mouse.up();
  await expect(form(page)).toBeVisible();
});
