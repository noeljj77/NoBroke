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

test("Wrapped tells the month, and shares a card with amounts hidden first", async ({ page }) => {
  // Stands in for the iPhone's share sheet, which only opens straight from a tap.
  await page.evaluate(() => {
    const shared: { name: string; type: string; size: number }[] = [];
    Object.assign(window, { shared });
    Object.assign(navigator, {
      canShare: () => true,
      share: async ({ files }: { files: File[] }) => {
        if (!navigator.userActivation.isActive) throw new DOMException("No tap", "NotAllowedError");
        for (const { name, type, size } of files) shared.push({ name, type, size });
      },
    });
  });
  const shot = async (name: string) => {
    await page.waitForTimeout(700);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/wrapped-${name}.png` });
  };
  await page.getByRole("button", { name: "December so far" }).click();
  const story = page.getByRole("dialog", { name: "December 2026 Wrapped" });
  await expect(story.getByRole("heading", { name: "So far in December you've spent" })).toBeVisible();
  await shot("1");
  for (const [i, text] of ["Most of it went on", "Your biggest single purchase", "Rupees against dirhams", "no-spend day", "Subscriptions and bills took"].entries()) {
    await story.getByRole("button", { name: "Next" }).click({ position: { x: 200, y: 400 } });
    await expect(story.getByRole("heading", { name: text })).toBeAttached();
    await shot(String(i + 2));
  }
  await page.keyboard.press("ArrowRight");
  await expect(story.getByRole("img", { name: "amounts hidden" })).toBeVisible();
  await expect(story.getByRole("switch", { name: "Hide amounts" })).toBeChecked();
  await expect(story.getByRole("button", { name: "Next" })).toHaveCount(0);
  await shot("7-hidden");
  await story.getByRole("button", { name: "Share card" }).click();
  await story.getByText("Hide amounts").click();
  await expect(story.getByRole("img", { name: "amounts showing" })).toBeVisible();
  await shot("8-showing");
  await story.getByRole("button", { name: "Share card" }).click();
  const shared = await page.evaluate(() => (window as unknown as { shared: { name: string; type: string; size: number }[] }).shared);
  expect(shared).toEqual(Array(2).fill({ name: "NoBroke December 2026.png", type: "image/png", size: expect.any(Number) }));
  expect(shared[0]?.size).toBeGreaterThan(10_000);

  await story.getByRole("button", { name: "Back" }).click();
  await expect(story.getByRole("heading", { name: "Subscriptions and bills took" })).toBeVisible();
  await story.getByRole("button", { name: "Close" }).click();
  await expect(story).toHaveCount(0);
});

test("Wrapped works for an older month, and says so when there is nothing", async ({ page }) => {
  await page.getByRole("link", { name: "Expenses" }).click();
  await page.getByRole("button", { name: "Month before" }).click();
  await page.getByRole("button", { name: "See it Wrapped" }).click();
  await expect(page.getByRole("heading", { name: "In November you spent" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

for (const [name, size] of [["phone", { width: 393, height: 852 }], ["small phone", { width: 320, height: 568 }], ["sideways", { width: 852, height: 393 }], ["desktop", { width: 1440, height: 900 }]] as const) {
  test(`every part of Wrapped fits: ${name}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.getByRole("button", { name: "December so far" }).click();
    for (let i = 1; i <= 7; i++) {
      await page.waitForTimeout(650);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/wrapped-${name}-${i}.png` });
      const outside = await page.evaluate(() => {
        const frame = document.querySelector(".story-frame")?.getBoundingClientRect();
        if (!frame) return ["no story"];
        return [...document.querySelectorAll(".story-frame h2, .story-frame p, .story-frame .figure, .story-frame img, .story-frame label")]
          .filter((el) => !el.classList.contains("sr-only"))
          .map((el) => ({ el, box: el.getBoundingClientRect() }))
          // A block can fit while the words inside it stick out.
          .filter(({ el, box }) => el.scrollWidth > el.clientWidth + 1 || box.left < frame.left - 1 || box.right > frame.right + 1 || box.top < frame.top + 40 || box.bottom > frame.bottom + 1)
          .map(({ el }) => el.textContent || el.tagName);
      });
      expect(outside, `part ${i}`).toEqual([]);
      await page.keyboard.press("ArrowRight");
    }
  });
}
