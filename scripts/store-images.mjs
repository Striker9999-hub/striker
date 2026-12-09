#!/usr/bin/env node
/**
 * Chrome Web Store images (docs/store/listing.md): five 1280×800 screenshots
 * of the built extension with sample data only, plus the 440×280 promo tile
 * and the 1400×560 marquee, rendered from HTML. The sender's replies are
 * faked with Playwright routes; nothing leaves the machine.
 *
 *   npm run build
 *   SEED_OUT=<seed.json> npx vitest run tests/e2e/seed.dump.test.ts
 *   node scripts/store-images.mjs <seed.json> docs/store/images
 */
import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [seedFile, outDir] = process.argv.slice(2);
if (!seedFile || !outDir) throw new Error("usage: node scripts/store-images.mjs <seed.json> <out dir>");
const ext = resolve(".output/chrome-mv3");
const seed = JSON.parse(readFileSync(seedFile, "utf8"));
mkdirSync(outDir, { recursive: true });

const SENDER_URL = "https://script.google.com/macros/s/AKfycbStoreScreenshot0123456789abcdef/exec";
const now = Date.now();
const iso = (minutesAgo) => new Date(now - minutesAgo * 60_000).toISOString();
const row = (id, to, subject, status, minutesAgo) => ({
  id,
  campaignId: "c-berlin",
  batchId: "b1",
  approvedAt: iso(300),
  to,
  recipientTimeZone: "Europe/Berlin",
  subject,
  status,
  statusReason: "",
  attempts: status === "sent" ? "1" : "0",
  scheduledAt: status === "scheduled" ? new Date(now + minutesAgo * 60_000).toISOString() : "",
  sentAt: status === "sent" ? iso(minutesAgo) : "",
  updatedAt: iso(Math.abs(minutesAgo)),
});
const items = [
  row("q1", "ann@acme.example", "Your platform team, and my last two migrations", "sent", 95),
  row("q2", "bo@beta.example", "Data tooling at Beta GmbH", "sent", 70),
  row("q3", "dana@x.example", "Analytics engineering at X Corp", "sent", 41),
  row("q4", "eli@north.example", "Your Berlin office opening", "scheduled", 12),
  row("q5", "fay@kite.example", "Kite's new payments API", "scheduled", 19),
];
const status = {
  counts: { queued: 0, scheduled: 2, sending: 0, sent: 3, failed: 0, skipped: 0, uncertain: 0 },
  sentToday: 3,
  dailyCap: 20,
  paused: false,
  pauseReason: null,
  nextSendAt: items[3].scheduledAt,
  devMode: false,
  idleReason: null,
  window: { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00", timeZone: "Europe/Berlin" },
  version: "1.15.1",
  needsAuthorization: false,
  sheetTimeZone: "Europe/Berlin",
  settings: { dailySends: 20, dailySendsMin: 15, gapRangeMinutes: [5, 9], sendWindow: { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" } },
  allowlistCount: 0,
  lastTestEmailAt: iso(2000),
  alertEmail: true,
  undoVersion: null,
  lastRunAt: iso(1),
};
const reply = (action) => {
  if (action === "getStatus") return { ok: true, data: status };
  if (action === "listQueue") return { ok: true, data: { items, outcomes: [] } };
  return { ok: false, error: "unknown_action" };
};

const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  viewport: { width: 1280, height: 800 },
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
await ctx.route("https://script.google.com/**", async (route) => {
  const body = route.request().postDataJSON?.() ?? {};
  await route.fulfill({ contentType: "application/json", body: JSON.stringify(reply(body.action)) });
});
let [worker] = ctx.serviceWorkers();
worker ??= await ctx.waitForEvent("serviceworker");
const id = new URL(worker.url()).host;
const page = await ctx.newPage();
const app = (route) => `chrome-extension://${id}/app.html#${route}`;

async function storage(values) {
  await worker.evaluate(async (v) => {
    await chrome.storage.local.clear();
    await chrome.storage.local.set(v);
  }, values);
}
const connected = {
  ...seed,
  sender: { url: SENDER_URL, secret: "a".repeat(64), connectedAt: iso(5000) },
  setupProgress: { step: "done", completed: ["copy", "api", "connect", "ai", "you", "test", "done"], completedAt: iso(5000) },
};

const shots = [
  ["1-review", connected, "/campaigns/current/review"],
  ["2-home", connected, "/home"],
  ["3-write", connected, "/campaigns/current/write"],
  ["4-welcome", {}, "/welcome"],
  [
    "5-setup",
    {
      setupProgress: { step: "connect", completed: ["copy", "api"] },
      pendingConnection: { code: `striker1.${"x".repeat(40)}`, sheetName: "Copy of Striker", receivedAt: new Date().toISOString() },
    },
    "/setup",
  ],
];
for (const [name, values, route] of shots) {
  await storage(values);
  await page.goto(app(route));
  await page.evaluate(() => localStorage.setItem("striker.theme", "light"));
  await page.reload();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(outDir, `screenshot-${name}.png`) });
  console.log(`screenshot-${name}.png`);
}

// Promo tile and marquee: the icon, the name and one line, on the dark theme.
const icon = readFileSync(resolve("assets/icon/striker.svg"), "utf8");
const promo = (w, h, big) => `<!DOCTYPE html><html><body style="margin:0;width:${w}px;height:${h}px;display:flex;align-items:center;gap:${big ? 48 : 22}px;padding:0 ${big ? 96 : 34}px;box-sizing:border-box;background:linear-gradient(135deg,#0b0b0c 0%,#0d2a2f 100%);font-family:Inter,Arial,sans-serif;color:#f5f5f6">
<div style="width:${big ? 220 : 110}px;height:${big ? 220 : 110}px;flex:none">${icon.replace("<svg", `<svg width="100%" height="100%"`)}</div>
<div><div style="font-size:${big ? 84 : 44}px;font-weight:700;letter-spacing:-1px">Striker</div>
<div style="font-size:${big ? 32 : 17}px;line-height:1.35;color:#67e8f9;margin-top:${big ? 14 : 6}px;max-width:${big ? 820 : 250}px">Personal job-search emails. You review every one; they go out at a safe pace from your own Google account.</div></div></body></html>`;
for (const [name, w, h, big] of [
  ["promo-small-440x280", 440, 280, false],
  ["promo-marquee-1400x560", 1400, 560, true],
]) {
  const p = await ctx.newPage();
  await p.setViewportSize({ width: w, height: h });
  await p.setContent(promo(w, h, big));
  await p.screenshot({ path: join(outDir, `${name}.png`) });
  await p.close();
  console.log(`${name}.png`);
}
await ctx.close();
