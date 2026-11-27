import { defineConfig, devices } from "@playwright/test";

const useSystemChromeLocally = !process.env.CI && process.env.PLAYWRIGHT_BUNDLED !== "1";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://127.0.0.1:4174",
    trace: "on-first-retry",
    ...(useSystemChromeLocally ? { channel: "chrome" } : {}),
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: [
    {
      command: "npx vite dev --port 4173 --strictPort",
      url: "http://127.0.0.1:4173",
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: "node scripts/local-dev-fixtures.mjs",
      url: "http://127.0.0.1:4174/api/v2/catalog/bags",
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
  ],
});
