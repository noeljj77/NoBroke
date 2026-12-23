import { expect, type Page } from "@playwright/test";

/** Signs in and sets up through the API, then opens the app. */
export async function openSignedIn(page: Page) {
  expect((await page.request.post("/api/session", { data: { passcode: "e2e-test-passcode" } })).ok()).toBe(true);
  const settings = {
    name: "Test",
    twoCurrencies: true,
    home: "INR",
    spending: "AED",
    budget: null,
    ownRate: null,
    timeZone: "Asia/Dubai",
    lastBackup: null,
  };
  expect((await page.request.put("/api/settings", { data: settings })).ok()).toBe(true);
  await page.goto("/");
  await expect(page.getByLabel("Add an expense")).toBeVisible();
}

export const add = async (page: Page, text: string) => {
  await page.getByLabel("Add an expense").fill(text);
  await page.getByRole("button", { name: "Save expense" }).click();
};
export const row = (page: Page, name: string) => page.getByRole("main").getByRole("button", { name }).first();

/** How many the server has, and what they say. */
export async function onServer(page: Page, note: string) {
  const { expenses } = (await (await page.request.get("/api/backup")).json()) as {
    expenses: { note: string; amount: number }[];
  };
  return expenses.filter((e) => e.note === note).map((e) => e.amount);
}
