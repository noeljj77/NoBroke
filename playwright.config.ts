import { defineConfig } from "@playwright/test";

const phone = { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30_000,
  forbidOnly: Boolean(process.env.CI),
  // More browsers than this at once starve each other, and tests fail for no real reason.
  workers: process.env.CI ? 2 : 4,
  reporter: "list",
  use: { actionTimeout: 5000, baseURL: "http://localhost:4180", browserName: "webkit", trace: "retain-on-failure", ...phone },
  // A service worker would answer before the replies these tests fake, so only "installed" has one.
  projects: [
    // Sample data only, so these can run beside everything else.
    { name: "demo", testMatch: /demo\.test\.ts/, fullyParallel: true, use: { serviceWorkers: "block" } },
    { name: "app", testMatch: /real\.test\.ts/, use: { serviceWorkers: "block" } },
    // These share the first test's database, so they wait for it to finish.
    { name: "offline", testMatch: /offline\.test\.ts/, dependencies: ["app"], use: { serviceWorkers: "block" } },
    { name: "capture", testMatch: /(capture|subscriptions)\.test\.ts/, dependencies: ["offline"], use: { serviceWorkers: "block" } },
    // Making a capture key cancels the one before, so these cannot run beside the capture tests.
    { name: "import", testMatch: /import\.test\.ts/, dependencies: ["capture"], use: { serviceWorkers: "block" } },
    // Playwright can only run service workers in Chromium. These restart the server, so nothing else may be running.
    { name: "installed", testMatch: /installed\.test\.ts/, dependencies: ["import", "demo"], use: { browserName: "chromium" } },
  ],
  webServer: [
    { command: "node tests/e2e/serve.mjs", url: "http://localhost:4180", timeout: 60_000, reuseExistingServer: false },
    { command: "npx wrangler dev --config tests/e2e/demo.jsonc --port 4181", url: "http://localhost:4181", timeout: 60_000, reuseExistingServer: false },
  ],
});
