import { defineConfig } from "@playwright/test";

const phone = { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30_000,
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: { actionTimeout: 5000, baseURL: "http://localhost:4180", browserName: "webkit", trace: "retain-on-failure", ...phone },
  webServer: {
    command: "node tests/e2e/serve.mjs",
    url: "http://localhost:4180",
    timeout: 60_000,
    reuseExistingServer: false,
  },
});
