#!/usr/bin/env node
/**
 * Layout check (UI polish §1): loads the built extension in Playwright's
 * Chromium at 1280×720, 1440×900, 1920×1080 and 2560×1440, plus 125% and
 * 150% zoom, in Dark and Light, and reports cut-off buttons, controls that
 * overlap, and pages wider than the window. Exits 1 on any problem.
 *
 *   npm run build
 *   SEED_OUT=<seed.json> npx vitest run tests/e2e/seed.dump.test.ts
 *   node scripts/layout-check.mjs <seed.json> [shots dir]
 */
import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [seedFile, shotsDir] = process.argv.slice(2);
if (!seedFile) throw new Error("usage: node scripts/layout-check.mjs <seed.json> [shots dir]");
const ext = resolve(".output/chrome-mv3");
const seed = JSON.parse(readFileSync(seedFile, "utf8"));
if (shotsDir) mkdirSync(shotsDir, { recursive: true });

const SIZES = [
  [1280, 720, 1],
  [1440, 900, 1],
  [1920, 1080, 1],
  [2560, 1440, 1],
  [1440, 900, 1.25],
  [1440, 900, 1.5],
];
const PAGES = ["/home", "/campaigns", "/contacts", "/campaigns/current/recipients", "/campaigns/current/write", "/campaigns/current/review", "/campaigns/current/send", "/settings", "/sent", "/replies"];

const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
let [worker] = ctx.serviceWorkers();
worker ??= await ctx.waitForEvent("serviceworker");
const id = new URL(worker.url()).host;
await worker.evaluate((s) => chrome.storage.local.set(s), seed);
const page = await ctx.newPage();
const app = (route) => `chrome-extension://${id}/app.html#${route}`;

const problems = [];
for (const theme of ["dark", "light"]) {
  for (const [w, h, zoom] of SIZES) {
    // Browser zoom: the page sees a smaller CSS viewport at a higher pixel ratio.
    await page.setViewportSize({ width: Math.round(w / zoom), height: Math.round(h / zoom) });
    for (const route of PAGES) {
      await page.goto(app("/home"));
      await page.evaluate((t) => localStorage.setItem("striker.theme", t), theme);
      await page.goto(app(route));
      await page.reload();
      await page.waitForTimeout(500);
      const found = await page.evaluate(() => {
        const out = [];
        const vw = document.documentElement.clientWidth;
        if (document.documentElement.scrollWidth > vw + 1) out.push(`page is ${document.documentElement.scrollWidth}px wide in a ${vw}px window`);
        const visible = (el) => {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && !el.closest("[hidden], details:not([open]) > :not(summary)");
        };
        const controls = [...document.querySelectorAll("button, a.btn, select, input:not([type=checkbox]):not([type=radio]):not(.sr-only)")].filter(visible);
        const name = (el) => (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().replace(/\s+/g, " ").slice(0, 40);
        for (const el of controls) {
          const r = el.getBoundingClientRect();
          if (r.right > vw + 1) out.push(`“${name(el)}” runs off the right edge`);
          if (el.matches("button, a.btn") && el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).textOverflow !== "ellipsis") out.push(`“${name(el)}” text is cut off`);
        }
        for (let i = 0; i < controls.length; i++)
          for (let j = i + 1; j < controls.length; j++) {
            const a = controls[i].getBoundingClientRect();
            const b = controls[j].getBoundingClientRect();
            if (controls[i].contains(controls[j]) || controls[j].contains(controls[i])) continue;
            const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (ox > 2 && oy > 2) out.push(`“${name(controls[i])}” overlaps “${name(controls[j])}”`);
          }
        return out;
      });
      for (const p of found) problems.push(`${theme} ${w}×${h}@${zoom * 100}% ${route}: ${p}`);
      if (shotsDir && zoom === 1 && w === 1920) await page.screenshot({ path: join(shotsDir, `${route.replace(/\//g, "_").slice(1)}-${theme}.png`) });
    }
  }
}
await ctx.close();
console.log(problems.length ? problems.join("\n") : "No layout problems.");
process.exit(problems.length ? 1 : 0);
