import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests (spec §16, Part 10). They drive the PRODUCTION build
 * (`npm run build` first) against a throwaway real PostgreSQL 18.7 started by
 * tests/e2e/global-setup.ts with the migrations and the synthetic seed.
 * Uses the locally installed Google Chrome (no browser download).
 *
 *   npm run build && npm run test:e2e
 */
export const E2E_PORT = Number(process.env.E2E_PORT ?? 3140);

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "**/*.spec.ts",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${E2E_PORT}`,
    channel: "chrome",
    ...devices["Desktop Chrome"],
    viewport: { width: 1280, height: 900 },
    locale: "en-GB",
    timezoneId: "Asia/Colombo",
    trace: "retain-on-failure",
  },
});
