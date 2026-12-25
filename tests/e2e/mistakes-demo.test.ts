import { expect, type Page, test } from "@playwright/test";

const add = async (page: Page, text: string) => {
  await page.getByLabel("Add an expense").fill(text);
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(page.getByText(/^Saved /)).toBeVisible();
};
const tab = (page: Page, name: string) => page.getByRole("link", { name, exact: true }).click();
const rows = (page: Page, name: string) => page.getByRole("main").getByRole("button", { name });
const sheet = (page: Page) => page.getByRole("dialog");
const press = (page: Page, name: string) => sheet(page).getByRole("button", { name, exact: true }).click();
const spent = (page: Page) => page.getByRole("main").getByText(/across \d+ entr/).innerText();

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Try it with sample data" }).click();
  await expect(page.getByRole("heading", { name: "Friday 18 December" })).toBeVisible();
});

test("a decimal comma is refused, not saved 100 times too big", async ({ page }) => {
  await page.getByRole("button", { name: "Open the full form" }).click();
  await sheet(page).getByLabel("Amount").fill("12,50");
  await press(page, "Save");
  await expect(sheet(page).getByRole("alert")).toHaveText("Use a dot for the decimals, such as 12.50.");
  await press(page, "Close");
  await tab(page, "Settings");
  await page.getByLabel("Monthly budget in dirhams").fill("12,50");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("Use a dot for the decimals, such as 12.50.");
});

test("dollars are not saved as dirhams", async ({ page }) => {
  await page.getByLabel("Add an expense").fill("$1,000.50 laptop");
  await expect(page.getByText("NoBroke only keeps rupees and dirhams.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save expense" })).toBeDisabled();
});

test("a purchase can only be refunded once, and takes its refund with it when deleted", async ({ page }) => {
  await tab(page, "Expenses");
  const before = await spent(page);
  await add(page, "80 jacket");
  await rows(page, "jacket").click();
  await press(page, "Money came back");
  await expect(sheet(page).getByLabel("Amount")).toHaveValue("80");
  await sheet(page).getByLabel("Amount").fill("90");
  await press(page, "Save");
  await expect(sheet(page).getByRole("alert")).toContainText("of it is left to come back");
  await sheet(page).getByLabel("Amount").fill("80");
  await press(page, "Save");
  await expect(rows(page, "jacket")).toHaveCount(2);

  await rows(page, "jacket").filter({ hasNotText: "refund" }).click();
  await press(page, "Money came back");
  await expect(sheet(page).getByLabel("Amount")).toHaveValue("");
  await sheet(page).getByLabel("Amount").fill("80");
  await press(page, "Save");
  await expect(sheet(page).getByRole("alert")).toHaveText("All of it has already come back.");
  await press(page, "Close");

  await rows(page, "jacket").filter({ hasNotText: "refund" }).click();
  await press(page, "Delete");
  await expect(page.getByText(/^Deleted, with the AED.80 that came back$/)).toBeVisible();
  await expect(rows(page, "jacket")).toHaveCount(0);
  expect(await spent(page)).toBe(before);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(rows(page, "jacket")).toHaveCount(2);
});

test("a payback in the full form settles the debt, and the expense says so", async ({ page }) => {
  await page.getByRole("button", { name: "Open the full form" }).click();
  await sheet(page).getByLabel("Amount").fill("90");
  await sheet(page).getByLabel("What was it?").fill("bowling");
  await sheet(page).getByText("Someone will pay me back").click();
  await sheet(page).getByLabel("How much?").fill("45");
  await sheet(page).getByLabel("Who?").fill("Omar");
  await press(page, "Save");
  const owed = page.locator("section", { has: page.getByRole("heading", { name: "Owed to you" }) });
  await expect(owed).toContainText("Omar");
  await expect(rows(page, "bowling").last()).toContainText("Omar owes you");

  await page.getByRole("button", { name: "Open the full form" }).click();
  await sheet(page).getByRole("radio", { name: "Paid me back" }).check();
  await sheet(page).getByLabel("Amount").fill("45");
  await sheet(page).getByLabel("Who paid you back?").fill("Omar");
  await expect(sheet(page).getByText("For bowling")).toBeVisible();
  await press(page, "Save");
  await expect(page.getByText("Saved the payback")).toBeVisible();
  await expect(owed.getByText("Omar")).toHaveCount(0);
  await expect(rows(page, "bowling").last()).toContainText("Omar paid you back");
});

test("something bought and returned today does not make today over", async ({ page }) => {
  const safe = page.getByRole("main").locator("section").first();
  const before = await safe.innerText();
  await add(page, "900 suitcase");
  await expect(safe).toContainText("Over for today");
  await add(page, "refund 400 suitcase");
  await page.getByRole("button", { name: "Open the full form" }).click();
  await sheet(page).getByRole("radio", { name: "Refund" }).check();
  await sheet(page).getByLabel("Amount").fill("500");
  await sheet(page).getByLabel("What was it?").fill("suitcase");
  await press(page, "Save");
  await expect(safe).toHaveText(before.replace(/\s+/g, " "), { useInnerText: true });
});

test("one verdict in both currencies after the rate changes", async ({ page }) => {
  await tab(page, "Settings");
  await page.getByRole("group", { name: "Budget currency" }).getByRole("radio", { name: "₹ Rupees" }).check();
  await page.getByLabel("Monthly budget in rupees").fill("60000");
  await page.keyboard.press("Enter");
  // Past expenses keep their old rate, so only the budget would shrink in dirhams.
  await page.getByLabel("Your own rate, in rupees per dirham").fill("200");
  await page.keyboard.press("Enter");
  await tab(page, "Home");
  for (const currency of ["₹", "AED"]) {
    await page.getByRole("group", { name: "Show totals in" }).getByRole("radio", { name: currency, exact: true }).check();
    await expect(page.getByRole("heading", { name: "Safe to spend today" })).toBeVisible();
  }
});

test("the budget is the same after switching its currency there and back", async ({ page }) => {
  await tab(page, "Settings");
  await page.getByRole("group", { name: "Budget currency" }).getByRole("radio", { name: "₹ Rupees" }).check();
  await page.getByLabel("Monthly budget in rupees").fill("1000");
  await page.keyboard.press("Enter");
  await page.getByRole("group", { name: "Budget currency" }).getByRole("radio", { name: "AED Dirhams" }).check();
  await expect(page.getByLabel("Monthly budget in dirhams")).not.toHaveValue("1000");
  await page.getByRole("group", { name: "Budget currency" }).getByRole("radio", { name: "₹ Rupees" }).check();
  await expect(page.getByLabel("Monthly budget in rupees")).toHaveValue("1000");
});

test("what is dated later this month is shown apart, the same everywhere", async ({ page }) => {
  await tab(page, "Expenses");
  const before = (await spent(page)).split(" across")[0] ?? "";
  await page.getByRole("button", { name: "Open the full form" }).click();
  await sheet(page).getByLabel("Amount").fill("500");
  await sheet(page).getByLabel("What was it?").fill("ticket");
  await sheet(page).getByLabel("Date").fill("2026-12-28");
  await press(page, "Save");
  await expect(rows(page, "ticket")).toBeVisible();
  const after = await spent(page);
  expect(after.split(" across")[0]).toBe(before);
  expect(after).toMatch(/and AED.500.*dated later/);
  await tab(page, "Home");
  const month = page.locator("section", { has: page.getByRole("heading", { name: "Spent this month" }) });
  await expect(month.locator(".figure")).toHaveText(before, { useInnerText: true });
  await expect(month).toContainText("more is dated later this month");
});

test("a double tap in an import answers one question, not two", async ({ page }) => {
  await tab(page, "Settings");
  await page.getByRole("button", { name: "Import a statement" }).click();
  await press(page, "Use a made-up statement");
  await sheet(page).getByRole("button", { name: /^Answer \d+ questions$/ }).click();
  await expect(sheet(page).getByRole("heading", { name: /^Question 1 of/ })).toBeVisible();
  const food = sheet(page).getByRole("button", { name: "Transport", exact: true });
  await food.click({ trial: true });
  const box = await food.boundingBox();
  if (!box) throw new Error("The button is not on the screen.");
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2, { delay: 20 });
  await expect(sheet(page).getByRole("heading", { name: /^Question 2 of/ })).toBeVisible();
  await page.waitForTimeout(700);
  await expect(sheet(page).getByRole("heading", { name: /^Question 2 of/ })).toBeVisible();
});

test("Back closes what is open and leaves the page behind it alone", async ({ page }) => {
  await tab(page, "Expenses");
  await page.getByRole("button", { name: "Open the full form" }).click();
  await sheet(page).getByLabel("Amount").fill("5");
  await page.goBack();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#expenses$/);
  await expect(page.getByRole("heading", { name: "December 2026" })).toBeVisible();

  await page.getByRole("button", { name: "See it Wrapped" }).click();
  await page.goBack();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#expenses$/);

  // Closed with the button, so Back should go to the page before, in one press.
  await page.getByRole("button", { name: "Open the full form" }).click();
  await press(page, "Close");
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Friday 18 December" })).toBeVisible();
});

test("a budget typed just before going back is kept", async ({ page }) => {
  await tab(page, "Expenses");
  await tab(page, "Settings");
  await page.getByLabel("Monthly budget in dirhams").fill("5500");
  await page.goBack();
  await expect(page.getByRole("heading", { name: "December 2026" })).toBeVisible();
  await tab(page, "Settings");
  await expect(page.getByLabel("Monthly budget in dirhams")).toHaveValue("5500");
});
