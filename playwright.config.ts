/**
 * End-to-end tests in Playwright's Chromium with the built extension loaded
 * (`npm run build` first). `npm run e2e`; storage is seeded from the same
 * fixtures as the unit tests (e2e/global-setup.ts).
 */
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: [["list"]],
  use: { viewport: { width: 1440, height: 900 } },
});
