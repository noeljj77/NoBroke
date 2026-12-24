import { expect, test } from "@playwright/test";

for (const [name, size] of [
  ["phone", { width: 393, height: 852 }],
  ["small phone", { width: 320, height: 568 }],
  ["desktop", { width: 1440, height: 900 }],
] as const) {
  test(`the demo imports a made-up statement: ${name}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto("/");
    const calls: string[] = [];
    await page.getByRole("button", { name: "Try it with sample data" }).click();
    await expect(page.getByRole("heading", { name: "Friday 18 December" })).toBeVisible();
    page.on("request", (request) => request.url().includes("/api/") && calls.push(request.url()));
    const sheet = page.getByRole("dialog");
    let shots = 0;
    const look = async () => {
      await page.waitForTimeout(250);
      shots += 1;
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/import-${name}-${shots}.png` });
      const report = await sheet.evaluate((dialog) => ({
        extra: dialog.scrollWidth - dialog.clientWidth,
        small: [...dialog.querySelectorAll("button, select, summary, input:not([type=file], [type=radio], [role=switch])")]
          .map((el) => ({ box: el.getBoundingClientRect(), text: el.getAttribute("aria-label") ?? el.textContent }))
          .filter(({ box }) => box.width > 0 && (box.height < 43.5 || box.width < 43.5))
          .map(({ text }) => text),
      }));
      expect(report).toEqual({ extra: 0, small: [] });
    };

    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("button", { name: "Import a statement" }).click();
    await look();
    await sheet.getByRole("button", { name: "Use a made-up statement" }).click();
    await expect(sheet.getByText("18 new payments")).toBeVisible();
    await sheet.getByText("1 payment already in NoBroke").click();
    await look();
    await sheet.getByRole("button", { name: "Answer 5 questions" }).click();
    await expect(sheet.getByRole("heading", { name: "What did you pay Meera Homes for?" })).toBeFocused();
    await look();
    await sheet.getByText("Rename it, or say it was for a friend").click();
    await sheet.getByText("Someone still has to pay me back").click();
    await look();
    await sheet.getByRole("group", { name: "Category" }).getByRole("button", { name: "Bills" }).click();
    await sheet.getByRole("button", { name: "Put the last 4 in Other" }).click();
    await look();
    await sheet.getByRole("button", { name: "Add 18" }).click();
    await expect(page.getByText("Added 18 expenses")).toBeVisible();
    await page.getByRole("link", { name: "Expenses" }).click();
    await page.getByRole("button", { name: "Month before" }).click();
    await page.getByRole("button", { name: "Month before" }).click();
    await expect(page.getByRole("heading", { name: "October 2026" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("button", { name: "Hilltop Mess" }).first()).toContainText("Food");
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/import-${name}-done.png` });
    expect(calls).toEqual([]);
  });
}

test("a month with nothing in it offers to import a statement", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Try it with sample data" }).click();
  await page.getByRole("link", { name: "Expenses", exact: true }).click();
  for (let i = 0; i < 6; i++) await page.getByRole("button", { name: "Month before" }).click();
  await expect(page.getByText("Nothing logged this month.")).toBeVisible();
  await page.getByRole("button", { name: "Import a statement" }).click();
  await expect(page.getByRole("dialog").getByLabel("Choose a file")).toBeAttached();
});
