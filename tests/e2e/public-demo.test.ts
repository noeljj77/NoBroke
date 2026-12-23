import { expect, test } from "@playwright/test";

test.use({ baseURL: "http://localhost:4181", serviceWorkers: "allow" });

test("the public demo opens straight away, asks no server for anything, and starts again", async ({ page }) => {
  const problems: string[] = [];
  const asked: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
  page.on("request", (request) => {
    const { origin, pathname } = new URL(request.url());
    if (request.method() !== "GET" || origin !== "http://localhost:4181" || !/^\/($|assets\/|[\w-]+\.(svg|png|webmanifest)$)/.test(pathname)) asked.push(request.url());
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Safe to spend today" })).toBeVisible();
  await expect(page.getByLabel("Passcode")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Run your own copy" })).toHaveAttribute("href", "https://github.com/noeljj77/NoBroke");

  await page.getByLabel("Add an expense").fill("18 falafel");
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(page.getByRole("main").getByRole("button", { name: "falafel" }).first()).toBeVisible();
  await page.getByRole("link", { name: "Settings" }).click();
  // A PDF has to work here too, under the same security rules.
  await page.getByRole("button", { name: "Import a statement" }).click();
  await page.getByLabel("Choose a file").setInputFiles("tests/files/made-up-statement.pdf");
  await page.getByLabel("Statement password").fill("SAMP0111");
  await page.getByRole("button", { name: "Open it" }).click();
  await expect(page.getByText("59 new payments")).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: "Start again" }).click();
  await expect(page.getByRole("heading", { name: "Safe to spend today" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("button", { name: "falafel" })).toHaveCount(0);
  expect(await page.evaluate(async () => [(await navigator.serviceWorker.getRegistrations()).length, (await indexedDB.databases()).length])).toEqual([0, 0]);
  expect(asked).toEqual([]);
  expect(problems).toEqual([]);
});

test("the public demo cannot be framed, and answers nothing at the server's addresses", async ({ request }) => {
  const page = await request.get("/");
  expect(page.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  for (const path of ["/api/state", "/api/session"]) expect((await request.get(path)).status()).toBe(404);
});
