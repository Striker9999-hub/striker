#!/usr/bin/env node
/**
 * Live M2/M3 tests against the deployed Apps Script web app.
 *
 *   node scripts/live-test.mjs <command>
 *
 * Commands: status, cancel, exclusions, resume, interrupt-setup,
 * interrupt-check, bounce (only from a separate test account:
 * STRIKER_BOUNCE_CONNECTION_CODE, see bounceGuard.mjs); M3: auth-check, m3-status, push-settings,
 * test-email; M4: check-contacts (sender 1.3.0); M7: m7-controls (sender 1.4.0).
 *
 * Reads .env.test (gitignored). Never prints the secret. Refuses to run unless
 * the sender reports DEV_MODE on, so only DEV_ALLOWLIST addresses can get
 * mail. Every test item uses recipientTimeZone STRIKER_TEST_TZ (default
 * Europe/London) and a unique
 * "live-…" campaign id, so tests never touch real campaigns.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseConnectionCode } from "../shared/connection.ts";
import { bounceAccountProblem } from "./bounceGuard.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const STATE_FILE = resolve(root, ".live-test-state.json");
const MIN = 60_000;
const OPT_OUT_LINE = /export const OPT_OUT_LINE =\s*"([^"]+)"/.exec(
  readFileSync(resolve(root, "shared/optout.ts"), "utf8"),
)[1];

// ---------- env ----------

function loadEnv() {
  const file = resolve(root, ".env.test");
  if (!existsSync(file)) fail("missing .env.test");
  const env = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  // Preferred since M3: the connection code the Sheet shows (it holds URL and
  // secret). It overrides STRIKER_WEBAPP_URL and STRIKER_SECRET.
  if (env.STRIKER_CONNECTION_CODE) {
    const conn = parseConnectionCode(env.STRIKER_CONNECTION_CODE);
    if (!conn) fail(".env.test: STRIKER_CONNECTION_CODE isn't a valid Striker connection code");
    env.STRIKER_WEBAPP_URL = conn.url;
    env.STRIKER_SECRET = conn.secret;
  }
  const need = ["STRIKER_WEBAPP_URL", "STRIKER_SECRET", "STRIKER_TEST_TO"];
  const missing = need.filter((k) => !env[k]);
  if (missing.length) fail(`.env.test: fill in STRIKER_CONNECTION_CODE (or ${missing.join(", ")})`);
  if (!/^[0-9a-f]{64}$/.test(env.STRIKER_SECRET)) fail(".env.test: STRIKER_SECRET should be 64 hex characters");
  return env;
}

const env = loadEnv();
/** Recipient time zone for every test item; the sender's window is applied in it (FR23). */
const TZ = env.STRIKER_TEST_TZ || "Europe/London";
const TZ_LABEL = TZ.split("/").pop().replace(/_/g, " ");

// ---------- web app ----------

/**
 * Retries only failures to connect: the request never reached Google, so
 * resending it cannot repeat an action. Any other error is thrown as is.
 */
const CONNECT_ERRORS = new Set(["UND_ERR_CONNECT_TIMEOUT", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH"]);
async function fetchRetryingConnect(url, init, attempts = 4) {
  for (let i = 1; ; i++) {
    try {
      return await fetch(url, init);
    } catch (e) {
      if (i >= attempts || !CONNECT_ERRORS.has(e.cause?.code)) throw e;
      console.log(`connect failed (${e.cause.code}), retry ${i}/${attempts - 1}`);
      await sleep(5000 * i);
    }
  }
}

async function call(action, payload, secret = env.STRIKER_SECRET, url = env.STRIKER_WEBAPP_URL) {
  const body = JSON.stringify(payload === undefined ? { secret, action } : { secret, action, payload });
  const res = await fetchRetryingConnect(url, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body,
    redirect: "follow",
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`non-JSON response (HTTP ${res.status}): ${text.slice(0, 160).replace(/\s+/g, " ")}`);
  }
}

async function status() {
  const r = await call("getStatus");
  if (!r.ok) fail(`getStatus failed: ${r.error}`);
  return r.data;
}

const pending = (s) => s.counts.queued + s.counts.scheduled;

// ---------- reporting ----------

let failures = 0;
function check(name, ok, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}
function fail(msg) {
  console.error(`ERROR: ${msg}`);
  process.exit(2);
}
function fmt(iso) {
  if (!iso) return "none";
  const d = new Date(iso);
  return `${d.toLocaleString("en-GB", { timeZone: TZ, hour12: false })} ${TZ_LABEL} (${d.toISOString()})`;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- helpers ----------

// Optional flags: --run=<id> fixes the run code (so a Gmail subject can be
// sent ahead of interrupt-setup) and --updated-at=<ISO> fixes the time the
// interrupt rows claim to have started sending. The hand-sent email must be
// newer than updatedAt minus 2 minutes, or recovery won't count it.
const flags = Object.fromEntries(
  process.argv.slice(3).map((a) => /^--([a-z-]+)=(.*)$/.exec(a)).filter(Boolean).map((m) => [m[1], m[2]]),
);
if (flags.run !== undefined && !/^[0-9a-z]{6,12}$/.test(flags.run)) fail("--run must be 6–12 lowercase letters/digits");
const runId = flags.run ?? Date.now().toString(36);

function item(id, to, campaignId, label) {
  return {
    id: `live-${runId}-${id}`,
    campaignId,
    to,
    subject: `Striker live test: ${label} [${runId}]`,
    body: `Hi,\n\nThis is an automated Striker test email (${label}). No reply needed.\n\n${OPT_OUT_LINE}\n\nStriker test`,
    recipientTimeZone: TZ,
  };
}

async function addToQueue(items) {
  const r = await call("addToQueue", { batchId: `live-${runId}`, approvedAt: new Date().toISOString(), items });
  if (!r.ok) fail(`addToQueue failed: ${r.error}`);
  return r.data;
}

const DEFAULT_WINDOW = { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" };
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The window the sender really applies (getStatus, M2.2+); older senders get the default. */
function senderWindow(s) {
  if (s.window) return s.window;
  console.log("sender reports no window (older than M2.2): assuming Mon–Fri 09:00–17:00");
  return DEFAULT_WINDOW;
}

function describeWindow(w) {
  return `${w.days.map((d) => DAY_NAMES[d]).join(",")} ${w.start}–${w.end} ${TZ}`;
}

/** Minutes left in the sender's window for a TZ recipient; 0 when it is closed. */
function minutesLeftInWindow(w, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t).value;
  const minutes = (Number(get("hour")) % 24) * 60 + Number(get("minute"));
  const hm = (v) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5));
  if (!w.days.includes(DAY_NAMES.indexOf(get("weekday")))) return 0;
  if (minutes < hm(w.start) || minutes >= hm(w.end)) return 0;
  return hm(w.end) - minutes;
}

/**
 * Live sends need the window open for the whole test, or WINDOW_END stops
 * the sender mid-run and the waits time out. Returns null when there is room.
 */
function windowProblem(s, neededMinutes) {
  const w = senderWindow(s);
  const left = minutesLeftInWindow(w);
  if (left >= neededMinutes) return null;
  return left === 0
    ? `outside the sender's window (${describeWindow(w)})`
    : `only ${left} min left in the sender's window (${describeWindow(w)}), this test needs ${neededMinutes}`;
}

async function preflight() {
  const bad = await call("getStatus", undefined, "0".repeat(64));
  check("wrong secret is rejected", bad.ok === false && bad.error === "unauthorized", JSON.stringify(bad));
  const s = await status();
  if (!s.devMode) fail("DEV_MODE is OFF in the Settings tab; live tests only run with DEV_MODE on");
  console.log(`sender: ${s.paused ? `paused (${s.pauseReason})` : "running"}, sent today ${s.sentToday}/${s.dailyCap}, next send ${fmt(s.nextSendAt)}`);
  if ("idleReason" in s) console.log(`idle reason: ${s.idleReason ?? "none (a send is due)"}; window ${describeWindow(senderWindow(s))}`);
  return s;
}

/** Pauses for the duration of `fn` and restores the previous state afterwards. */
async function whilePaused(s0, fn) {
  if (!s0.paused) await call("pause");
  try {
    await fn();
  } finally {
    if (!s0.paused) {
      const r = await call("resume");
      console.log(`restored: running again, next send ${fmt(r.data?.nextSendAt)}`);
    } else {
      console.log("left paused, as it was before the test");
    }
  }
}

function saveState(obj) {
  writeFileSync(STATE_FILE, JSON.stringify(obj, null, 2));
}
function loadState() {
  if (!existsSync(STATE_FILE)) fail("no saved state: run the setup command first");
  return JSON.parse(readFileSync(STATE_FILE, "utf8"));
}

/** Polls getStatus until `done(s)` is true or `timeoutMs` passes. */
async function waitFor(label, done, timeoutMs, everyMs = 15_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const s = await status();
    if (done(s)) return s;
    if (Date.now() > until) {
      console.log(`timed out waiting for: ${label}${"idleReason" in s ? ` (sender idle reason: ${s.idleReason})` : ""}`);
      return s;
    }
    await sleep(everyMs);
  }
}

// ---------- tests ----------

async function testCancel() {
  const s0 = await preflight();
  await whilePaused(s0, async () => {
    const A = `live-${runId}-A`;
    const B = `live-${runId}-B`;
    const to = env.STRIKER_TEST_TO;
    const added = await addToQueue([item("a1", to, A, "cancel A1"), item("a2", to, A, "cancel A2"), item("b1", to, B, "cancel B1")]);
    check("queued 3 items in campaigns A and B", added.added === 3, JSON.stringify(added));
    const s1 = await status();
    check("pending +3", pending(s1) === pending(s0) + 3, `${pending(s0)} → ${pending(s1)}`);

    for (const [label, payload] of [
      ["missing payload", undefined],
      ["payload without campaignId", {}],
      ["numeric campaignId", { campaignId: 7 }],
      ["null campaignId", { campaignId: null }],
      ["blank campaignId", { campaignId: "   " }],
    ]) {
      const r = await call("cancel", payload);
      check(`cancel rejects ${label}`, r.ok === false && r.error === "invalid_campaign_id", JSON.stringify(r));
    }
    const s2 = await status();
    check("rejected cancels changed nothing", pending(s2) === pending(s1) && s2.counts.skipped === s1.counts.skipped);

    const rA = await call("cancel", { campaignId: A });
    check("cancel A skips exactly its 2 rows", rA.ok && rA.data.cancelled === 2, JSON.stringify(rA));
    const s3 = await status();
    check("campaign B is still pending", pending(s3) === pending(s0) + 1, `pending ${pending(s3)}`);
    const rA2 = await call("cancel", { campaignId: A });
    check("cancel A again is a no-op", rA2.ok && rA2.data.cancelled === 0, JSON.stringify(rA2));
    const rB = await call("cancel", { campaignId: B });
    check("cancel B skips its 1 row", rB.ok && rB.data.cancelled === 1, JSON.stringify(rB));
    const s4 = await status();
    check("pending back to the start, skipped +3", pending(s4) === pending(s0) && s4.counts.skipped === s0.counts.skipped + 3);
  });
}

async function testExclusions() {
  const s0 = await preflight();
  await whilePaused(s0, async () => {
    const C = `live-${runId}-X`;
    const d1 = `excl-${runId}-a.invalid`;
    const d2 = `excl-${runId}-b.invalid`;
    const added = await addToQueue([item("x1", `p1@${d1}`, C, "exclusion x1"), item("x2", `P2@${d1.toUpperCase()}`, C, "exclusion x2")]);
    check("queued 2 rows at a test domain", added.added === 2, JSON.stringify(added));

    const r1 = await call("addExclusion", { value: `  @${d1.toUpperCase()} ` });
    check("domain exclusion is normalised", r1.ok && r1.data.value === `@${d1}`, JSON.stringify(r1));
    check("domain exclusion skips both pending rows", r1.ok && r1.data.skipped === 2);

    const r2 = await call("addExclusion", { value: `B1@${d2}` });
    check("address exclusion accepted (nothing pending yet)", r2.ok && r2.data.value === `b1@${d2}` && r2.data.skipped === 0, JSON.stringify(r2));
    const s1 = await status();
    const added2 = await addToQueue([item("y1", `b1@${d2}`, C, "exclusion y1"), item("y2", `b2@${d2}`, C, "exclusion y2")]);
    const s2 = await status();
    check("addToQueue skips the excluded address at once", added2.added === 2 && s2.counts.skipped === s1.counts.skipped + 1, `skipped ${s1.counts.skipped} → ${s2.counts.skipped}`);
    check("other addresses at that domain stay pending", pending(s2) === pending(s1) + 1);

    const r3 = await call("addExclusion", { value: `b1@${d2}` });
    check("repeating an exclusion is harmless", r3.ok && r3.data.skipped === 0, JSON.stringify(r3));
    const r4 = await call("addExclusion", { value: "not an address" });
    check("invalid exclusion is rejected", r4.ok === false && r4.error === "invalid_exclusion", JSON.stringify(r4));

    const rc = await call("cancel", { campaignId: C });
    check("cleanup: cancel the remaining test row", rc.ok && rc.data.cancelled === 1, JSON.stringify(rc));
    console.log(`note: the Exclusions tab now has "@${d1}" and "b1@${d2}" (reserved .invalid domains); delete them if you like.`);
  });
}

async function testResume() {
  const s0 = await preflight();
  const to = env.STRIKER_TEST_TO;

  // Part 1: resuming restarts the gap from the moment of resume.
  await call("pause");
  const t0 = Date.now();
  const r = await call("resume");
  const next = Date.parse(r.data?.nextSendAt ?? "");
  check("resume unpauses", r.ok && r.data.paused === false && r.data.pauseReason === null, JSON.stringify(r.data ?? r));
  check("next send is 5–6 min after resume", next - t0 >= 5 * MIN - 2000 && next - t0 <= 6 * MIN + 15_000, `${((next - t0) / MIN).toFixed(2)} min`);

  // Two waits of up to 9 min each, plus polling slack.
  const noRoom = windowProblem(s0, 20);
  if (noRoom) {
    console.log(`${noRoom}: skipping the live send part.`);
    if (s0.paused) await call("pause");
    return;
  }

  // Part 2: real sends honour the gap, and a resume restarts it.
  const T = `live-${runId}-T`;
  const added = await addToQueue([item("t1", to, T, "resume timing 1"), item("t2", to, T, "resume timing 2")]);
  check("queued 2 timing rows", added.added === 2, JSON.stringify(added));
  const sent0 = (await status()).counts.sent;

  const s1 = await waitFor("first send", (s) => s.counts.sent > sent0, 9 * MIN);
  const firstAt = Date.now();
  check("first send happened", s1.counts.sent === sent0 + 1);
  check("first send not before the post-resume gap", firstAt >= next, `sent ~${((firstAt - t0) / MIN).toFixed(1)} min after resume`);
  check("first send within ~2 min of the gap ending", firstAt <= next + 2.5 * MIN);

  // Pause + resume right away: the gap restarts from now, not from the last send.
  await call("pause");
  const t1 = Date.now();
  const r2 = await call("resume");
  const next2 = Date.parse(r2.data?.nextSendAt ?? "");
  check("second resume restarts the gap", next2 - t1 >= 5 * MIN - 2000 && next2 - t1 <= 6 * MIN + 15_000, `${((next2 - t1) / MIN).toFixed(2)} min`);

  const s2 = await waitFor("second send", (s) => s.counts.sent > sent0 + 1, 9 * MIN);
  const secondAt = Date.now();
  check("second send happened", s2.counts.sent === sent0 + 2);
  check("second send not before the restarted gap", secondAt >= next2, `${((secondAt - t1) / MIN).toFixed(1)} min after resume`);
  check("sends at least 5 min apart", secondAt - firstAt >= 5 * MIN - 20_000, `${((secondAt - firstAt) / MIN).toFixed(1)} min`);
  if (s0.paused) await call("pause");
}

async function interruptSetup() {
  const s0 = await preflight();
  if (!s0.paused) await call("pause");
  const I = `live-${runId}-I`;
  const to = env.STRIKER_TEST_TO;
  const sentItem = item("i1", to, I, "interrupted, found in Sent");
  const lostItem = item("i2", to, I, "interrupted, not sent");
  const added = await addToQueue([sentItem, lostItem]);
  check("queued 2 interrupt rows (sender paused, so they stay queued)", added.added === 2, JSON.stringify(added));
  const updatedAt = flags["updated-at"] ?? new Date(Date.now() - 15 * MIN).toISOString();
  const age = Date.now() - Date.parse(updatedAt);
  if (!(age >= 11 * MIN && age <= 6 * 60 * MIN)) fail("--updated-at must be an ISO time 11 min to 6 h ago (rows are stuck after 10 min)");
  const base = await status();
  saveState({ kind: "interrupt", runId, campaignId: I, wasPaused: s0.paused, base, updatedAt });
  console.log(`
Now, by hand:
 1. In Gmail, send an email to ${to}
    with the subject (exactly):  ${sentItem.subject}
    Any body. Do this first.
 2. In the Queue tab, find the two rows with id
      ${sentItem.id}
      ${lostItem.id}
    and in BOTH rows set:  status = sending   updatedAt = ${updatedAt}
 3. Run: node scripts/live-test.mjs interrupt-check
    (the 1-minute trigger recovers them even while paused)`);
}

async function interruptCheck() {
  const st = loadState();
  if (st.kind !== "interrupt") fail("saved state is not from interrupt-setup");
  const s = await waitFor("both rows recovered", (x) => x.counts.sending === 0 && x.counts.uncertain >= st.base.counts.uncertain + 1, 4 * MIN);
  check("no rows left in 'sending'", s.counts.sending === 0, `sending=${s.counts.sending}`);
  check("found_in_sent: one row became sent", s.counts.sent === st.base.counts.sent + 1, `sent ${st.base.counts.sent} → ${s.counts.sent}`);
  check("not in Sent: one row became uncertain", s.counts.uncertain === st.base.counts.uncertain + 1, `uncertain ${st.base.counts.uncertain} → ${s.counts.uncertain}`);
  check("nothing was (re)sent or retried", s.counts.queued + s.counts.scheduled === st.base.counts.queued + st.base.counts.scheduled - 2);
  console.log("Check the SendLog tab: the last two rows should have codes found_in_sent and stuck_sending.");
  if (!st.wasPaused) {
    const r = await call("resume");
    console.log(`restored: running again, next send ${fmt(r.data?.nextSendAt)}`);
  }
}

/**
 * Switches every later call to the sender in the separate test account, after
 * checking it really is a different Google account (bounceGuard.mjs). The
 * real sending account is never used for bounces.
 */
async function useTestAccount() {
  const conn = env.STRIKER_BOUNCE_CONNECTION_CODE ? parseConnectionCode(env.STRIKER_BOUNCE_CONNECTION_CODE) : null;
  if (env.STRIKER_BOUNCE_CONNECTION_CODE && !conn) fail(".env.test: STRIKER_BOUNCE_CONNECTION_CODE isn't a valid Striker connection code");
  const main = { url: env.STRIKER_WEBAPP_URL, secret: env.STRIKER_SECRET };
  const early = bounceAccountProblem(main, conn ? { ...conn, accountId: "?" } : null);
  if (early && !early.startsWith("the main sender")) fail(early);
  const mainStatus = await call("getStatus");
  main.accountId = mainStatus.ok ? mainStatus.data.accountId : undefined;
  const test = { ...conn };
  const testStatus = await call("getStatus", undefined, conn.secret, conn.url);
  if (!testStatus.ok) fail(`test-account sender: getStatus failed: ${testStatus.error}`);
  test.accountId = testStatus.data.accountId;
  const problem = bounceAccountProblem(main, test);
  if (problem) fail(problem);
  env.STRIKER_WEBAPP_URL = conn.url;
  env.STRIKER_SECRET = conn.secret;
  console.log("using the sender in the separate test account (its account differs from the real one)");
}

async function testBounce() {
  const bounceTo = (env.STRIKER_BOUNCE_TO ?? "").split(/[\s,;]+/).filter(Boolean);
  if (bounceTo.length !== 3) fail(".env.test: STRIKER_BOUNCE_TO needs exactly 3 addresses");
  await useTestAccount();
  const s0 = await preflight();
  // Waits of up to 25 + 10 + 9 min, plus polling slack.
  const noRoom = windowProblem(s0, 45);
  if (noRoom) fail(`${noRoom}; the bounce test needs real sends`);
  if (s0.sentToday + 4 > s0.dailyCap) fail(`needs 4 sends but only ${s0.dailyCap - s0.sentToday} left today`);
  const Bc = `live-${runId}-B`;

  // Resume first: it acknowledges older bounces, so only this test's bounces count.
  const r0 = await call("resume");
  console.log(`resumed (older bounces acknowledged), first send ${fmt(r0.data?.nextSendAt)}`);
  const added = await addToQueue(bounceTo.map((to, i) => item(`n${i + 1}`, to, Bc, `bounce ${i + 1}`)));
  check("queued 3 rows to nonexistent addresses", added.added === 3, JSON.stringify(added));
  const sent0 = (await status()).counts.sent;
  const s1 = await waitFor("3 bounce sends", (s) => s.counts.sent >= sent0 + 3 || s.paused, 25 * MIN, 20_000);
  check("3 emails to nonexistent addresses were sent", s1.counts.sent === sent0 + 3, `sent +${s1.counts.sent - sent0}`);

  const real = await addToQueue([item("real", env.STRIKER_TEST_TO, Bc, "after bounces")]);
  check("queued a 4th row to a real address", real.added === 1);
  const s2 = await waitFor("auto-pause on bounces", (s) => s.paused, 10 * MIN, 20_000);
  check("sender auto-paused with reason 'bounces'", s2.paused && s2.pauseReason === "bounces", `paused=${s2.paused} reason=${s2.pauseReason}`);
  check("the 4th row was held, not sent", s2.counts.sent === sent0 + 3);

  const r = await call("resume");
  check("resume acknowledges the bounces", r.ok && r.data.paused === false, JSON.stringify(r.data ?? r));
  const s3 = await waitFor("4th send after resume", (s) => s.counts.sent >= sent0 + 4 || s.paused, 9 * MIN, 20_000);
  check("4th row sent after resume", s3.counts.sent === sent0 + 4 && !s3.paused, `paused=${s3.paused}`);
  if (s0.paused) await call("pause");
}

// ---------- M3 (design §7) ----------

/**
 * Between `clasp push` + new web-app version and re-authorization: reports
 * whether the web app answers with a Google page (extension: §1.4 checklist)
 * or with JSON that reports needsAuthorization. Node can read either.
 */
async function authCheck() {
  const res = await fetchRetryingConnect(env.STRIKER_WEBAPP_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ secret: env.STRIKER_SECRET, action: "getStatus" }),
    redirect: "follow",
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  const title = /<title>([^<]*)<\/title>/i.exec(text)?.[1]?.trim() ?? "(no title)";
  console.log(`HTTP ${res.status}, ${json ? "JSON" : `page "${title}"`}, CORS header: ${res.headers.get("access-control-allow-origin") ?? "none"}`);
  // Seen 3 Dec 2026: granular consent keeps the web app answering JSON while a new
  // scope is missing; the sender reports it as needsAuthorization (since 1.1.1).
  if (json === null) {
    check("missing scope: Google page (extension shows the §1.4 checklist)", true);
  } else {
    check("missing scope: JSON reply reports it", json.ok === true && "needsAuthorization" in (json.data ?? {}), JSON.stringify(json.data?.needsAuthorization));
    console.log(`needsAuthorization: ${json.data?.needsAuthorization}`);
  }
}

async function m3Status() {
  const s = await preflight();
  check("version is 1.2.0", s.version === "1.2.0", String(s.version));
  check(
    "lastTestEmailAt is null or a time",
    s.lastTestEmailAt === null || (typeof s.lastTestEmailAt === "string" && !Number.isNaN(Date.parse(s.lastTestEmailAt))),
    String(s.lastTestEmailAt),
  );
  check("needsAuthorization reported", typeof s.needsAuthorization === "boolean", String(s.needsAuthorization));
  if (s.needsAuthorization) console.log("NOTE: needsAuthorization is true: run Striker → Set up / repair and allow access");
  check("sheetTimeZone is a time zone", typeof s.sheetTimeZone === "string" && s.sheetTimeZone.length > 0, s.sheetTimeZone);
  check("settings are the effective send settings", typeof s.settings?.dailySends === "number" && Array.isArray(s.settings?.sendWindow?.days), JSON.stringify(s.settings));
  check("allowlistCount is a number", Number.isInteger(s.allowlistCount), String(s.allowlistCount));
  check("status carries no email address", !/@[a-z0-9-]+\./i.test(JSON.stringify(s)));
  return s;
}

async function testPushSettings() {
  const s0 = await m3Status();
  const original = s0.settings;
  try {
    const r = await call("pushSettings", {
      dailySends: 500,
      gapRangeMinutes: [1, 2],
      sendWindow: { days: [0, 6, 3], start: "06:00", end: "22:00", fallbackTimeZone: "bogus" },
      DEV_MODE: "FALSE",
      DEV_ALLOWLIST: "nobody@example.invalid",
      WEBAPP_URL: "https://example.invalid/exec",
    });
    check("pushSettings accepted", r.ok === true, JSON.stringify(r));
    const got = r.data?.settings;
    check(
      "out-of-range values clamped",
      got?.dailySends === 40 && got.gapRangeMinutes[0] >= 5 && got.sendWindow.start === "09:00" && got.sendWindow.end === "17:00" &&
        JSON.stringify(got.sendWindow.days) === "[3]" && got.sendWindow.fallbackTimeZone === null,
      JSON.stringify(got),
    );
    const s1 = await status();
    check("DEV_MODE untouched", s1.devMode === true);
    check("DEV_ALLOWLIST untouched", s1.allowlistCount === s0.allowlistCount, `${s0.allowlistCount} → ${s1.allowlistCount}`);
    check("status reports the pushed settings", JSON.stringify(s1.settings) === JSON.stringify(got));
    const bad = await call("pushSettings", ["not", "an", "object"]);
    check("non-object payload rejected", bad.ok === false && bad.error === "invalid_settings", JSON.stringify(bad));
  } finally {
    const back = await call("pushSettings", original);
    const ok = back.ok && JSON.stringify(back.data.settings) === JSON.stringify(original);
    check("original settings restored", ok, JSON.stringify(back.data?.settings ?? back));
  }
  console.log("check by hand: Settings tab still has WEBAPP_URL, DEV_MODE and DEV_ALLOWLIST as before");
}

async function testTestEmail() {
  const s0 = await m3Status();
  const r = await call("sendTestEmail", { to: "nobody@example.invalid", subject: "ignored" });
  if (!r.ok) {
    check("sendTestEmail", false, r.error);
    return;
  }
  check("reply masks the address", /^.•••@/.test(r.data.to), r.data.to);
  const s1 = await status();
  check("counts toward sent today", s1.sentToday === s0.sentToday + 1, `${s0.sentToday} → ${s1.sentToday}`);
  check("nextSendAt unchanged", s1.nextSendAt === s0.nextSendAt);
  check("pause state unchanged", s1.paused === s0.paused && s1.pauseReason === s0.pauseReason);
  console.log(`check by hand: "Striker test email" arrived at the owner's inbox (${r.data.to}), with the opt-out line; SendLog has sending + sent rows with code test_email`);
}

/** M4 (sender 1.3.0): checkContacts answers only about the addresses asked. */
async function testCheckContacts() {
  const s0 = await preflight();
  check("sender is 1.3.0 or newer", /^1\.(3|[4-9])\.|^[2-9]\./.test(s0.version ?? ""), s0.version);
  await whilePaused(s0, async () => {
    const C = `live-${runId}-K`;
    const d = `check-${runId}.invalid`;
    const added = await addToQueue([item("k1", `queued@${d}`, C, "check k1")]);
    check("queued 1 row at a test domain", added.added === 1, JSON.stringify(added));
    const rx = await call("addExclusion", { value: `blocked@${d}` });
    check("added a test exclusion", rx.ok, JSON.stringify(rx));

    const before = await status();
    const r = await call("checkContacts", { emails: [` QUEUED@${d} `, `blocked@${d}`, `stranger@${d}`, "not an address"] });
    const byEmail = Object.fromEntries((r.ok ? r.data.matches : []).map((m) => [m.email, m]));
    check("answers ok", r.ok, JSON.stringify(r));
    check("reports the queued address as queued", byEmail[`queued@${d}`]?.prior === "queued", JSON.stringify(byEmail[`queued@${d}`]));
    check("reports the excluded address", byEmail[`blocked@${d}`]?.excluded === true, JSON.stringify(byEmail[`blocked@${d}`]));
    check("returns nothing else", r.ok && r.data.matches.length === 2 && !byEmail[`stranger@${d}`], JSON.stringify(r.data));
    const big = await call("checkContacts", { emails: Array.from({ length: 501 }, (_, i) => `p${i}@${d}`) });
    check("more than 500 addresses are refused", big.ok === false && big.error === "invalid_emails", JSON.stringify(big));
    const after = await status();
    check("changes nothing (queue counts unchanged)", JSON.stringify(after.counts) === JSON.stringify(before.counts), `${JSON.stringify(before.counts)} → ${JSON.stringify(after.counts)}`);

    const rc = await call("cancel", { campaignId: C });
    check("cleanup: cancel the test row", rc.ok && rc.data.cancelled === 1, JSON.stringify(rc));
    console.log(`note: the Exclusions tab now has "blocked@${d}" (reserved .invalid domain); delete it if you like.`);
  });
}

/**
 * M7 (sender 1.4.0): campaign actions on two rows at a reserved .invalid
 * domain, all while paused, so nothing is sent. Checks version and
 * ALERT_EMAIL, listQueue without bodies, getQueueItem, editQueued
 * (refused without the opt-out line, then saved), remove / restore,
 * checkSent, recordOutcome (implied levels, remove), then cancels.
 */
async function testM7Controls() {
  const s0 = await preflight();
  check("sender is 1.4.0 or newer", /^1\.([4-9])\.|^[2-9]\./.test(s0.version ?? ""), s0.version);
  check("ALERT_EMAIL reported", typeof s0.alertEmail === "boolean", String(s0.alertEmail));
  await whilePaused(s0, async () => {
    const C = `live-${runId}-M7`;
    const d = `m7-${runId}.invalid`;
    const a = item("m1", `one@${d}`, C, "m7 one");
    const b = item("m2", `two@${d}`, C, "m7 two");
    const added = await addToQueue([a, b]);
    check("queued 2 rows at a test domain", added.added === 2, JSON.stringify(added));

    const list = await call("listQueue");
    const mine = list.ok ? list.data.items.filter((i) => i.campaignId === C) : [];
    check("listQueue shows both rows", mine.length === 2, JSON.stringify(mine.map((i) => [i.id, i.status])));
    check("listQueue has no bodies", mine.every((i) => !("body" in i) && !("contentHash" in i)));
    const one = await call("getQueueItem", { id: a.id });
    check("getQueueItem returns the body", one.ok && one.data.body === a.body, JSON.stringify(one).slice(0, 120));

    const bad = await call("editQueued", { id: a.id, subject: "x", body: "no opt-out line" });
    check("an edit without the opt-out line is refused", bad.ok === false && bad.error === "missing_opt_out", JSON.stringify(bad));
    const newBody = a.body.replace("No reply needed.", "No reply needed (edited).");
    const ed = await call("editQueued", { id: a.id, subject: `${a.subject} (edited)`, body: newBody, to: `evil@${d}` });
    check("edit saved, recipient unchanged", ed.ok && ed.data.to === `one@${d}` && ed.data.subject.endsWith("(edited)"), JSON.stringify(ed));

    const rm = await call("removeQueued", { id: b.id });
    check("remove skips the row", rm.ok && rm.data.status === "skipped" && rm.data.statusReason === "removed by user", JSON.stringify(rm));
    const rs = await call("restoreQueued", { id: b.id });
    check("restore queues it again", rs.ok && rs.data.status === "queued", JSON.stringify(rs));

    const cs = await call("checkSent", { id: a.id });
    check("checkSent answers (not found)", cs.ok && cs.data.found === false, JSON.stringify(cs));

    const oc = await call("recordOutcome", { to: `one@${d}`, outcome: "interview", action: "add", campaignId: C });
    check("interview implies positive and replied", oc.ok && JSON.stringify(oc.data.outcomes.outcomes) === '["replied","positive","interview"]', JSON.stringify(oc));
    const un = await call("recordOutcome", { to: `one@${d}`, outcome: "replied", action: "remove" });
    check("removing replied removes the levels above it", un.ok && un.data.outcomes.outcomes.length === 0, JSON.stringify(un));

    const rc = await call("cancel", { campaignId: C });
    check("cleanup: cancel both test rows", rc.ok && rc.data.cancelled === 2, JSON.stringify(rc));
    console.log(`note: the Outcomes tab has 6 lines for one@${d} (reserved .invalid domain); delete them if you like.`);
  });
}

const commands = {
  status: async () => {
    const s = await preflight();
    console.log(JSON.stringify({ ...s, nextSendAt: fmt(s.nextSendAt) }, null, 2));
    const w = senderWindow(s);
    console.log(`sender window ${describeWindow(w)}: ${minutesLeftInWindow(w) || "closed"}${minutesLeftInWindow(w) ? " min left" : ""}`);
  },
  cancel: testCancel,
  exclusions: testExclusions,
  resume: testResume,
  "interrupt-setup": interruptSetup,
  "interrupt-check": interruptCheck,
  bounce: testBounce,
  "auth-check": authCheck,
  "m3-status": m3Status,
  "push-settings": testPushSettings,
  "test-email": testTestEmail,
  "check-contacts": testCheckContacts,
  "m7-controls": testM7Controls,
};

const cmd = process.argv[2];
if (!commands[cmd]) fail(`usage: node scripts/live-test.mjs <${Object.keys(commands).join("|")}>`);
await commands[cmd]();
console.log(failures ? `\n${failures} check(s) FAILED` : "\nall checks passed");
process.exit(failures ? 1 : 0);
