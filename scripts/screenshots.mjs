#!/usr/bin/env node
/**
 * Screenshots of the built extension in Light and Dark (UX redesign §2,
 * checkpoint A). Loads .output/chrome-mv3 in Playwright's Chromium, fills
 * storage from the seed dump (tests/e2e/seed.dump.test.ts), and saves PNGs.
 *
 *   npm run build
 *   SEED_OUT=<seed.json> npx vitest run tests/e2e/seed.dump.test.ts
 *   node scripts/screenshots.mjs <seed.json> <out dir>
 */
import { chromium } from "@playwright/test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [seedFile, outDir, only] = process.argv.slice(2);
if (!seedFile || !outDir) throw new Error("usage: node scripts/screenshots.mjs <seed.json> <out dir>");
const ext = resolve(".output/chrome-mv3");
const seed = JSON.parse(readFileSync(seedFile, "utf8"));
mkdirSync(outDir, { recursive: true });

const csv = "E-mail,First Name,Last Name,Company,Company site,Job title\nann@acme.example,Ann,Lee,Callback,callback.io,Engineering Manager\nbo@beta.example,Bo,Brandt,Beta GmbH,beta.de,CTO\ncarl@,Carl,,Newco,newco.io,\ndana@x.example,,Dorn,X Corp,x.example,Head of Data\n";
const csvPath = join(mkdtempSync(join(tmpdir(), "striker-shots-")), "berlin-jobs.csv");
writeFileSync(csvPath, csv);

const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  viewport: { width: 1280, height: 860 },
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
let [worker] = ctx.serviceWorkers();
worker ??= await ctx.waitForEvent("serviceworker");
const id = new URL(worker.url()).host;
await worker.evaluate((s) => chrome.storage.local.set(s), seed);

const page = await ctx.newPage();
const app = (route) => `chrome-extension://${id}/app.html#${route}`;

const shots = [
  ["home", async () => page.goto(app("/home"))],
  ["import-file", async () => page.goto(app("/contacts"))],
  [
    "import-match",
    async () => {
      await page.goto(app("/contacts"));
      await page.getByLabel("CSV file", { exact: true }).setInputFiles(csvPath);
      await page.getByRole("heading", { name: "Match the columns" }).waitFor();
    },
  ],
  [
    "import-check",
    async () => {
      await page.goto(app("/contacts"));
      await page.getByLabel("CSV file", { exact: true }).setInputFiles(csvPath);
      await page.getByRole("button", { name: /^Next: Check/ }).click();
      await page.getByRole("heading", { name: "Check" }).waitFor();
    },
  ],
  ["write", async () => page.goto(app("/campaigns/current/write"))],
  ["review", async () => page.goto(app("/campaigns/current/review"))],
  [
    "review-warning",
    async () => {
      await page.goto(app("/campaigns/current/review"));
      await page.getByRole("button", { name: /^Cy/ }).click();
    },
  ],
  ["settings", async () => page.goto(app("/settings"))],
];

for (const theme of ["light", "dark"]) {
  for (const [name, go] of shots.filter(([n]) => !only || only.split(",").includes(n))) {
    await page.goto(app("/home"));
    await page.evaluate((t) => localStorage.setItem("striker.theme", t), theme);
    await go();
    await page.reload();
    if (name.startsWith("import-") || name === "review-warning") await go();
    await page.waitForTimeout(700);
    const file = join(outDir, `${name}-${theme}.png`);
    await page.screenshot({ path: file, fullPage: false });
    console.log(file);
  }
}
await ctx.close();
