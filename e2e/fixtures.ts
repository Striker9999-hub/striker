/**
 * A fresh Chromium profile per test with the extension loaded and storage
 * seeded (contacts, research, profile, a draft batch). `app(route)` is the
 * app tab's URL for a hash route.
 */
import { test as base, chromium, type BrowserContext, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { EXTENSION_DIR, SEED_FILE } from "./paths";

type Fixtures = { context: BrowserContext; page: Page; app: (route: string) => string };

export const test = base.extend<Fixtures>({
  context: async ({}, use) => {
    const ctx = await chromium.launchPersistentContext("", {
      channel: "chromium",
      headless: true,
      args: [`--disable-extensions-except=${EXTENSION_DIR}`, `--load-extension=${EXTENSION_DIR}`],
    });
    let [worker] = ctx.serviceWorkers();
    worker ??= await ctx.waitForEvent("serviceworker");
    const seed = JSON.parse(readFileSync(SEED_FILE, "utf8"));
    await worker.evaluate((s) => (globalThis as unknown as { chrome: { storage: { local: { set: (v: unknown) => Promise<void> } } } }).chrome.storage.local.set(s), seed);
    await use(ctx);
    await ctx.close();
  },
  app: async ({ context }, use) => {
    const [worker] = context.serviceWorkers();
    const id = new URL(worker!.url()).host;
    await use((route: string) => `chrome-extension://${id}/app.html#${route}`);
  },
  page: async ({ context }, use) => {
    const page = await context.newPage();
    await use(page);
  },
});

export const expect = test.expect;
