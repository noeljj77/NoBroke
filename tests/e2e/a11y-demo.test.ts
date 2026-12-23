import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

/** Everything WCAG 2.2 AA can check by machine. */
async function check(page: Page, where: string) {
  // Opening animations change colours for a moment.
  await page.waitForTimeout(700);
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
  const found = violations.flatMap(({ id, nodes }) => nodes.map((node) => `${id}: ${node.target.join(" ")} ${node.failureSummary?.split("\n")[1]?.trim() ?? ""}`));
  expect.soft(found, where).toEqual([]);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("accessible: signing in and every tab", async ({ page }) => {
  await check(page, "sign in");
  await page.getByRole("button", { name: "Try it with sample data" }).click();
  for (const name of ["Home", "Expenses", "Subscriptions", "Settings"]) {
    await page.getByRole("link", { name, exact: true }).click();
    await check(page, name);
  }
});

test("accessible: the forms", async ({ page }) => {
  await page.getByRole("button", { name: "Try it with sample data" }).click();
  await page.getByLabel("Add an expense").fill("45 aed careem yesterday");
  await check(page, "typing an expense");
  await page.getByRole("button", { name: "Open the full form" }).click();
  await check(page, "expense form");
  await page.getByRole("button", { name: "Close" }).click();

  await page.getByRole("link", { name: "Subscriptions" }).click();
  await page.getByRole("button", { name: "Add a subscription or bill" }).click();
  await check(page, "subscription form");
  await page.getByRole("button", { name: "Close" }).click();
});

test("accessible: importing a statement", async ({ page }) => {
  await page.getByRole("button", { name: "Try it with sample data" }).click();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Import a statement" }).click();
  await check(page, "import");
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Use a made-up statement" }).click();
  await check(page, "what is in the statement");
  await sheet.getByRole("button", { name: "Answer 5 questions" }).click();
  await check(page, "a question");
  await sheet.getByRole("button", { name: "Put the last 5 in Other" }).click();
  await check(page, "check before adding");
});

test("accessible: every part of Wrapped", async ({ page }) => {
  await page.getByRole("button", { name: "Try it with sample data" }).click();
  await page.getByRole("button", { name: "December so far" }).click();
  for (let part = 1; part <= 7; part++) {
    await check(page, `Wrapped ${part}`);
    await page.keyboard.press("ArrowRight");
  }
});

test("the keyboard alone can open, use and close a form, and comes back to where it was", async ({ page }) => {
  await page.getByRole("button", { name: "Try it with sample data" }).click();
  const open = page.getByRole("button", { name: "Open the full form" });
  await open.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Add expense" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(open).toBeFocused();
});
