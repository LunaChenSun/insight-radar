import { defineConfig, devices } from "@playwright/test";

const port = 3100;
const baseURL = `http://127.0.0.1:${port}`;
const distDir = `.next-e2e-${Date.now()}`;

export default defineConfig({
  testDir: "./tests/e2e",
  outputDir: `.playwright-results/run-${Date.now()}`,
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    baseURL,
    actionTimeout: 15_000,
    navigationTimeout: 45_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium-desktop",
      testIgnore: /mobile\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "chromium-mobile",
      testMatch: /mobile\.spec\.ts/,
      use: {
        ...devices["Pixel 5"],
      },
    },
  ],
  webServer: {
    command: `npm run demo -- --hostname 127.0.0.1 --port ${port}`,
    url: `${baseURL}/api/v1/health`,
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
    env: {
      DEMO_MODE: "true",
      DATABASE_URL: "file:./data/demo.db",
      NEXT_DIST_DIR: distDir,
    },
    stdout: "pipe",
    stderr: "pipe",
  },
});
