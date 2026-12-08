/**
 * A fresh Chromium profile per test with the TEST-ONLY build loaded
 * (scripts/e2e-test-build.mjs), storage seeded and the fake world routed
 * (e2e/world.ts). `app(route)` is the app tab's URL for a hash route.
 *
 * Options: `seed` picks the storage ("drafted": contacts, research and a
 * draft batch; "profile": setup and Your email done, no contacts), and
 * `connected` stores the fake sender's connection.
 */
import { test as base, chromium, type BrowserContext, type Page, type Worker } from "@playwright/test";
import { readFileSync } from "node:fs";
import { EXTENSION_DIR, PROFILE_SEED_FILE, SEED_FILE } from "./paths";
import { FakeAi, FakeSender, installWorld, type World } from "./world";

type Options = { seed: "drafted" | "profile"; connected: boolean; allowlist: string[] };
type Fixtures = { world: World; context: BrowserContext; worker: Worker; page: Page; app: (route: string) => string; store: (values: Record<string, unknown>) => Promise<void> };

type ChromeGlobal = { chrome: { storage: { local: { set: (v: unknown) => Promise<void>; get: (k: string | null) => Promise<Record<string, unknown>> } } } };

export const test = base.extend<Options & Fixtures>({
  seed: ["drafted", { option: true }],
  connected: [false, { option: true }],
  allowlist: [["ann@acme.example", "bo@beta.example", "cy@new.example"], { option: true }],
  world: async ({ allowlist }, use) => {
    await use({ sender: new FakeSender(allowlist), ai: new FakeAi(), sites: {}, down: new Set() });
  },
  context: async ({ world }, use) => {
    const ctx = await chromium.launchPersistentContext("", {
      channel: "chromium",
      headless: true,
      args: [`--disable-extensions-except=${EXTENSION_DIR}`, `--load-extension=${EXTENSION_DIR}`],
    });
    await installWorld(ctx, world);
    await use(ctx);
    await ctx.close();
  },
  worker: async ({ context, seed, connected, world }, use) => {
    let [worker] = context.serviceWorkers();
    worker ??= await context.waitForEvent("serviceworker");
    const values = JSON.parse(readFileSync(seed === "profile" ? PROFILE_SEED_FILE : SEED_FILE, "utf8")) as Record<string, unknown>;
    if (connected) values.sender = world.sender.storedConnection();
    await worker.evaluate((s) => (globalThis as unknown as ChromeGlobal).chrome.storage.local.set(s), values);
    await use(worker);
  },
  store: async ({ worker }, use) => {
    await use(async (values) => {
      await worker.evaluate((s) => (globalThis as unknown as ChromeGlobal).chrome.storage.local.set(s), values);
    });
  },
  app: async ({ worker }, use) => {
    const id = new URL(worker.url()).host;
    await use((route: string) => `chrome-extension://${id}/app.html#${route}`);
  },
  page: async ({ context, worker }, use) => {
    void worker;
    const page = await context.newPage();
    await use(page);
  },
});

export const expect = test.expect;
