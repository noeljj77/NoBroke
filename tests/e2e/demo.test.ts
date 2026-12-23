import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Try it with sample data" }).click();
  await expect(page.getByRole("heading", { name: "Friday 18 December" })).toBeVisible();
});

test("the demo never touches the API", async ({ page }) => {
  const calls: string[] = [];
  page.on("request", (request) => request.url().includes("/api/") && calls.push(request.url()));
  await page.getByLabel("Add an expense").fill("18 shawarma");
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(page.getByText("Saved AED 18 for shawarma")).toBeVisible();
  await page.getByRole("link", { name: "Expenses" }).click();
  await page.getByRole("button", { name: "Month before" }).click();
  await expect(page.getByRole("heading", { name: "November 2026" })).toBeVisible();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Save a backup or spreadsheet" }).click();
  await expect(page.getByText("entries are ready")).toBeVisible();
  expect(calls).toEqual([]);
});

test("a usual expense takes one tap, and a big one can be spread", async ({ page }) => {
  await page.getByRole("group", { name: "Add a usual expense" }).getByRole("button", { name: "karak" }).click();
  await expect(page.getByText("Saved AED 2 for karak")).toBeVisible();
  await page.getByLabel("Add an expense").fill("900 suitcase");
  await page.getByRole("button", { name: "Save expense" }).click();
  await page.getByRole("button", { name: "Spread over month" }).click();
  await expect(page.getByRole("main").getByRole("button", { name: "suitcase" }).first()).toContainText("spread over the month");
});

test("search covers every month", async ({ page }) => {
  await page.getByRole("link", { name: "Expenses" }).click();
  await page.getByLabel("Search all expenses").fill("running");
  await expect(page.getByRole("button", { name: "Running shoes" })).toBeVisible();
});

test("one currency hides everything about two", async ({ page }) => {
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByText("I spend in rupees and dirhams").click();
  await page.getByRole("link", { name: "Home" }).click();
  await expect(page.getByRole("button", { name: /I'm in/ })).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Show totals in" })).toHaveCount(0);
});

for (const [name, size] of [
  ["phone", { width: 393, height: 852 }],
  ["small phone", { width: 320, height: 568 }],
  ["desktop", { width: 1440, height: 900 }],
] as const) {
  test(`nothing spills sideways or is too small to tap: ${name}`, async ({ page }) => {
    await page.setViewportSize(size);
    for (const link of ["Home", "Expenses", "Subscriptions", "Settings"]) {
      await page.getByRole("link", { name: link, exact: true }).click();
      await page.waitForTimeout(150);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${link}.png`, fullPage: true });
      const report = await page.evaluate(() => {
        const small = [...document.querySelectorAll("button, select, input, a")]
          .filter((el) => !el.closest('[aria-label="Spending each day"]') && !el.closest("p") && el.getAttribute("role") !== "switch")
          .map((el) => ({ box: el.getBoundingClientRect(), text: el.getAttribute("aria-label") ?? el.textContent }))
          .filter(({ box }) => box.width > 0 && (box.height < 43.5 || box.width < 43.5))
          .map(({ box, text }) => `${text}: ${Math.round(box.width)}x${Math.round(box.height)}`);
        return { small, extra: document.documentElement.scrollWidth - window.innerWidth };
      });
      expect(report).toEqual({ small: [], extra: expect.any(Number) });
      expect(report.extra).toBeLessThanOrEqual(0);
    }
  });
}

test("the form sheet", async ({ page }) => {
  await page.getByLabel("Add an expense").fill("2 coffee 30");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/typing.png` });
  await page.getByRole("button", { name: "Open the full form" }).click();
  await expect(page.getByRole("dialog").getByLabel("Amount")).toHaveValue("30");
  await page.waitForTimeout(300);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/form.png` });
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
