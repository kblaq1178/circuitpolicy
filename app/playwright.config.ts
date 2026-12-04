import { defineConfig, devices } from "@playwright/test";

/**
 * E2E tests. The workflow spec needs the local fork running (scripts\local-fork.ps1) and skips otherwise.
 * Runs against the production build: `npm run build` first (npm run test:e2e does both).
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 600_000,
  expect: { timeout: 60_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: "http://localhost:3100", trace: "retain-on-failure" },
  // production server (dev-mode Fast Refresh can swallow client navigations to freshly compiled routes)
  webServer: { command: "npx next start -p 3100", url: "http://localhost:3100", reuseExistingServer: true, timeout: 180_000 },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } } },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /responsive\.spec\.ts/ },
  ],
});
