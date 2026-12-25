import { expect, type Page, test } from "@playwright/test";

const add = async (page: Page, text: string) => {
  await page.getByLabel("Add an expense").fill(text);
  await page.getByRole("button", { name: "Save expense" }).click();
};
const tab = (page: Page, name: string) => page.getByRole("navigation").getByRole("link", { name }).click();
const row = (page: Page, name: string) => page.getByRole("main").getByRole("button", { name }).first();

test("set up, then add, correct, edit, delete and undo", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()));

  await test.step("sign in", async () => {
    await page.goto("/");
    await page.getByLabel("Passcode").fill("not-the-passcode");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toHaveText("That passcode is not right.");
    await page.getByLabel("Passcode").fill("e2e-test-passcode");
    await page.getByRole("button", { name: "Sign in" }).click();
  });

  await test.step("answer the setup questions", async () => {
    await page.getByLabel("Your name").fill("Test");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("button", { name: "Yes, rupees and dirhams" }).click();
    await page.getByRole("button", { name: "Next" }).click();
    // The phone's Back goes one question back, and keeps what was answered.
    await page.goBack();
    await expect(page.getByRole("heading", { name: "Do you spend in more than one currency?" })).toBeVisible();
    await page.goBack();
    await expect(page.getByLabel("Your name")).toHaveValue("Test");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("button", { name: "₹ Rupees" }).click();
    await expect(page.getByText("AED 45 shows as about ₹1,125.")).toBeVisible();
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("button", { name: "UAE" }).click();
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByLabel("Monthly budget in rupees").fill("310000");
    await page.getByRole("button", { name: "Finish" }).click();
    await expect(page.getByRole("heading", { name: "Want to start with your past spending?" })).toBeVisible();
    await page.getByRole("button", { name: "Import a statement" }).click();
    await expect(page.getByRole("dialog", { name: "Import a statement" }).getByText("Choose a file")).toBeVisible();
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("heading", { name: "Safe to spend today" })).toBeVisible();
  });

  await test.step("add an expense and undo it", async () => {
    await add(page, "18 shawarma");
    await expect(row(page, "shawarma")).toContainText("AED 18");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(row(page, "shawarma")).toHaveCount(0);
  });

  await test.step("correct a category once, and have it remembered", async () => {
    await page.getByLabel("Add an expense").fill("30 zumba");
    await expect(page.getByLabel("Category")).toHaveValue("Other");
    await page.getByLabel("Category").selectOption("Health");
    await page.getByRole("button", { name: "Save expense" }).click();
    await expect(row(page, "zumba")).toContainText("Health");
    await expect(page.getByText("Saved AED 30 for zumba")).toBeVisible();
    await page.reload();
    await page.getByLabel("Add an expense").fill("35 zumba");
    await expect(page.getByLabel("Category")).toHaveValue("Health");
    await page.getByLabel("Add an expense").fill("");
  });

  await test.step("edit it", async () => {
    await row(page, "zumba").click();
    const sheet = page.getByRole("dialog");
    await sheet.getByLabel("Amount").fill("42.50");
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(sheet).toBeHidden();
    await expect(row(page, "zumba")).toContainText("AED 42.50");
  });

  await test.step("pay for a friend, and get paid back", async () => {
    await page.getByRole("button", { name: "Open the full form" }).click();
    const sheet = page.getByRole("dialog");
    await sheet.getByLabel("Amount").fill("100");
    await sheet.getByLabel("What was it?").fill("pizza");
    await sheet.getByText("Someone will pay me back").click();
    await sheet.getByLabel("How much?").fill("60");
    await sheet.getByLabel("Who?").fill("Asha");
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(sheet).toBeHidden();
    const owed = page.locator("section", { has: page.getByRole("heading", { name: "Owed to you" }) });
    await expect(owed).toContainText("AED 60");
    await add(page, "Asha paid me back 25");
    await expect(owed).toContainText("AED 35");
  });

  await test.step("delete it and bring it back", async () => {
    await tab(page, "Expenses");
    await row(page, "zumba").click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await expect(row(page, "zumba")).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(row(page, "zumba")).toBeVisible();
    await page.reload();
    await expect(row(page, "zumba")).toContainText("AED 42.50");
  });

  await test.step("flip totals and change country", async () => {
    await tab(page, "Home");
    await page.getByRole("radio", { name: "AED", exact: true }).check();
    await expect(page.getByRole("main").locator(".figure").first()).toContainText("AED");
    await page.getByRole("button", { name: "I'm in India" }).click();
    await add(page, "80 auto");
    await expect(row(page, "auto")).toContainText("₹80");
  });

  await test.step("type the next one while a slow save finishes, and keep the text if a save fails", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/expenses", async (route) => {
      await held;
      await route.continue();
    });
    await add(page, "40 dosa");
    await page.getByLabel("Add an expense").fill("15 chai");
    release();
    await expect(page.getByText("Saved ₹40 for dosa")).toBeVisible();
    await expect(page.getByLabel("Add an expense")).toHaveValue("15 chai");
    await page.unroute("**/api/expenses");

    await page.route("**/api/expenses", (route) => route.fulfill({ status: 400, json: { error: "Try again soon." } }));
    await page.getByRole("button", { name: "Save expense" }).click();
    await expect(page.getByText("Try again soon.")).toBeVisible();
    await expect(page.getByLabel("Add an expense")).toHaveValue("15 chai");
    await expect(row(page, "chai")).toHaveCount(0);
    await page.unroute("**/api/expenses");
    await page.getByLabel("Add an expense").fill("");
  });

  await test.step("save a backup and bring it in", async () => {
    await tab(page, "Settings");
    const backup = await page.request.get("/api/backup");
    const file = { name: "backup.json", mimeType: "application/json", buffer: await backup.body() };
    await page.getByLabel("Bring in a backup").setInputFiles(file);
    await expect(page.getByText("Everything in that backup is already here")).toBeVisible();
    await page.getByLabel("Bring in a backup").setInputFiles({ ...file, buffer: Buffer.from("{}") });
    await expect(page.getByText("That is not a NoBroke backup.")).toBeVisible();
  });

  await test.step("sign out", async () => {
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByLabel("Passcode")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Passcode")).toBeVisible();
  });

  // The browser logs the refused passcode and the signed-out checks, and the save made to fail. Nothing else may go wrong.
  expect(problems.filter((text) => !/\b(401|400)\b/.test(text))).toEqual([]);
});
