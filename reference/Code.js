"use strict";
var Striker = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // apps-script/src/main.ts
  var main_exports = {};
  __export(main_exports, {
    doPost: () => doPost,
    limits: () => limits,
    onOpen: () => onOpen,
    strikerNewSecret: () => strikerNewSecret,
    strikerPause: () => strikerPause,
    strikerResume: () => strikerResume,
    strikerSetup: () => strikerSetup,
    strikerShowStatus: () => strikerShowStatus,
    strikerTick: () => strikerTick
  });

  // shared/limits.ts
  var MAX_DAILY_SENDS = 70;
  var DEFAULT_DAILY_SENDS = 40;
  var MIN_GAP_MINUTES = 5;
  var DEFAULT_GAP_RANGE_MINUTES = [5, 6];
  var DEFAULT_SEND_DAYS = [1, 2, 3, 4, 5];
  var DEFAULT_WINDOW_START = "09:00";
  var DEFAULT_WINDOW_END = "17:00";
  var DEFAULT_SEND_WINDOW = {
    days: DEFAULT_SEND_DAYS,
    start: DEFAULT_WINDOW_START,
    end: DEFAULT_WINDOW_END,
    fallbackTimeZone: null
  };
  function clampSendSettings(input = {}) {
    const dailySends = clampDailySends(input.dailySends);
    return {
      dailySends,
      dailySendsMin: isFiniteNumber(input.dailySendsMin) ? Math.min(dailySends, clampDailySends(input.dailySendsMin)) : dailySends,
      gapRangeMinutes: clampGapRange(input.gapRangeMinutes),
      sendWindow: clampSendWindow(input.sendWindow)
    };
  }
  function clampSendWindow(value) {
    const input = isRecord(value) ? value : {};
    const [start, end] = clampWindowHours(input.start, input.end);
    return {
      days: clampDays(input.days),
      start,
      end,
      fallbackTimeZone: isValidTimeZone(input.fallbackTimeZone) ? input.fallbackTimeZone : null
    };
  }
  function clampDays(value) {
    if (!Array.isArray(value)) return DEFAULT_SEND_DAYS;
    const days = [...new Set(value)].filter((d) => DEFAULT_SEND_DAYS.includes(d)).sort((a, b) => a - b);
    return days.length > 0 ? days : DEFAULT_SEND_DAYS;
  }
  function clampWindowHours(start, end) {
    const earliest = parseTime(DEFAULT_WINDOW_START);
    const latest = parseTime(DEFAULT_WINDOW_END);
    const s = Math.max(earliest, parseTime(start) ?? earliest);
    const e = Math.min(latest, parseTime(end) ?? latest);
    if (s >= e) return [DEFAULT_WINDOW_START, DEFAULT_WINDOW_END];
    return [formatTime(s), formatTime(e)];
  }
  function parseTime(value) {
    if (typeof value !== "string") return null;
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
  }
  function formatTime(minutes) {
    const hh = String(Math.floor(minutes / 60)).padStart(2, "0");
    const mm = String(minutes % 60).padStart(2, "0");
    return `${hh}:${mm}`;
  }
  function isValidTimeZone(value) {
    if (typeof value !== "string" || value.trim() === "") return false;
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }
  function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
  function clampDailySends(value) {
    if (!isFiniteNumber(value)) return DEFAULT_DAILY_SENDS;
    return Math.min(MAX_DAILY_SENDS, Math.max(1, Math.floor(value)));
  }
  function clampGapRange(value) {
    if (!Array.isArray(value) || value.length !== 2 || !isFiniteNumber(value[0]) || !isFiniteNumber(value[1])) {
      return DEFAULT_GAP_RANGE_MINUTES;
    }
    const low = Math.max(MIN_GAP_MINUTES, Math.min(value[0], value[1]));
    const high = Math.max(low, value[0], value[1]);
    return [low, high];
  }
  function isFiniteNumber(value) {
    return typeof value === "number" && Number.isFinite(value);
  }

  // shared/connection.ts
  var DOMAIN = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+";
  var MACROS = `(?:macros|a/macros/${DOMAIN})`;
  var WEBAPP_URL_PATTERN = new RegExp(`^https://script\\.google\\.com/${MACROS}/s/[A-Za-z0-9_-]{20,}/exec$`);
  var DEV_URL_PATTERN = new RegExp(`^https://script\\.google\\.com/${MACROS}/s/[^/?#]+/dev(?:[?#].*)?$`);
  var SECRET_PATTERN = /^[0-9a-f]{64}$/;
  var CONNECTION_CODE_PREFIX = "striker1.";
  function isValidWebAppUrl(value) {
    return typeof value === "string" && WEBAPP_URL_PATTERN.test(value);
  }
  function isValidSecret(value) {
    return typeof value === "string" && SECRET_PATTERN.test(value);
  }
  function webAppUrlProblem(raw) {
    const value = (raw ?? "").trim();
    if (value === "") return "empty";
    if (isValidWebAppUrl(value)) return null;
    if (DEV_URL_PATTERN.test(value)) return "dev";
    return "invalid";
  }
  var WHERE_TO_FIND = "In Apps Script, open Deploy → Manage deployments, select the web app and copy its Web app URL (it ends in /exec). Paste it into the Settings tab, row WEBAPP_URL, then run Striker → Set up / repair again.";
  var WEBAPP_URL_HELP = {
    empty: `Paste your web app URL first. ${WHERE_TO_FIND}`,
    dev: `WEBAPP_URL is the /dev test URL, which only works for you in the editor. ${WHERE_TO_FIND}`,
    invalid: `WEBAPP_URL isn't a web app URL (https://script.google.com/macros/s/…/exec, or …/a/macros/<your domain>/s/…/exec for Google Workspace). ${WHERE_TO_FIND}`
  };
  var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  function encodeAscii(text) {
    let out = "";
    for (let i = 0; i < text.length; i += 3) {
      const a = text.charCodeAt(i);
      const b = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
      const c = i + 2 < text.length ? text.charCodeAt(i + 2) : 0;
      const n = a << 16 | b << 8 | c;
      out += B64.charAt(n >> 18 & 63) + B64.charAt(n >> 12 & 63);
      if (i + 1 < text.length) out += B64.charAt(n >> 6 & 63);
      if (i + 2 < text.length) out += B64.charAt(n & 63);
    }
    return out;
  }
  function formatConnectionCode(url, secret) {
    if (!isValidWebAppUrl(url) || !isValidSecret(secret)) throw new Error("invalid_connection");
    return CONNECTION_CODE_PREFIX + encodeAscii(JSON.stringify({ u: url, s: secret }));
  }
  function maskEmail(email) {
    const at = email.lastIndexOf("@");
    if (at < 1) return "•••";
    return `${email[0]}•••${email.slice(at)}`;
  }

  // shared/statusText.ts
  var PAUSE_HELP = {
    user: "Paused by you.",
    quota: "Paused: Google reported a sending limit. Resume tomorrow.",
    auth: "Paused: authorization was revoked. Run Striker → Set up / repair to re-authorize, then resume.",
    bounces: "Paused: 3 or more of the last 20 emails bounced. Check your contact list before resuming."
  };
  var AUTHORIZATION_HELP = "Google access is incomplete: an update needs a permission you haven't granted yet. Open the Sheet → Striker → Set up / repair and allow access.";
  var DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  function formatDays(days) {
    const sorted = [...days].sort((a, b) => a - b);
    const name = (d) => DAY_NAMES[d] ?? String(d);
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const consecutive = sorted.length > 2 && sorted.every((d, i) => i === 0 || d === (sorted[i - 1] ?? -1) + 1);
    if (consecutive && first !== void 0 && last !== void 0) return `${name(first)}–${name(last)}`;
    return sorted.map(name).join(", ");
  }
  function formatWindow(window, withTimeZone) {
    const base = `${formatDays(window.days)} ${window.start}–${window.end}`;
    return withTimeZone ? `${base}, ${window.timeZone} for recipients without a time zone` : base;
  }
  function formatClock(iso, timeZone) {
    return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone }).format(
      new Date(iso)
    );
  }
  function statusLine(s, opts = {}) {
    if (s.paused) return PAUSE_HELP[s.pauseReason ?? "user"];
    switch (s.idleReason) {
      case null:
        return "Sending: next email within a minute.";
      case "waiting for gap":
        return s.nextSendAt ? `Sending: next email at ${formatClock(s.nextSendAt, opts.timeZone)}.` : "Sending: next email within a minute.";
      case "outside window":
        return `Waiting for the sending window (${formatWindow(s.window, opts.windowTimeZone ?? false)}).`;
      case "cap reached":
        if (s.capFreesAt === void 0) return `Daily limit reached (${s.sentToday}/${s.dailyCap}). Continues tomorrow.`;
        return s.capFreesAt ? `Daily limit reached (${s.sentToday}/${s.dailyCap} in the last 24 hours). Continues at ${formatClock(s.capFreesAt, opts.timeZone)}.` : `Daily limit reached (${s.sentToday}/${s.dailyCap} in the last 24 hours).`;
      case "google limit":
        return s.googleLimitUntil ? `Google's daily limit reached, continues automatically (next try at ${formatClock(s.googleLimitUntil, opts.timeZone)}).` : "Google's daily limit reached, continues automatically.";
      case "nothing queued":
        return "Nothing to send.";
      case "paused":
        return PAUSE_HELP[s.pauseReason ?? "user"];
    }
  }
  function uncertainWarning(uncertain) {
    if (uncertain <= 0) return null;
    const n = uncertain === 1 ? "1 email" : `${uncertain} emails`;
    return `${n} may or may not have gone out. Striker won't retry them. Check Gmail Sent, then mark them in the Queue tab.`;
  }
  var WATCHDOG_MINUTES = 30;
  function duration(minutes) {
    if (minutes < 120) return `${minutes} minutes`;
    const hours = Math.floor(minutes / 60);
    return hours < 48 ? `${hours} hours` : `${Math.floor(hours / 24)} days`;
  }
  function watchdogWarning(s, now) {
    if (s.paused || !s.lastRunAt) return null;
    if (s.idleReason !== null && s.idleReason !== "waiting for gap") return null;
    const at = Date.parse(s.lastRunAt);
    if (Number.isNaN(at)) return null;
    const minutes = Math.floor((now.getTime() - at) / 6e4);
    if (minutes < WATCHDOG_MINUTES) return null;
    return `The sender hasn't run for ${duration(minutes)}, and emails are waiting. Open your Sheet → Striker → Set up / repair to restart its timer. If it still doesn't run, open Extensions → Apps Script → Executions and look for errors: Google may have stopped it for today after too much run time.`;
  }

  // apps-script/src/logic/gap.ts
  var MINUTE_MS = 6e4;
  function computeNextSendAt(fromMs, gapRangeMinutes, random = Math.random) {
    const [low, high] = clampSendSettings({ gapRangeMinutes }).gapRangeMinutes;
    const r = Math.min(Math.max(random(), 0), 1);
    const minutes = Math.max(MIN_GAP_MINUTES, low + r * (high - low));
    return fromMs + Math.ceil(minutes * MINUTE_MS);
  }
  function gapPassed(nowMs, nextSendAtMs) {
    return nextSendAtMs === null || !Number.isFinite(nextSendAtMs) || nowMs >= nextSendAtMs;
  }

  // shared/email.ts
  function normalizeEmail(value) {
    return value.trim().toLowerCase();
  }
  var EMAIL_RE = /^[^\s@<>(),;:"[\]\\]+@[^\s@<>(),;:"[\]\\]+\.[^\s@<>(),;:"[\]\\.]{2,}$/;
  function isValidEmail(value) {
    return typeof value === "string" && value.length <= 254 && EMAIL_RE.test(value.trim());
  }

  // apps-script/src/logic/allowlist.ts
  function isDevModeOn(value) {
    if (value === false) return false;
    return !(typeof value === "string" && value.trim().toUpperCase() === "FALSE");
  }
  function parseAllowlist(value) {
    if (typeof value !== "string") return /* @__PURE__ */ new Set();
    return new Set(
      value.split(/[\s,;]+/).filter((v) => isValidEmail(v)).map(normalizeEmail)
    );
  }
  function isAllowedRecipient(to, devMode, allowlist) {
    if (!devMode) return true;
    return allowlist.has(normalizeEmail(to));
  }

  // apps-script/src/logic/settings.ts
  var DEFAULT_SETTINGS_ROWS = [
    ["WEBAPP_URL", "", "Paste your web app URL here after deploying: Deploy → Manage deployments → Web app URL (ends in /exec)."],
    ["DEV_MODE", "TRUE", "While TRUE, only DEV_ALLOWLIST addresses receive mail. Set to FALSE by hand to send for real."],
    ["DEV_ALLOWLIST", "", "Addresses you own, separated by commas."],
    ["DAILY_SENDS", String(DEFAULT_DAILY_SENDS), `Most emails per day. Maximum ${MAX_DAILY_SENDS}.`],
    ["DAILY_SENDS_MIN", String(DEFAULT_DAILY_SENDS), "Fewest emails per day. Each day a random total between this and DAILY_SENDS is picked; the same number = a fixed total."],
    ["GAP_MIN", String(DEFAULT_GAP_RANGE_MINUTES[0]), `Minutes between sends, lower bound. Minimum ${MIN_GAP_MINUTES}.`],
    ["GAP_MAX", String(DEFAULT_GAP_RANGE_MINUTES[1]), "Minutes between sends, upper bound."],
    ["WINDOW_DAYS", DEFAULT_SEND_DAYS.join(","), "Days to send (1 = Monday ... 5 = Friday). Weekdays only."],
    ["WINDOW_START", DEFAULT_WINDOW_START, `Earliest send time, HH:MM. Not before ${DEFAULT_WINDOW_START}.`],
    ["WINDOW_END", DEFAULT_WINDOW_END, `Sending stops at this time, HH:MM. Not after ${DEFAULT_WINDOW_END}.`],
    ["FALLBACK_TZ", "", "Time zone when the recipient's is unknown, e.g. Europe/London. Blank = this Sheet's time zone."],
    ["ALERT_EMAIL", "TRUE", "TRUE: email you (only you) when the sender pauses itself; at most one per pause, counts toward the daily limit."]
  ];
  function isAlertEmailOn(value) {
    return !/^\s*(false|no|off|0)\s*$/i.test(value ?? "");
  }
  function num(value) {
    if (value === void 0 || value.trim() === "") return void 0;
    const n = Number(value);
    return Number.isFinite(n) ? n : void 0;
  }
  function parseSettings(values) {
    const days = values.WINDOW_DAYS?.trim() ? values.WINDOW_DAYS.split(/[\s,;]+/).filter(Boolean).map(Number) : void 0;
    const gapMin = num(values.GAP_MIN);
    const gapMax = num(values.GAP_MAX);
    return {
      send: clampSendSettings({
        dailySends: num(values.DAILY_SENDS),
        dailySendsMin: num(values.DAILY_SENDS_MIN),
        gapRangeMinutes: [gapMin ?? DEFAULT_GAP_RANGE_MINUTES[0], gapMax ?? DEFAULT_GAP_RANGE_MINUTES[1]],
        sendWindow: {
          days,
          start: values.WINDOW_START?.trim(),
          end: values.WINDOW_END?.trim(),
          fallbackTimeZone: values.FALLBACK_TZ?.trim() || null
        }
      }),
      devMode: isDevModeOn(values.DEV_MODE),
      allowlist: parseAllowlist(values.DEV_ALLOWLIST),
      alertEmail: isAlertEmailOn(values.ALERT_EMAIL)
    };
  }
  function settingsToCells(send) {
    return {
      DAILY_SENDS: String(send.dailySends),
      GAP_MIN: String(send.gapRangeMinutes[0]),
      GAP_MAX: String(send.gapRangeMinutes[1]),
      WINDOW_DAYS: send.sendWindow.days.join(","),
      WINDOW_START: send.sendWindow.start,
      WINDOW_END: send.sendWindow.end,
      FALLBACK_TZ: send.sendWindow.fallbackTimeZone ?? "",
      DAILY_SENDS_MIN: String(send.dailySendsMin)
    };
  }

  // shared/types.ts
  var QUEUE_STATUSES = [
    "queued",
    // approved and waiting (FR19)
    "scheduled",
    // the row the sender will send next
    "sending",
    // handed to Gmail; outcome not yet recorded
    "sent",
    // accepted by Google (not proof of inbox delivery)
    "failed",
    // permanent error, or temporary errors exhausted retries
    "skipped",
    // not sent on purpose; see statusReason
    "uncertain"
    // may or may not have gone out; held, never retried blindly (NFR09)
  ];
  var STATUS_REASONS = {
    notInDevAllowlist: "skipped: not in dev allowlist",
    excluded: "excluded",
    missingOptOut: "missing opt-out line",
    cancelled: "cancelled",
    invalidRecipient: "invalid recipient",
    retriesExhausted: "temporary errors: retries exhausted",
    unknownError: "unknown send error",
    stuckSending: "interrupted while sending; not found in Sent",
    contentChanged: "content_changed",
    // subject/body no longer match what was approved
    sheetsError: "sheets_error_value",
    // subject/body is a Sheets error such as #ERROR!
    removedByUser: "removed by user",
    // M7: Remove on the Campaign page
    resolvedNotSent: "resolved: not sent",
    // M7: an uncertain row the user marked not sent
    retryRequested: "retry requested"
    // M7: a failed row queued again; Gmail Sent is checked first
  };
  var CHECK_CONTACTS_MAX = 500;
  var OUTCOMES = ["replied", "positive", "interview", "not_now", "opted_out", "bounced"];

  // apps-script/src/digest.ts
  var sha256Hex = (text) => Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8).map((b) => ((b + 256) % 256).toString(16).padStart(2, "0")).join("");

  // apps-script/src/logic/cap.ts
  function dayKey(date, timeZone) {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(date);
  }
  var COUNTED = /* @__PURE__ */ new Set(["sending", "sent", "uncertain"]);
  var DAY_MS = 24 * 60 * 60 * 1e3;
  function countedTimesLast24h(log2, now) {
    const end = now.getTime();
    const first = /* @__PURE__ */ new Map();
    for (const entry of log2) {
      if (!COUNTED.has(entry.status)) continue;
      const at = Date.parse(entry.timestamp);
      if (Number.isNaN(at) || at <= end - DAY_MS || at > end) continue;
      const seen = first.get(entry.queueId);
      if (seen === void 0 || at < seen) first.set(entry.queueId, at);
    }
    return [...first.values()].sort((a, b) => a - b);
  }
  function countSendsLast24h(log2, now) {
    return countedTimesLast24h(log2, now).length;
  }
  function capFreesAtMs(log2, now, dailyCap) {
    const times = countedTimesLast24h(log2, now);
    const cap = Math.min(clampSendSettings({ dailySends: dailyCap }).dailySends, MAX_DAILY_SENDS);
    if (times.length < cap) return null;
    return times[times.length - cap] + DAY_MS;
  }
  function capReached(sendsToday, dailyCap) {
    const cap = Math.min(clampSendSettings({ dailySends: dailyCap }).dailySends, MAX_DAILY_SENDS);
    return sendsToday >= cap;
  }
  function dailyTotal(send, day, seed, digest) {
    const { dailySends: max, dailySendsMin: min } = clampSendSettings(send);
    if (min >= max) return max;
    const n = Number.parseInt(digest(`${seed}|${day}`).slice(0, 8), 16);
    return min + (Number.isFinite(n) ? n : 0) % (max - min + 1);
  }

  // apps-script/src/logic/secret.ts
  var MIN_SECRET_LENGTH = 32;
  function secretFromUuids(a, b) {
    const secret = `${a}${b}`.replace(/-/g, "").toLowerCase();
    if (!/^[0-9a-f]+$/.test(secret) || secret.length < MIN_SECRET_LENGTH) throw new Error("weak_secret");
    return secret;
  }
  function secretsMatch(given, stored) {
    if (typeof given !== "string" || typeof stored !== "string") return false;
    if (stored.length < MIN_SECRET_LENGTH) return false;
    let diff = given.length ^ stored.length;
    for (let i = 0; i < stored.length; i++) {
      diff |= (given.charCodeAt(i) || 0) ^ stored.charCodeAt(i);
    }
    return diff === 0;
  }

  // apps-script/src/state.ts
  var KEY = {
    secret: "SECRET",
    paused: "PAUSED",
    pauseReason: "PAUSE_REASON",
    nextSendAt: "NEXT_SEND_AT",
    bounceAckAt: "BOUNCE_ACK_AT",
    pausedAt: "PAUSED_AT",
    alertedPauseAt: "ALERTED_PAUSE_AT",
    dailySeed: "DAILY_SEED",
    nextRunAt: "NEXT_RUN_AT",
    lastRunAt: "LAST_RUN_AT",
    googleLimitUntil: "GOOGLE_LIMIT_UNTIL",
    archivedOn: "ARCHIVED_ON"
  };
  var PAUSE_REASONS = ["user", "quota", "auth", "bounces"];
  function props() {
    return PropertiesService.getScriptProperties();
  }
  function readMs(key) {
    const raw = props().getProperty(key);
    const n = raw === null ? Number.NaN : Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  function getSecret() {
    return props().getProperty(KEY.secret);
  }
  function generateSecret() {
    const secret = secretFromUuids(Utilities.getUuid(), Utilities.getUuid());
    props().setProperty(KEY.secret, secret);
    return secret;
  }
  function isPaused() {
    return props().getProperty(KEY.paused) === "true";
  }
  function getPauseReason() {
    const r = props().getProperty(KEY.pauseReason);
    return r !== null && PAUSE_REASONS.includes(r) ? r : null;
  }
  function pause(reason) {
    props().setProperties({ [KEY.paused]: "true", [KEY.pauseReason]: reason, [KEY.pausedAt]: String(Date.now()) });
  }
  function claimPauseAlert() {
    const at = props().getProperty(KEY.pausedAt);
    if (at === null || props().getProperty(KEY.alertedPauseAt) === at) return false;
    props().setProperty(KEY.alertedPauseAt, at);
    return true;
  }
  function resume(nowMs, nextSendAtMs) {
    props().setProperties({
      [KEY.paused]: "false",
      [KEY.pauseReason]: "",
      [KEY.nextSendAt]: String(nextSendAtMs),
      [KEY.bounceAckAt]: String(nowMs)
    });
  }
  function getNextSendAt() {
    return readMs(KEY.nextSendAt);
  }
  function setNextSendAt(ms) {
    props().setProperty(KEY.nextSendAt, String(ms));
  }
  function getBounceAckAt() {
    return readMs(KEY.bounceAckAt) ?? 0;
  }
  function getDailySeed() {
    const existing = props().getProperty(KEY.dailySeed);
    if (existing) return existing;
    const seed = Utilities.getUuid();
    props().setProperty(KEY.dailySeed, seed);
    return seed;
  }
  function getNextRunAt() {
    return readMs(KEY.nextRunAt);
  }
  function finishRun(nowMs, nextRunAtMs) {
    props().setProperty(KEY.lastRunAt, String(nowMs));
    if (nextRunAtMs === null) props().deleteProperty(KEY.nextRunAt);
    else props().setProperty(KEY.nextRunAt, String(nextRunAtMs));
  }
  function wakeNow() {
    props().deleteProperty(KEY.nextRunAt);
  }
  function getLastRunAt() {
    return readMs(KEY.lastRunAt);
  }
  function getGoogleLimitUntil() {
    return readMs(KEY.googleLimitUntil);
  }
  function holdForGoogleLimit(untilMs) {
    props().setProperty(KEY.googleLimitUntil, String(untilMs));
  }
  function getArchivedOn() {
    return props().getProperty(KEY.archivedOn);
  }
  function setArchivedOn(day) {
    props().setProperty(KEY.archivedOn, day);
  }

  // apps-script/src/dailyCap.ts
  function todaysCap(settings, now, timeZone) {
    return dailyTotal(settings.send, dayKey(now, timeZone), getDailySeed(), sha256Hex);
  }

  // shared/optout.ts
  var DEFAULT_OPT_OUT_LINE = "If the timing isn't right, just let me know and I'll hold off for now.";
  var OPT_OUT_LINE = DEFAULT_OPT_OUT_LINE;
  var LEGACY_OPT_OUT_LINES = [
    "If this isn't relevant, just let me know and I won't follow up.",
    // 1.5.0 – 1.6.0
    "If you'd prefer not to hear from me again, just reply 'no thanks' and I won't contact you further."
    // before 1.5.0
  ];
  var MAX_OPT_OUT_LINE_LENGTH = 200;
  var OPT_OUT_OFF = "-";
  function normalize(text) {
    return text.replace(/\s+/g, " ").trim();
  }
  var BUILT_IN = [DEFAULT_OPT_OUT_LINE, ...LEGACY_OPT_OUT_LINES].map(normalize);
  function optOutLineProblem(line) {
    if (typeof line !== "string" || normalize(line) === "") return "Write an opt-out line.";
    if (/[\r\n]/.test(line.trim())) return "Keep the opt-out line on one line.";
    if (normalize(line).length > MAX_OPT_OUT_LINE_LENGTH) return `Keep the opt-out line under ${MAX_OPT_OUT_LINE_LENGTH} characters.`;
    if (!/\p{L}{2,}/u.test(line)) return "Write the opt-out line in words.";
    return null;
  }
  function cleanOptOutLine(line) {
    return optOutLineProblem(line) === null ? normalize(line) : "";
  }
  function isOptOutLine(line, custom = "") {
    const n = normalize(line);
    if (n === "") return false;
    if (BUILT_IN.includes(n)) return true;
    const c = cleanOptOutLine(custom);
    return c !== "" && n === c;
  }
  function hasOptOutLine(body, custom = "") {
    if (typeof body !== "string") return false;
    return body.split(/\r?\n/).some((l) => isOptOutLine(l, custom));
  }
  function optOutSatisfied(body, line = "") {
    if (line === OPT_OUT_OFF) return true;
    return hasOptOutLine(body, typeof line === "string" ? line : "");
  }

  // apps-script/src/logic/pauseAlert.ts
  var PAUSE_ALERT_CODE = "pause_alert";
  function pauseAlertId(now) {
    return `alert-${now.toISOString()}`;
  }
  var WHY = {
    quota: "Gmail's sending limit was reached.",
    auth: "The sender lost permission to send from this account.",
    bounces: "Several recent emails bounced."
  };
  function buildPauseAlert(reason) {
    return {
      subject: "Striker paused sending",
      body: [
        `Your Striker sender paused itself. ${WHY[reason]}`,
        "",
        "Nothing more will be sent until you resume. Open the Striker extension to see what happened and what to do.",
        "",
        "You get at most one of these emails per pause. Turn them off with ALERT_EMAIL in your Sheet's Settings tab or in the extension's Settings.",
        "",
        OPT_OUT_LINE
      ].join("\n")
    };
  }

  // apps-script/src/logic/html.ts
  function escapeHtml(text) {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function plainToHtml(body) {
    return body.replace(/\r\n?/g, "\n").split(/\n[ \t]*\n+/).map((p) => p.replace(/^\n+|\n+$/g, "")).filter((p) => p.trim() !== "").map((p) => `<p>${p.split("\n").map(escapeHtml).join("<br>")}</p>`).join("\n");
  }

  // shared/fromName.ts
  var MAX_FROM_NAME_LENGTH = 60;
  function cleanFromName(raw) {
    if (typeof raw !== "string") return "";
    const name = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
    if (name === "" || name.length > MAX_FROM_NAME_LENGTH) return "";
    if (/[<>"@\\]|https?:|www\./i.test(name)) return "";
    if (!/\p{L}/u.test(name)) return "";
    return name;
  }

  // apps-script/src/sender.ts
  function sendEmail(to, subject, body, fromName = "") {
    const name = cleanFromName(fromName);
    GmailApp.sendEmail(to, subject, body, name ? { htmlBody: plainToHtml(body), name } : { htmlBody: plainToHtml(body) });
  }
  function ownerEmail() {
    try {
      return Session.getEffectiveUser().getEmail() ?? "";
    } catch {
      return null;
    }
  }
  function gmailDate(ms) {
    const d = new Date(ms - 24 * 60 * 60 * 1e3);
    return `${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
  }
  function foundInSent(to, subject, sinceMs) {
    const addr = to.toLowerCase();
    const threads = GmailApp.search(`in:sent to:${addr} after:${gmailDate(sinceMs)}`, 0, 20);
    return threads.some(
      (thread) => thread.getMessages().some(
        (m) => m.getDate().getTime() >= sinceMs - 6e4 && m.getSubject() === subject && m.getTo().toLowerCase().includes(addr)
      )
    );
  }
  function recentBounces() {
    const threads = GmailApp.search("from:(mailer-daemon OR postmaster) newer_than:7d", 0, 30);
    const out = [];
    for (const thread of threads) {
      for (const m of thread.getMessages()) {
        if (!/mailer-daemon|postmaster/i.test(m.getFrom())) continue;
        out.push({ date: m.getDate().getTime(), text: m.getPlainBody().slice(0, 2e4) });
      }
    }
    return out;
  }

  // apps-script/src/logic/cells.ts
  var RISKY_START = /^[=+\-@\t\r]/;
  function escapeCell(value) {
    return RISKY_START.test(value) ? `'${value}` : value;
  }
  function unescapeCell(value) {
    return value.startsWith("'") && RISKY_START.test(value.slice(1)) ? value.slice(1) : value;
  }
  var SHEETS_ERROR = /^#(ERROR!|REF!|NAME\?|VALUE!|N\/A|DIV\/0!|NUM!|NULL!|SPILL!|CALC!)$/;
  function isSheetsError(value) {
    return typeof value === "string" && SHEETS_ERROR.test(value.trim());
  }

  // apps-script/src/logic/rows.ts
  var QUEUE_COLUMNS = [
    "id",
    "campaignId",
    "batchId",
    "approvedAt",
    "to",
    "recipientTimeZone",
    "subject",
    "body",
    "status",
    "statusReason",
    "attempts",
    "scheduledAt",
    "sentAt",
    "updatedAt",
    "contentHash",
    // FR19: hash of the approved subject + body
    "fromName",
    // 1.5.0: From display name (the signature's first line); "" = the account's name
    "optOutLine",
    // 1.7.0: the user's opt-out line for this email ("" = only the built-in lines; 1.12.0: "-" = turned off); in the content hash
    "sendNowAt"
    // 1.8.0: when the user chose Send now ("" = the normal schedule); applies on that day only
  ];
  var LOG_COLUMNS = ["timestamp", "queueId", "to", "status", "code"];
  var EXCLUSION_COLUMNS = ["value", "addedAt", "source"];
  var SETTINGS_COLUMNS = ["key", "value", "note"];
  var CONTACTED_COLUMNS = ["to", "status", "at"];
  function rowToArray(columns, row) {
    return columns.map((c) => row[c] ?? "");
  }
  function arrayToRow(columns, values) {
    const row = {};
    columns.forEach((c, i) => {
      row[c] = values[i] == null ? "" : String(values[i]);
    });
    return row;
  }
  function isPending(status) {
    return status === "queued" || status === "scheduled";
  }

  // apps-script/src/logic/outcomes.ts
  var OUTCOME_COLUMNS = ["timestamp", "to", "campaignId", "outcome", "action", "source"];
  function isOutcome(v) {
    return typeof v === "string" && OUTCOMES.includes(v);
  }
  var IMPLIES = {
    positive: ["replied"],
    not_now: ["replied"],
    // 1.7.0: a "not now" answer is a reply
    interview: ["positive", "replied"]
  };
  function expandChange(outcome, action) {
    if (action === "add") return [outcome, ...IMPLIES[outcome] ?? []];
    const dependents = Object.keys(IMPLIES).filter((k) => IMPLIES[k].includes(outcome));
    return [outcome, ...dependents];
  }
  function foldOutcomes(entries) {
    const state = /* @__PURE__ */ new Map();
    for (const e of entries) {
      if (!isOutcome(e.outcome) || e.action !== "add" && e.action !== "remove" || !isValidEmail(e.to)) continue;
      const to = normalizeEmail(e.to);
      const s = state.get(to) ?? { set: /* @__PURE__ */ new Map(), at: "", notNowAt: "" };
      s.set.set(e.outcome, e.action === "add");
      if (e.outcome === "not_now") s.notNowAt = e.action === "add" ? e.timestamp : "";
      if (e.timestamp > s.at) s.at = e.timestamp;
      state.set(to, s);
    }
    const out = /* @__PURE__ */ new Map();
    for (const [to, s] of state) {
      const outcomes = OUTCOMES.filter((o) => s.set.get(o));
      if (outcomes.length) out.set(to, { to, outcomes, at: s.at, ...s.set.get("not_now") && s.notNowAt ? { notNowAt: s.notNowAt } : {} });
    }
    return out;
  }
  function changeEntries(current, to, outcome, action, campaignId, source, nowIso) {
    const has = new Set(current);
    return expandChange(outcome, action).filter((o) => action === "add" ? !has.has(o) : has.has(o)).map((o) => ({ timestamp: nowIso, to, campaignId, outcome: o, action, source }));
  }

  // apps-script/src/logic/archive.ts
  var ARCHIVE_AFTER_MS = 14 * 24 * 60 * 60 * 1e3;
  function archivable(row, nowMs) {
    const finished = row.status === "sent" || row.status === "skipped" && row.statusReason === STATUS_REASONS.cancelled;
    if (!finished) return false;
    const at = Date.parse(row.updatedAt || row.sentAt || "");
    return !Number.isNaN(at) && nowMs - at > ARCHIVE_AFTER_MS;
  }
  function withArchive(queue, archive) {
    const ids = new Set(queue.map((r) => r.id));
    return [...queue, ...archive.filter((r) => !ids.has(r.id))];
  }

  // apps-script/src/sheet.ts
  var TABS = {
    queue: "Queue",
    log: "SendLog",
    exclusions: "Exclusions",
    settings: "Settings",
    outcomes: "Outcomes",
    contacted: "Contacted",
    /** 1.10.0: old finished Queue rows (logic/archive.ts). */
    archive: "QueueArchive"
  };
  var HEADERS = {
    [TABS.queue]: QUEUE_COLUMNS,
    [TABS.log]: LOG_COLUMNS,
    [TABS.exclusions]: EXCLUSION_COLUMNS,
    [TABS.settings]: SETTINGS_COLUMNS,
    [TABS.outcomes]: OUTCOME_COLUMNS,
    [TABS.contacted]: CONTACTED_COLUMNS,
    [TABS.archive]: QUEUE_COLUMNS
  };
  var LOG_TAIL_ROWS = 2e3;
  var PLAIN_TEXT = "@";
  function spreadsheet() {
    return SpreadsheetApp.getActiveSpreadsheet();
  }
  function userTimeZone() {
    return spreadsheet().getSpreadsheetTimeZone();
  }
  function ensureSheets() {
    for (const [name, header] of Object.entries(HEADERS)) {
      let sheet = spreadsheet().getSheetByName(name);
      if (!sheet) sheet = spreadsheet().insertSheet(name);
      if (sheet.getLastRow() === 0) {
        writeRows(sheet, 1, [header]);
        sheet.setFrozenRows(1);
      } else if (sheet.getLastColumn() < header.length) {
        writeRows(sheet, 1, [header]);
      }
    }
    const settings = tab(TABS.settings);
    const present = new Set(Object.keys(readSettings()));
    const missing = DEFAULT_SETTINGS_ROWS.filter(([key]) => !present.has(key));
    if (missing.length > 0) {
      writeRows(settings, settings.getLastRow() + 1, missing.map((r) => [...r]));
    }
  }
  function tab(name) {
    const sheet = spreadsheet().getSheetByName(name);
    if (sheet) return sheet;
    ensureSheets();
    return spreadsheet().getSheetByName(name);
  }
  function writeRows(sheet, startRow, rows) {
    if (rows.length === 0) return;
    const range = sheet.getRange(startRow, 1, rows.length, rows[0].length);
    range.setNumberFormat(PLAIN_TEXT);
    range.setValues(rows.map((r) => r.map(escapeCell)));
  }
  function readBody(sheet, columns, fromRow = 2) {
    const last = sheet.getLastRow();
    if (last < fromRow) return [];
    return sheet.getRange(fromRow, 1, last - fromRow + 1, columns).getDisplayValues().map((r) => r.map(unescapeCell));
  }
  function readQueue() {
    return readBody(tab(TABS.queue), QUEUE_COLUMNS.length).map((v) => arrayToRow(QUEUE_COLUMNS, v));
  }
  function readArchive() {
    const sheet = spreadsheet().getSheetByName(TABS.archive);
    return sheet ? readBody(sheet, QUEUE_COLUMNS.length).map((v) => arrayToRow(QUEUE_COLUMNS, v)) : [];
  }
  function readAllQueue() {
    return withArchive(readQueue(), readArchive());
  }
  function archiveQueueRows(goes) {
    const rows = readQueue().filter(goes);
    if (rows.length === 0) return 0;
    const archive = tab(TABS.archive);
    writeRows(archive, archive.getLastRow() + 1, rows.map((r) => rowToArray(QUEUE_COLUMNS, r)));
    const ids = new Set(rows.map((r) => r.id));
    return deleteRowsWhere(TABS.queue, (r) => ids.has(r.id ?? ""));
  }
  function unarchiveQueueRow(row) {
    appendQueueRows([row]);
    deleteRowsWhere(TABS.archive, (r) => r.id === row.id);
  }
  function writeQueueRow(index, row) {
    writeRows(tab(TABS.queue), index + 2, [rowToArray(QUEUE_COLUMNS, row)]);
  }
  function appendQueueRows(rows) {
    const sheet = tab(TABS.queue);
    writeRows(sheet, sheet.getLastRow() + 1, rows.map((r) => rowToArray(QUEUE_COLUMNS, r)));
  }
  function readLog() {
    const sheet = tab(TABS.log);
    const from = Math.max(2, sheet.getLastRow() - LOG_TAIL_ROWS + 1);
    return readBody(sheet, LOG_COLUMNS.length, from).map((v) => arrayToRow(LOG_COLUMNS, v));
  }
  function appendLog(entry) {
    const sheet = tab(TABS.log);
    writeRows(sheet, sheet.getLastRow() + 1, [rowToArray(LOG_COLUMNS, entry)]);
  }
  function readExclusions() {
    return readBody(tab(TABS.exclusions), 1).map((v) => v[0] ?? "").filter((v) => v.trim() !== "");
  }
  function appendExclusion(value, source, nowIso) {
    const sheet = tab(TABS.exclusions);
    writeRows(sheet, sheet.getLastRow() + 1, [[value, nowIso, source]]);
  }
  function readOutcomes() {
    return readBody(tab(TABS.outcomes), OUTCOME_COLUMNS.length).map((v) => arrayToRow(OUTCOME_COLUMNS, v));
  }
  function appendOutcomes(entries) {
    const sheet = tab(TABS.outcomes);
    writeRows(sheet, sheet.getLastRow() + 1, entries.map((e) => rowToArray(OUTCOME_COLUMNS, e)));
  }
  function readContacted() {
    return readBody(tab(TABS.contacted), CONTACTED_COLUMNS.length).map((v) => arrayToRow(CONTACTED_COLUMNS, v));
  }
  function appendContacted(entries) {
    const sheet = tab(TABS.contacted);
    writeRows(sheet, sheet.getLastRow() + 1, entries.map((e) => rowToArray(CONTACTED_COLUMNS, e)));
  }
  var COLUMNS_OF = {
    [TABS.queue]: QUEUE_COLUMNS,
    [TABS.archive]: QUEUE_COLUMNS,
    [TABS.log]: LOG_COLUMNS,
    [TABS.outcomes]: OUTCOME_COLUMNS,
    [TABS.contacted]: CONTACTED_COLUMNS
  };
  function deleteRowsWhere(name, goes) {
    const sheet = tab(name);
    const columns = COLUMNS_OF[name];
    const picked = [];
    readBody(sheet, columns.length).forEach((values, i) => {
      if (goes(arrayToRow(columns, values))) picked.push(i + 2);
    });
    if (picked.length === 0) return 0;
    if (sheet.getMaxRows() <= sheet.getLastRow()) sheet.insertRowsAfter(sheet.getMaxRows(), 1);
    for (let end = picked.length - 1; end >= 0; ) {
      let start = end;
      while (start > 0 && picked[start - 1] === picked[start] - 1) start--;
      sheet.deleteRows(picked[start], end - start + 1);
      end = start - 1;
    }
    return picked.length;
  }
  function readSettings() {
    const out = {};
    for (const [key, value] of readBody(tab(TABS.settings), 2)) {
      const k = (key ?? "").trim();
      if (k && !(k in out)) out[k] = value ?? "";
    }
    return out;
  }
  function writeSettings(values) {
    const sheet = tab(TABS.settings);
    const keys = readBody(sheet, 1).map((r) => (r[0] ?? "").trim());
    const appended = [];
    for (const [key, value] of Object.entries(values)) {
      const i = keys.indexOf(key);
      if (i >= 0) {
        const cell = sheet.getRange(i + 2, 2, 1, 1);
        cell.setNumberFormat(PLAIN_TEXT);
        cell.setValues([[escapeCell(value)]]);
      } else {
        appended.push([key, value, DEFAULT_SETTINGS_ROWS.find(([k]) => k === key)?.[2] ?? ""]);
      }
    }
    writeRows(sheet, sheet.getLastRow() + 1, appended);
  }

  // apps-script/src/alert.ts
  function alertPause(reason, settings, now) {
    if (reason === "user" || !settings.alertEmail) return;
    if (!claimPauseAlert()) return;
    const to = ownerEmail();
    if (!to || !isValidEmail(to)) {
      console.log("pause alert: no owner address");
      return;
    }
    if (capReached(countSendsLast24h(readLog(), now), todaysCap(settings, now, userTimeZone()))) {
      console.log("pause alert: cap reached, not sent");
      return;
    }
    const entry = { timestamp: now.toISOString(), queueId: pauseAlertId(now), to, code: PAUSE_ALERT_CODE };
    appendLog({ ...entry, status: "sending" });
    const email = buildPauseAlert(reason);
    try {
      sendEmail(to, email.subject, email.body);
      appendLog({ ...entry, status: "sent" });
      console.log(`pause alert sent: ${reason}`);
    } catch {
      appendLog({ ...entry, status: "uncertain" });
      console.log("pause alert failed");
    }
  }

  // apps-script/src/logic/bounces.ts
  var BOUNCE_LOOKBACK_SENDS = 20;
  var BOUNCE_PAUSE_THRESHOLD = 3;
  var OWNER_CODES = ["test_email", "pause_alert"];
  function recentSentRecipients(log2, n = BOUNCE_LOOKBACK_SENDS) {
    return log2.filter((e) => e.status === "sent" && !OWNER_CODES.includes(e.code)).slice(-n).map((e) => normalizeEmail(e.to));
  }
  function escapeRegExp(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  function countBouncedRecipients(recipients, bounces, ackAtMs) {
    return bouncedRecipients(recipients, bounces, ackAtMs).length;
  }
  function bouncedRecipients(recipients, bounces, ackAtMs) {
    const fresh = bounces.filter((b) => b.date > ackAtMs).map((b) => b.text.toLowerCase());
    const out = [];
    for (const r of new Set(recipients)) {
      const re = new RegExp(`(^|[^a-z0-9._%+-])${escapeRegExp(r)}($|[^a-z0-9.-]|\\.(?![a-z0-9]))`);
      if (fresh.some((t) => re.test(t))) out.push(r);
    }
    return out;
  }
  function bounceThresholdReached(count) {
    return count >= BOUNCE_PAUSE_THRESHOLD;
  }

  // apps-script/src/logic/errors.ts
  var PATTERNS = [
    ["quota", /too many times|limit exceeded|rate limit|quota|exceeded maximum/i],
    ["auth", /authoriz|permission|access denied|access_denied|invalid_grant|not allowed to call/i],
    ["invalid_recipient", /invalid (email|argument|recipient)|no recipient|recipient.*invalid/i],
    ["temporary", /service unavailable|temporar|timed? ?out|try again|backend error|server error/i]
  ];
  function classifyError(error) {
    const message = error instanceof Error ? error.message : String(error ?? "");
    for (const [cls, re] of PATTERNS) {
      if (re.test(message)) return cls;
    }
    return "unknown";
  }
  var MAX_SEND_ATTEMPTS = 3;
  var GOOGLE_LIMIT_RETRY_MS = 60 * 6e4;
  function outcomeForError(cls, attempts) {
    switch (cls) {
      case "quota":
        return { status: "queued", reason: "", pause: null, holdForGoogleLimit: true };
      case "auth":
        return { status: "queued", reason: "", pause: "auth" };
      case "invalid_recipient":
        return { status: "failed", reason: STATUS_REASONS.invalidRecipient, pause: null };
      case "temporary":
        return attempts >= MAX_SEND_ATTEMPTS ? { status: "failed", reason: STATUS_REASONS.retriesExhausted, pause: null } : { status: "queued", reason: "", pause: null };
      case "unknown":
        return { status: "uncertain", reason: STATUS_REASONS.unknownError, pause: null };
    }
  }

  // apps-script/src/logic/integrity.ts
  function contentHash(subject, body, digest, optOutLine = "") {
    return digest(JSON.stringify(optOutLine === "" ? [subject, body] : [subject, body, optOutLine]));
  }
  function contentMatches(row, digest) {
    return row.contentHash !== "" && contentHash(row.subject, row.body, digest, row.optOutLine ?? "") === row.contentHash;
  }

  // apps-script/src/logic/exclusions.ts
  var DOMAIN_RE = /^@[a-z0-9-]+(\.[a-z0-9-]+)+$/;
  function normalizeExclusion(value) {
    if (typeof value !== "string") return null;
    const v = normalizeEmail(value);
    if (DOMAIN_RE.test(v)) return v;
    if (isValidEmail(v)) return v;
    return null;
  }
  function isExcluded(to, exclusions) {
    const addr = normalizeEmail(to);
    const domain = addr.slice(addr.lastIndexOf("@"));
    return exclusions.some((raw) => {
      const e = normalizeExclusion(raw);
      return e !== null && (e === addr || e === domain);
    });
  }

  // shared/textSafety.ts
  var SUBJECT_FORBIDDEN_START = ["=", "+", "-", "@"];
  var BODY_LINE_FORBIDDEN_START = ["=", "+", "@"];
  function startsWithAny(text, chars) {
    const first = text.trimStart().charAt(0);
    return chars.includes(first) ? first : null;
  }
  function subjectProblem(subject) {
    const c = startsWithAny(subject, SUBJECT_FORBIDDEN_START);
    return c ? `Subject can't start with '${c}'. Please rephrase.` : null;
  }
  function bodyProblem(body) {
    const first = startsWithAny(body, ["-"]);
    if (first) return `The email can't start with '${first}'. Please rephrase.`;
    const lines = body.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const c = startsWithAny(lines[i], BODY_LINE_FORBIDDEN_START);
      if (c) return `Line ${i + 1} of the email can't start with '${c}'. Please rephrase.`;
    }
    return null;
  }

  // apps-script/src/logic/queue.ts
  var MAX_ITEMS_PER_REQUEST = 200;
  var MAX_SUBJECT_LENGTH = 200;
  var MAX_BODY_LENGTH = 2e4;
  var MAX_ID_LENGTH = 100;
  function isRecord2(v) {
    return typeof v === "object" && v !== null && !Array.isArray(v);
  }
  function isId(v) {
    return typeof v === "string" && v.trim() !== "" && v.length <= MAX_ID_LENGTH && !/[\r\n]/.test(v);
  }
  function buildQueueRows(payload, existingIds, exclusions, now, digest) {
    if (!isRecord2(payload)) return { error: "invalid_payload" };
    const { batchId, approvedAt, items } = payload;
    if (!isId(batchId)) return { error: "invalid_batch_id" };
    if (typeof approvedAt !== "string" || Number.isNaN(Date.parse(approvedAt))) return { error: "not_approved" };
    if (!Array.isArray(items) || items.length === 0) return { error: "no_items" };
    if (items.length > MAX_ITEMS_PER_REQUEST) return { error: "too_many_items" };
    const nowIso = now.toISOString();
    const seen = new Set(existingIds);
    const rows = [];
    const result = { added: 0, duplicates: [], rejected: [] };
    for (const item of items) {
      const id = isRecord2(item) && isId(item.id) ? item.id.trim() : null;
      if (!isRecord2(item) || id === null) {
        result.rejected.push({ id: "", reason: "invalid_id" });
        continue;
      }
      if (seen.has(id)) {
        result.duplicates.push(id);
        continue;
      }
      const reason = itemProblem(item);
      if (reason) {
        result.rejected.push(reason.message ? { id, reason: reason.code, message: reason.message } : { id, reason: reason.code });
        continue;
      }
      seen.add(id);
      const to = normalizeEmail(item.to);
      const subject = item.subject.trim();
      const body = item.body;
      const optOutLine = item.optOutLine === OPT_OUT_OFF ? OPT_OUT_OFF : cleanOptOutLine(item.optOutLine);
      const excluded = isExcluded(to, exclusions);
      rows.push({
        id,
        campaignId: item.campaignId,
        batchId: batchId.trim(),
        approvedAt: new Date(approvedAt).toISOString(),
        to,
        recipientTimeZone: isValidTimeZone(item.recipientTimeZone) ? item.recipientTimeZone : "",
        subject,
        body,
        status: excluded ? "skipped" : "queued",
        statusReason: excluded ? STATUS_REASONS.excluded : "",
        attempts: "0",
        scheduledAt: "",
        sentAt: "",
        updatedAt: nowIso,
        contentHash: contentHash(subject, body, digest, optOutLine),
        fromName: cleanFromName(item.fromName),
        optOutLine,
        sendNowAt: ""
      });
      result.added++;
    }
    return { rows, result };
  }
  function itemProblem(item) {
    if (!isId(item.campaignId)) return { code: "invalid_campaign_id" };
    if (!isValidEmail(item.to)) return { code: "invalid_recipient" };
    return contentProblem(item);
  }
  function contentProblem(item) {
    const code = (c) => ({ code: c });
    if (typeof item.subject !== "string" || item.subject.trim() === "" || /[\r\n]/.test(item.subject)) {
      return code("invalid_subject");
    }
    if (item.subject.length > MAX_SUBJECT_LENGTH) return code("subject_too_long");
    if (typeof item.body !== "string" || item.body.trim() === "") return code("invalid_body");
    if (item.body.length > MAX_BODY_LENGTH) return code("body_too_long");
    if (isSheetsError(item.subject) || isSheetsError(item.body)) return code("sheets_error_value");
    const subjectMsg = subjectProblem(item.subject);
    if (subjectMsg) return { code: "unsafe_subject_start", message: subjectMsg };
    const bodyMsg = bodyProblem(item.body);
    if (bodyMsg) return { code: "unsafe_body_line_start", message: bodyMsg };
    const custom = item.optOutLine;
    if (custom !== void 0 && custom !== "" && custom !== OPT_OUT_OFF && optOutLineProblem(custom) !== null) return code("invalid_opt_out_line");
    if (!optOutSatisfied(item.body, custom)) return code("missing_opt_out");
    return null;
  }
  function sendableIndices(rows, insideWindow) {
    const out = [];
    rows.forEach((row, i) => {
      if (isPending(row.status) && insideWindow(row)) out.push(i);
    });
    return out;
  }
  function stuckSendingIndices(rows, nowMs, afterMs) {
    const out = [];
    rows.forEach((row, i) => {
      if (row.status !== "sending") return;
      const at = Date.parse(row.updatedAt);
      if (Number.isNaN(at) || nowMs - at >= afterMs) out.push(i);
    });
    return out;
  }
  function countByStatus(rows) {
    const counts = Object.fromEntries(QUEUE_STATUSES.map((s) => [s, 0]));
    for (const row of rows) {
      if (row.status in counts) counts[row.status]++;
    }
    return counts;
  }

  // apps-script/src/logic/window.ts
  var WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  function localDayAndMinutes(now, timeZone) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    }).formatToParts(now);
    const get = (type) => parts.find((p) => p.type === type)?.value ?? "";
    return {
      day: WEEKDAYS.indexOf(get("weekday")),
      minutes: Number(get("hour")) % 24 * 60 + Number(get("minute"))
    };
  }
  function resolveTimeZone(recipientTimeZone, fallbackTimeZone, userTimeZone2) {
    if (isValidTimeZone(recipientTimeZone)) return recipientTimeZone;
    if (isValidTimeZone(fallbackTimeZone)) return fallbackTimeZone;
    return userTimeZone2;
  }
  function isInsideWindow(now, window, timeZone) {
    const safe = clampSendWindow(window);
    const { day, minutes } = localDayAndMinutes(now, timeZone);
    const start = parseTime(safe.start);
    const end = parseTime(safe.end);
    return safe.days.includes(day) && minutes >= start && minutes < end;
  }

  // apps-script/src/logic/sendNow.ts
  var MAX_SEND_NOW_IDS = 200;
  var MIN_GAP_MS = MIN_GAP_MINUTES * 6e4;
  var SEND_STATUSES = /* @__PURE__ */ new Set(["sending", "sent", "uncertain"]);
  function isSendNow(row, now, timeZone) {
    if (!isPending(row.status) || !row.sendNowAt) return false;
    const at = new Date(row.sendNowAt);
    return !Number.isNaN(at.getTime()) && dayKey(at, timeZone) === dayKey(now, timeZone);
  }
  function lastSendMs(log2) {
    let last = null;
    for (const entry of log2) {
      if (!SEND_STATUSES.has(entry.status)) continue;
      const at = Date.parse(entry.timestamp);
      if (!Number.isNaN(at) && (last === null || at > last)) last = at;
    }
    return last;
  }
  function sendNowReadyAt(log2) {
    const last = lastSendMs(log2);
    return last === null ? null : last + MIN_GAP_MS;
  }
  function parseIds(payload) {
    const ids = typeof payload === "object" && payload !== null && !Array.isArray(payload) ? payload.ids : void 0;
    if (!Array.isArray(ids) || ids.length === 0) return { error: "invalid_ids" };
    if (ids.length > MAX_SEND_NOW_IDS) return { error: "too_many_ids" };
    if (!ids.every((id) => typeof id === "string" && id.trim() !== "" && id.length <= 100)) return { error: "invalid_ids" };
    return { ids: [...new Set(ids.map((id) => id.trim()))] };
  }
  function planSendNow(rows, ids, sentToday, dailyCap, now, timeZone) {
    const wanted = new Set(ids);
    const cap = Math.min(clampSendSettings({ dailySends: dailyCap }).dailySends, MAX_DAILY_SENDS);
    const markedElsewhere = rows.filter((r) => !wanted.has(r.id) && isSendNow(r, now, timeZone)).length;
    let room = Math.max(0, cap - sentToday - markedElsewhere);
    const plan = { mark: [], overCap: [], notPending: [] };
    const found = /* @__PURE__ */ new Set();
    rows.forEach((row, i) => {
      if (!wanted.has(row.id)) return;
      found.add(row.id);
      if (!isPending(row.status)) plan.notPending.push(row.id);
      else if (room > 0) {
        plan.mark.push(i);
        room--;
      } else plan.overCap.push(row.id);
    });
    for (const id of ids) if (!found.has(id)) plan.notPending.push(id);
    return plan;
  }
  function markSendNow(row, now, timeZone) {
    if (isSendNow(row, now, timeZone)) return row;
    return { ...row, sendNowAt: now.toISOString(), updatedAt: now.toISOString() };
  }
  function clearSendNow(row, now) {
    return { ...row, sendNowAt: "", status: "queued", scheduledAt: "", updatedAt: now.toISOString() };
  }

  // apps-script/src/logic/plan.ts
  function skipReason(row, settings, exclusions, digest) {
    if (isSheetsError(row.subject) || isSheetsError(row.body)) return STATUS_REASONS.sheetsError;
    if (!contentMatches(row, digest)) return STATUS_REASONS.contentChanged;
    if (isExcluded(row.to, exclusions)) return STATUS_REASONS.excluded;
    if (!isAllowedRecipient(row.to, settings.devMode, settings.allowlist)) return STATUS_REASONS.notInDevAllowlist;
    if (!optOutSatisfied(row.body, row.optOutLine)) return STATUS_REASONS.missingOptOut;
    return null;
  }
  function planTick(input) {
    const plan = { skips: [], send: null, scheduled: null, scheduledAtMs: null, sendNow: false, idle: null };
    if (input.paused) return { ...plan, idle: "paused" };
    if (input.googleLimitUntilMs != null && input.now.getTime() < input.googleLimitUntilMs) return { ...plan, idle: "google_limit" };
    const sendsToday = countSendsLast24h(input.log, input.now);
    if (capReached(sendsToday, input.dailyCap ?? input.settings.send.dailySends)) return { ...plan, idle: "cap" };
    const { sendWindow } = input.settings.send;
    const inWindow = (row) => isInsideWindow(
      input.now,
      sendWindow,
      resolveTimeZone(row.recipientTimeZone, sendWindow.fallbackTimeZone, input.userTimeZone)
    );
    const now = (row) => isSendNow(row, input.now, input.userTimeZone);
    const first = input.rows.flatMap((row, i) => now(row) ? [i] : []);
    const order = [...first, ...sendableIndices(input.rows, (row) => !now(row) && inWindow(row))];
    let next = null;
    for (const index of order) {
      const reason = skipReason(input.rows[index], input.settings, input.exclusions, input.digest);
      if (reason) {
        plan.skips.push({ index, reason });
        continue;
      }
      next = index;
      break;
    }
    if (next === null) return { ...plan, idle: "nothing_sendable" };
    if (now(input.rows[next])) {
      const readyAt = sendNowReadyAt(input.log);
      if (readyAt !== null && input.now.getTime() < readyAt) return { ...plan, scheduled: next, scheduledAtMs: readyAt, sendNow: true, idle: "gap" };
      return { ...plan, send: next, sendNow: true };
    }
    if (!gapPassed(input.now.getTime(), input.nextSendAtMs)) return { ...plan, scheduled: next, idle: "gap" };
    return { ...plan, send: next };
  }
  function idleReason(input) {
    const plan = planTick(input);
    if (plan.idle === null) return null;
    if (plan.idle === "paused") return "paused";
    if (plan.idle === "google_limit") return "google limit";
    if (plan.idle === "cap") return "cap reached";
    if (plan.idle === "gap") return "waiting for gap";
    const skipped = new Set(plan.skips.map((s) => s.index));
    return input.rows.some((row, i) => isPending(row.status) && !skipped.has(i)) ? "outside window" : "nothing queued";
  }

  // apps-script/src/logic/wake.ts
  var MIN = 6e4;
  var MAX_WAKE_MS = 15 * MIN;
  var WAKE_SLACK_MS = 3e4;
  function nextWakeMs(input, capFor, stuck) {
    const start = input.now.getTime();
    let wake = start + MAX_WAKE_MS;
    for (const row of stuck.rows) {
      if (row.status !== "sending") continue;
      const since = Date.parse(row.updatedAt);
      wake = Math.min(wake, Number.isNaN(since) ? start + MIN : since + stuck.afterMs + MIN);
    }
    for (let at = start + MIN; at < wake; at += MIN) {
      const when = new Date(at);
      const plan = planTick({ ...input, now: when, dailyCap: capFor(when) });
      if (plan.send !== null || plan.skips.length > 0) {
        wake = at;
        break;
      }
    }
    return Math.max(start + MIN, wake) - WAKE_SLACK_MS;
  }

  // apps-script/src/scheduler.ts
  var STUCK_AFTER_MS = 10 * 6e4;
  function tick() {
    const wake = getNextRunAt();
    if (wake !== null && Date.now() < wake) return;
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(5e3)) return;
    try {
      const now = /* @__PURE__ */ new Date();
      finishRun(now.getTime(), runTick(now));
    } finally {
      lock.releaseLock();
    }
  }
  function update(rows, index, changes, now) {
    const row = { ...rows[index], ...changes, updatedAt: now.toISOString() };
    rows[index] = row;
    writeQueueRow(index, row);
    return row;
  }
  function log(row, status, code, now) {
    appendLog({ timestamp: now.toISOString(), queueId: row.id, to: row.to, status, code });
  }
  function runTick(now) {
    const rows = readQueue();
    recoverStuckRows(rows, now);
    const settings = parseSettings(readSettings());
    const timeZone = userTimeZone();
    const sendLog = readLog();
    const caps = /* @__PURE__ */ new Map();
    const capFor = (at) => {
      const day = dayKey(at, timeZone);
      if (!caps.has(day)) caps.set(day, todaysCap(settings, at, timeZone));
      return caps.get(day);
    };
    const input = {
      now,
      paused: isPaused(),
      settings,
      userTimeZone: timeZone,
      nextSendAtMs: getNextSendAt(),
      dailyCap: capFor(now),
      log: sendLog,
      rows,
      exclusions: readExclusions(),
      digest: sha256Hex,
      googleLimitUntilMs: getGoogleLimitUntil()
    };
    const plan = planTick(input);
    for (const { index, reason } of plan.skips) {
      const row = update(rows, index, { status: "skipped", statusReason: reason }, now);
      log(row, "skipped", reason, now);
      console.log(`skipped ${row.id}: ${reason}`);
    }
    rows.forEach((row, i) => {
      if (row.status === "scheduled" && i !== plan.scheduled) update(rows, i, { status: "queued", scheduledAt: "" }, now);
    });
    if (plan.scheduled !== null) {
      const at = new Date(plan.scheduledAtMs ?? getNextSendAt() ?? now.getTime()).toISOString();
      if (rows[plan.scheduled].status !== "scheduled" || rows[plan.scheduled].scheduledAt !== at) {
        update(rows, plan.scheduled, { status: "scheduled", scheduledAt: at }, now);
      }
    }
    if (plan.send === null) {
      archiveOncePerDay(now, timeZone);
      return nextWakeMs({ ...input, rows }, capFor, { rows, afterMs: STUCK_AFTER_MS });
    }
    const bounced = countBouncedRecipients(recentSentRecipients(sendLog), recentBounces(), getBounceAckAt());
    if (bounceThresholdReached(bounced)) {
      pause("bounces");
      console.log(`auto-paused: bounces=${bounced}`);
      alertPause("bounces", settings, now);
      return null;
    }
    const gap = plan.sendNow ? [MIN_GAP_MINUTES, MIN_GAP_MINUTES] : settings.send.gapRangeMinutes;
    const paused = sendOne(rows, plan.send, gap, now);
    if (paused) alertPause(paused, settings, now);
    return null;
  }
  function archiveOncePerDay(now, timeZone) {
    const today = dayKey(now, timeZone);
    if (getArchivedOn() === today) return;
    const moved = archiveQueueRows((row) => archivable(row, now.getTime()));
    setArchivedOn(today);
    if (moved > 0) console.log(`archived ${moved} rows`);
  }
  function sendOne(rows, index, gapRange, now) {
    let row = rows[index];
    const attempts = Number(row.attempts) + 1 || 1;
    const retried = attempts > 1 || row.statusReason === STATUS_REASONS.retryRequested;
    if (retried && foundInSent(row.to, row.subject, Date.parse(row.approvedAt))) {
      row = update(rows, index, { status: "sent", statusReason: "", sentAt: now.toISOString() }, now);
      log(row, "sent", "found_in_sent", now);
      return null;
    }
    row = update(rows, index, { status: "sending", attempts: String(attempts), scheduledAt: "" }, now);
    log(row, "sending", "", now);
    SpreadsheetApp.flush();
    try {
      sendEmail(row.to, row.subject, row.body, row.fromName);
      row = update(rows, index, { status: "sent", statusReason: "", sentAt: now.toISOString() }, now);
      log(row, "sent", "", now);
      console.log(`sent ${row.id}`);
    } catch (error) {
      const cls = classifyError(error);
      const outcome = outcomeForError(cls, attempts);
      row = update(rows, index, { status: outcome.status, statusReason: outcome.reason }, now);
      log(row, outcome.status, cls, now);
      console.log(`send error ${row.id}: ${cls}`);
      if (outcome.holdForGoogleLimit) holdForGoogleLimit(now.getTime() + GOOGLE_LIMIT_RETRY_MS);
      if (outcome.pause) {
        pause(outcome.pause);
        return outcome.pause;
      }
    } finally {
      setNextSendAt(computeNextSendAt(now.getTime(), gapRange));
      SpreadsheetApp.flush();
    }
    return null;
  }
  function recoverStuckRows(rows, now) {
    for (const index of stuckSendingIndices(rows, now.getTime(), STUCK_AFTER_MS)) {
      const row = rows[index];
      const since = Date.parse(row.updatedAt) || Date.parse(row.approvedAt) || 0;
      if (foundInSent(row.to, row.subject, since - 6e4)) {
        log(update(rows, index, { status: "sent", statusReason: "", sentAt: row.updatedAt }, now), "sent", "found_in_sent", now);
      } else {
        const reason = STATUS_REASONS.stuckSending;
        log(update(rows, index, { status: "uncertain", statusReason: reason }, now), "uncertain", "stuck_sending", now);
      }
    }
  }

  // apps-script/src/logic/manage.ts
  var RESTORABLE = [STATUS_REASONS.cancelled, STATUS_REASONS.removedByUser];
  function removeRow(row, now) {
    if (!isPending(row.status)) return { error: "not_pending" };
    const reason = STATUS_REASONS.removedByUser;
    return { row: { ...row, status: "skipped", statusReason: reason, scheduledAt: "", updatedAt: now.toISOString() }, log: { status: "skipped", code: reason } };
  }
  function restoreRow(row, exclusions, now) {
    if (row.status !== "skipped" || !RESTORABLE.includes(row.statusReason)) return { error: "not_restorable" };
    if (isExcluded(row.to, exclusions)) return { error: "excluded" };
    return { row: { ...row, status: "queued", statusReason: "", updatedAt: now.toISOString() }, log: { status: "queued", code: "restored" } };
  }
  function editRow(row, payload, now, digest) {
    if (!isPending(row.status)) return { error: "not_pending" };
    const optOutLine = payload.optOutLine === OPT_OUT_OFF ? OPT_OUT_OFF : row.optOutLine;
    const problem = contentProblem({ subject: payload.subject, body: payload.body, optOutLine });
    if (problem) return problem.message ? { error: problem.code, message: problem.message } : { error: problem.code };
    const subject = payload.subject.trim();
    const body = payload.body;
    const nowIso = now.toISOString();
    return {
      row: { ...row, subject, body, optOutLine, contentHash: contentHash(subject, body, digest, optOutLine), approvedAt: nowIso, status: "queued", scheduledAt: "", updatedAt: nowIso },
      log: { status: "queued", code: "edited" }
    };
  }
  function retryRow(row, now) {
    if (row.status !== "failed" || row.statusReason !== STATUS_REASONS.retriesExhausted) return { error: "not_retryable" };
    return {
      row: { ...row, status: "queued", statusReason: STATUS_REASONS.retryRequested, attempts: "0", updatedAt: now.toISOString() },
      log: { status: "queued", code: "retry" }
    };
  }
  function resolveRow(row, as, now) {
    if (row.status !== "uncertain") return { error: "not_uncertain" };
    const nowIso = now.toISOString();
    if (as === "sent") {
      return { row: { ...row, status: "sent", statusReason: "", sentAt: row.updatedAt || nowIso, updatedAt: nowIso }, log: { status: "resolved", code: "resolved_sent" } };
    }
    if (as === "skipped") {
      return {
        row: { ...row, status: "skipped", statusReason: STATUS_REASONS.resolvedNotSent, updatedAt: nowIso },
        log: { status: "resolved", code: "resolved_skipped" }
      };
    }
    return { error: "invalid_resolution" };
  }

  // apps-script/src/logic/deleteCampaign.ts
  var KEEP_SEND_LINES_MS = 7 * 24 * 60 * 60 * 1e3;
  var SEND_STATUSES2 = ["sending", "sent", "uncertain"];
  var CONTENT_OUTCOMES = ["replied", "positive", "interview"];
  function parseDeleteRequest(payload) {
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return { error: "invalid_campaign_id" };
    const p = payload;
    if (typeof p.campaignId !== "string" || p.campaignId.trim() === "" || p.campaignId.length > 100) return { error: "invalid_campaign_id" };
    return { campaignId: p.campaignId, forget: p.forgetContacts === true };
  }
  var RANK = { uncertain: 1, sent: 2 };
  var rank = (status) => RANK[status] ?? 0;
  var beats = (status, at, cur) => !cur || rank(status) > rank(cur.status) || rank(status) === rank(cur.status) && at > cur.at;
  function planDelete(rows, campaignId) {
    const mine = rows.filter((r) => r.campaignId === campaignId);
    if (mine.length === 0) return { error: "not_found" };
    if (mine.some((r) => r.status === "sending")) return { error: "sending_now" };
    const addresses = [...new Set(mine.map((r) => normalizeEmail(r.to)))];
    const best = /* @__PURE__ */ new Map();
    for (const r of mine) {
      if (!(r.status in RANK)) continue;
      const to = normalizeEmail(r.to);
      const at = r.status === "sent" && r.sentAt ? r.sentAt : r.updatedAt;
      if (beats(r.status, at, best.get(to))) best.set(to, { to, status: r.status, at });
    }
    const others = new Set(rows.filter((r) => r.campaignId !== campaignId).map((r) => normalizeEmail(r.to)));
    return {
      ids: new Set(mine.map((r) => r.id)),
      addresses,
      emailed: [...best.values()],
      orphans: new Set(addresses.filter((a) => !others.has(a)))
    };
  }
  function logLineGoes(entry, ids, now) {
    if (!ids.has(entry.queueId)) return false;
    if (!SEND_STATUSES2.includes(entry.status)) return true;
    const at = Date.parse(entry.timestamp);
    return !Number.isNaN(at) && now.getTime() - at >= KEEP_SEND_LINES_MS;
  }
  function outcomeLineGoes(entry, orphans) {
    return CONTENT_OUTCOMES.includes(entry.outcome) && orphans.has(normalizeEmail(entry.to));
  }
  function foldContacted(entries) {
    const out = /* @__PURE__ */ new Map();
    for (const e of entries) {
      if (!(e.status in RANK)) continue;
      const to = normalizeEmail(e.to);
      if (!to) continue;
      if (beats(e.status, e.at, out.get(to))) out.set(to, { to, status: e.status, at: e.at });
    }
    return out;
  }

  // apps-script/src/logic/contactCheck.ts
  var RANK2 = { queued: 1, uncertain: 2, sent: 3 };
  function priorOf(status) {
    if (status === "sent") return "sent";
    if (status === "uncertain") return "uncertain";
    if (status === "queued" || status === "scheduled" || status === "sending") return "queued";
    return null;
  }
  function checkContacts(payload, rows, exclusions, contacted = [], outcomes = /* @__PURE__ */ new Map()) {
    const emails = typeof payload === "object" && payload !== null ? payload.emails : void 0;
    if (!Array.isArray(emails) || emails.length > CHECK_CONTACTS_MAX || !emails.every((e) => typeof e === "string")) {
      return { error: "invalid_emails" };
    }
    return { result: { matches: contactMatches(emails, rows, exclusions, contacted, outcomes) } };
  }
  function contactMatches(emails, rows, exclusions, contacted = [], outcomes = /* @__PURE__ */ new Map()) {
    const wanted = /* @__PURE__ */ new Set();
    for (const e of emails) if (isValidEmail(e)) wanted.add(normalizeEmail(e));
    const prior = /* @__PURE__ */ new Map();
    const latest = /* @__PURE__ */ new Map();
    const consider = (to, p, at) => {
      if (at > (latest.get(to) ?? "")) latest.set(to, at);
      const best = prior.get(to);
      if (!best || RANK2[p] > RANK2[best.prior] || RANK2[p] === RANK2[best.prior] && at > best.at) prior.set(to, { prior: p, at });
    };
    for (const row of rows) {
      const to = normalizeEmail(row.to);
      if (!wanted.has(to)) continue;
      const p = priorOf(row.status);
      if (p === null) continue;
      consider(to, p, p === "sent" && row.sentAt ? row.sentAt : row.updatedAt);
    }
    for (const e of foldContacted(contacted).values()) {
      if (wanted.has(e.to)) consider(e.to, e.status, e.at);
    }
    const matches = [];
    for (const email of wanted) {
      const m = { email };
      if (isExcluded(email, exclusions)) m.excluded = true;
      const p = prior.get(email);
      if (p) {
        m.prior = p.prior;
        if (p.at) m.at = p.at;
      }
      const notNowAt = outcomes.get(email)?.notNowAt;
      if (notNowAt) m.notNowAt = notNowAt;
      const last = latest.get(email);
      if (notNowAt && last) m.latestAt = last;
      if (m.excluded || m.prior || m.notNowAt) matches.push(m);
    }
    return matches;
  }

  // apps-script/src/logic/testEmail.ts
  var TEST_EMAIL_CODE = "test_email";
  var MAX_TEST_EMAILS_PER_DAY = 3;
  function testEmailId(now, attempt) {
    return `test-${now.toISOString()}-${attempt}`;
  }
  function countTestEmailsToday(log2, now, timeZone) {
    const today = dayKey(now, timeZone);
    const ids = /* @__PURE__ */ new Set();
    for (const e of log2) {
      if (e.code !== TEST_EMAIL_CODE) continue;
      const at = new Date(e.timestamp);
      if (!Number.isNaN(at.getTime()) && dayKey(at, timeZone) === today) ids.add(e.queueId);
    }
    return ids.size;
  }
  function lastTestEmailAt(log2) {
    let best = null;
    for (const e of log2) {
      if (e.code !== TEST_EMAIL_CODE || e.status !== "sent") continue;
      const at = new Date(e.timestamp).getTime();
      if (!Number.isNaN(at) && (best === null || at > best)) best = at;
    }
    return best === null ? null : new Date(best).toISOString();
  }
  function buildTestEmail() {
    return {
      subject: "Striker test email",
      body: [
        "This is a test email from your Striker sender.",
        "",
        "If you can read it, your Sheet can send email from this Gmail account. Striker sends test emails only to the account that owns the sender.",
        "",
        OPT_OUT_LINE
      ].join("\n")
    };
  }
  var MAX_TEST_SUBJECT_LENGTH = 200;
  var MAX_TEST_BODY_LENGTH = 2e4;
  function draftTestEmail(payload) {
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return null;
    const { subject, body, optOutLine } = payload;
    if (typeof subject !== "string" || subject.trim() === "" || subject.length > MAX_TEST_SUBJECT_LENGTH) return null;
    if (typeof body !== "string" || body.trim() === "" || body.length > MAX_TEST_BODY_LENGTH) return null;
    if (subjectProblem(subject) !== null || bodyProblem(body) !== null) return null;
    return {
      subject: `[Test] ${subject.replace(/\s+/g, " ").trim()}`,
      body: optOutSatisfied(body, optOutLine) ? body : `${body.trimEnd()}

${OPT_OUT_LINE}`
    };
  }

  // apps-script/src/auth.ts
  function needsAuthorization() {
    try {
      const info = ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.FULL);
      return info.getAuthorizationStatus() === ScriptApp.AuthorizationStatus.REQUIRED;
    } catch {
      return true;
    }
  }
  function requireAllScopes() {
    ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
  }

  // apps-script/src/version.ts
  var SENDER_VERSION = "1.13.0";

  // apps-script/src/webapp.ts
  var ACTIONS = [
    "addToQueue",
    "pause",
    "resume",
    "cancel",
    "getStatus",
    "addExclusion",
    "pushSettings",
    "sendTestEmail",
    "checkContacts",
    "listQueue",
    "getQueueItem",
    "removeQueued",
    "restoreQueued",
    "editQueued",
    "retryFailed",
    "checkSent",
    "resolveUncertain",
    "recordOutcome",
    "syncBounces",
    "deleteCampaign",
    "sendNow",
    "undoSendNow"
  ];
  var SEND_KEYS = ["dailySends", "dailySendsMin", "gapRangeMinutes", "sendWindow"];
  var READ_ONLY = {
    listQueue: () => listQueue(),
    getQueueItem: (payload) => getQueueItem(payload),
    checkSent: (payload) => checkSent(payload)
  };
  function isRecord3(v) {
    return typeof v === "object" && v !== null && !Array.isArray(v);
  }
  function handleRequest(body) {
    let request;
    try {
      request = JSON.parse(body);
    } catch {
      return { ok: false, error: "invalid_json" };
    }
    if (!isRecord3(request) || !secretsMatch(request.secret, getSecret())) {
      return { ok: false, error: "unauthorized" };
    }
    const action = request.action;
    if (!ACTIONS.includes(action)) return { ok: false, error: "unknown_action" };
    if (action === "getStatus") {
      try {
        return { ok: true, data: getStatus(/* @__PURE__ */ new Date()) };
      } catch {
        console.log("request failed: getStatus");
        return { ok: false, error: "internal_error" };
      }
    }
    if (action === "checkContacts") {
      try {
        const checked = checkContacts(request.payload, readAllQueue(), readExclusions(), readContacted(), foldOutcomes(readOutcomes()));
        if ("error" in checked) return { ok: false, error: checked.error };
        console.log(`checked contacts: ${checked.result.matches.length} matches`);
        return { ok: true, data: checked.result };
      } catch {
        console.log("request failed: checkContacts");
        return { ok: false, error: "internal_error" };
      }
    }
    const read = READ_ONLY[action];
    if (read) {
      try {
        return read(request.payload);
      } catch {
        console.log(`request failed: ${action}`);
        return { ok: false, error: "internal_error" };
      }
    }
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(1e4)) return { ok: false, error: "busy" };
    try {
      const now = /* @__PURE__ */ new Date();
      wakeNow();
      switch (action) {
        case "addToQueue":
          return addToQueue(request.payload, now);
        case "pause":
          pause("user");
          return { ok: true, data: getStatus(now) };
        case "resume":
          return resume2(now);
        case "cancel":
          return cancel(request.payload, now);
        case "addExclusion":
          return addExclusion(request.payload, now);
        case "pushSettings":
          return pushSettings(request.payload);
        case "sendTestEmail":
          return sendTestEmail(now, request.payload);
        case "removeQueued":
          return changeRow(request.payload, (row) => removeRow(row, now), now);
        case "restoreQueued":
          return changeRow(request.payload, (row) => restoreRow(row, readExclusions(), now), now);
        case "editQueued": {
          const p = isRecord3(request.payload) ? request.payload : {};
          return changeRow(request.payload, (row) => editRow(row, { subject: p.subject, body: p.body, optOutLine: p.optOutLine }, now, sha256Hex), now);
        }
        case "retryFailed":
          return changeRow(request.payload, (row) => retryRow(row, now), now);
        case "resolveUncertain": {
          const as = isRecord3(request.payload) ? request.payload.as : void 0;
          return changeRow(request.payload, (row) => resolveRow(row, as, now), now);
        }
        case "recordOutcome":
          return recordOutcome(request.payload, now);
        case "syncBounces":
          return syncBounces(now);
        case "deleteCampaign":
          return deleteCampaign(request.payload, now);
        case "sendNow":
          return sendNow(request.payload, now);
        case "undoSendNow":
          return undoSendNow(request.payload, now);
        default:
          return { ok: false, error: "unknown_action" };
      }
    } catch {
      console.log(`request failed: ${action}`);
      return { ok: false, error: "internal_error" };
    } finally {
      lock.releaseLock();
    }
  }
  function addToQueue(payload, now) {
    const existing = new Set(readAllQueue().map((r) => r.id));
    const built = buildQueueRows(payload, existing, readExclusions(), now, sha256Hex);
    if ("error" in built) return { ok: false, error: built.error };
    appendQueueRows(built.rows);
    for (const row of built.rows) {
      if (row.status === "skipped") {
        appendLog({ timestamp: now.toISOString(), queueId: row.id, to: row.to, status: "skipped", code: row.statusReason });
      }
    }
    console.log(`queued ${built.result.added}, duplicates ${built.result.duplicates.length}, rejected ${built.result.rejected.length}`);
    return { ok: true, data: built.result };
  }
  function resume2(now) {
    const gap = parseSettings(readSettings()).send.gapRangeMinutes;
    resume(now.getTime(), computeNextSendAt(now.getTime(), gap));
    return { ok: true, data: getStatus(now) };
  }
  function skipPending(match, reason, now) {
    let count = 0;
    readQueue().forEach((row, i) => {
      if (!isPending(row.status) || !match(row)) return;
      const updated = { ...row, status: "skipped", statusReason: reason, scheduledAt: "", updatedAt: now.toISOString() };
      writeQueueRow(i, updated);
      appendLog({ timestamp: now.toISOString(), queueId: row.id, to: row.to, status: "skipped", code: reason });
      count++;
    });
    return count;
  }
  function cancel(payload, now) {
    const campaignId = isRecord3(payload) ? payload.campaignId : void 0;
    if (typeof campaignId !== "string" || campaignId.trim() === "") return { ok: false, error: "invalid_campaign_id" };
    const cancelled = skipPending((r) => r.campaignId === campaignId, STATUS_REASONS.cancelled, now);
    return { ok: true, data: { cancelled } };
  }
  function addExclusion(payload, now) {
    const value = normalizeExclusion(isRecord3(payload) ? payload.value : void 0);
    if (value === null) return { ok: false, error: "invalid_exclusion" };
    return { ok: true, data: { value, skipped: exclude(value, "extension", now) } };
  }
  function exclude(value, source, now) {
    if (!readExclusions().some((e) => normalizeExclusion(e) === value)) {
      appendExclusion(value, source, now.toISOString());
    }
    return skipPending((r) => isExcluded(r.to, [value]), STATUS_REASONS.excluded, now);
  }
  function view(row, now = /* @__PURE__ */ new Date(), timeZone = userTimeZone()) {
    const { body: _body, contentHash: _hash, ...rest } = row;
    return { ...rest, sendNowAt: isSendNow(row, now, timeZone) ? row.sendNowAt : "" };
  }
  function payloadId(payload) {
    const id = isRecord3(payload) ? payload.id : void 0;
    return typeof id === "string" && id.trim() !== "" && id.length <= 100 ? id.trim() : null;
  }
  function listQueue() {
    const now = /* @__PURE__ */ new Date();
    const timeZone = userTimeZone();
    const items = readAllQueue().map((row) => view(row, now, timeZone));
    const outcomes = [...foldOutcomes(readOutcomes()).values()];
    return { ok: true, data: { items, outcomes } };
  }
  function getQueueItem(payload) {
    const id = payloadId(payload);
    if (id === null) return { ok: false, error: "invalid_id" };
    const row = readAllQueue().find((r) => r.id === id);
    if (!row) return { ok: false, error: "not_found" };
    const { contentHash: _hash, ...rest } = row;
    return { ok: true, data: { ...rest, sendNowAt: view(row).sendNowAt } };
  }
  function checkSent(payload) {
    const id = payloadId(payload);
    if (id === null) return { ok: false, error: "invalid_id" };
    const row = readAllQueue().find((r) => r.id === id);
    if (!row) return { ok: false, error: "not_found" };
    return { ok: true, data: { found: foundInSent(row.to, row.subject, Date.parse(row.approvedAt) || 0) } };
  }
  function changeRow(payload, change, now) {
    const id = payloadId(payload);
    if (id === null) return { ok: false, error: "invalid_id" };
    const rows = readQueue();
    const index = rows.findIndex((r) => r.id === id);
    const archived = index < 0 ? readAllQueue().find((r) => r.id === id) : void 0;
    if (index < 0 && !archived) return { ok: false, error: "not_found" };
    const result = change(archived ?? rows[index]);
    if ("error" in result) return result.message ? { ok: false, error: `${result.error}: ${result.message}` } : { ok: false, error: result.error };
    if (archived) unarchiveQueueRow(result.row);
    else writeQueueRow(index, result.row);
    appendLog({ timestamp: now.toISOString(), queueId: id, to: result.row.to, status: result.log.status, code: result.log.code });
    console.log(`${result.log.code} ${id}`);
    return { ok: true, data: view(result.row, now) };
  }
  function recordOutcome(payload, now) {
    if (!isRecord3(payload)) return { ok: false, error: "invalid_payload" };
    const { outcome, action } = payload;
    if (!isValidEmail(payload.to)) return { ok: false, error: "invalid_recipient" };
    if (!isOutcome(outcome)) return { ok: false, error: "invalid_outcome" };
    if (action !== "add" && action !== "remove") return { ok: false, error: "invalid_action" };
    const to = normalizeEmail(payload.to);
    const rows = readAllQueue().filter((r) => normalizeEmail(r.to) === to);
    if (rows.length === 0) return { ok: false, error: "not_found" };
    const campaignId = typeof payload.campaignId === "string" && payload.campaignId.length <= 100 ? payload.campaignId : rows[rows.length - 1].campaignId;
    const current = foldOutcomes(readOutcomes()).get(to)?.outcomes ?? [];
    const nowIso = now.toISOString();
    const entries = changeEntries(current, to, outcome, action, campaignId, "user", nowIso);
    if (entries.length) appendOutcomes(entries);
    const excluded = [];
    let skipped = 0;
    if (action === "add" && (outcome === "opted_out" || outcome === "bounced")) {
      excluded.push(to);
      skipped += exclude(to, outcome === "opted_out" ? "opt-out" : "bounce", now);
      if (outcome === "opted_out" && payload.blockDomain === true) {
        const domain = normalizeExclusion(to.slice(to.lastIndexOf("@")));
        if (domain !== null) {
          excluded.push(domain);
          skipped += exclude(domain, "opt-out", now);
        }
      }
    }
    console.log(`outcome ${action} ${outcome}: ${entries.length} entries`);
    const outcomes = foldOutcomes(readOutcomes()).get(to) ?? { to, outcomes: [], at: nowIso };
    return { ok: true, data: { outcomes, excluded, skipped } };
  }
  function syncBounces(now) {
    const rows = readAllQueue();
    const lastSent = /* @__PURE__ */ new Map();
    for (const r of rows) if (r.status === "sent") lastSent.set(normalizeEmail(r.to), r);
    const known = foldOutcomes(readOutcomes());
    const recent = [...foldContacted(readContacted()).values()].filter((e) => e.status === "sent" && now.getTime() - Date.parse(e.at) < KEEP_SEND_LINES_MS);
    const everyone = /* @__PURE__ */ new Set([...lastSent.keys(), ...recent.map((e) => e.to)]);
    const candidates = [...everyone].filter((to) => !known.get(to)?.outcomes.includes("bounced"));
    const added = candidates.length ? bouncedRecipients(candidates, recentBounces(), 0) : [];
    const nowIso = now.toISOString();
    for (const to of added) {
      appendOutcomes(changeEntries(known.get(to)?.outcomes ?? [], to, "bounced", "add", lastSent.get(to)?.campaignId ?? "", "auto", nowIso));
      exclude(to, "bounce", now);
    }
    console.log(`bounces synced: ${added.length} new`);
    return { ok: true, data: { added } };
  }
  function deleteCampaign(payload, now) {
    const request = parseDeleteRequest(payload);
    if ("error" in request) return { ok: false, error: request.error };
    const { campaignId, forget } = request;
    const plan = planDelete(readAllQueue(), campaignId);
    if ("error" in plan) return { ok: false, error: plan.error };
    const addresses = new Set(plan.addresses);
    if (forget) deleteRowsWhere(TABS.contacted, (e) => addresses.has(normalizeEmail(e.to)));
    else if (plan.emailed.length > 0) appendContacted(plan.emailed);
    const cancelled = skipPending((r) => r.campaignId === campaignId, STATUS_REASONS.cancelled, now);
    const removedRows = deleteRowsWhere(TABS.queue, (r) => r.campaignId === campaignId) + deleteRowsWhere(TABS.archive, (r) => r.campaignId === campaignId);
    let keptLogLines = 0;
    const removedLogLines = deleteRowsWhere(TABS.log, (e) => {
      const goes = logLineGoes(e, plan.ids, now);
      if (!goes && plan.ids.has(e.queueId)) keptLogLines++;
      return goes;
    });
    deleteRowsWhere(TABS.outcomes, (e) => outcomeLineGoes(e, plan.orphans));
    const contacts = contactMatches(plan.addresses, readAllQueue(), readExclusions(), readContacted(), foldOutcomes(readOutcomes()));
    console.log(`campaign deleted: ${removedRows} rows, ${removedLogLines} log lines, ${keptLogLines} kept, forget=${forget}`);
    return {
      ok: true,
      data: {
        cancelled,
        removedRows,
        removedLogLines,
        keptLogLines,
        suppressed: forget ? 0 : plan.emailed.length,
        forgotten: forget ? plan.emailed.length : 0,
        checked: plan.addresses,
        contacts
      }
    };
  }
  function sendNow(payload, now) {
    const request = parseIds(payload);
    if ("error" in request) return { ok: false, error: request.error };
    if (isPaused()) return { ok: false, error: "paused" };
    const rows = readQueue();
    const timeZone = userTimeZone();
    const settings = parseSettings(readSettings());
    const plan = planSendNow(rows, request.ids, countSendsLast24h(readLog(), now), todaysCap(settings, now, timeZone), now, timeZone);
    const items = [];
    for (const index of plan.mark) {
      const before = rows[index];
      const row = markSendNow(before, now, timeZone);
      if (row !== before) {
        writeQueueRow(index, row);
        appendLog({ timestamp: now.toISOString(), queueId: row.id, to: row.to, status: row.status, code: "send_now" });
      }
      items.push(view(row, now, timeZone));
    }
    console.log(`send now: ${plan.mark.length} marked, ${plan.overCap.length} over the cap, ${plan.notPending.length} not waiting`);
    return { ok: true, data: { marked: plan.mark.map((i) => rows[i].id), overCap: plan.overCap, notPending: plan.notPending, items } };
  }
  function undoSendNow(payload, now) {
    const request = parseIds(payload);
    if ("error" in request) return { ok: false, error: request.error };
    const wanted = new Set(request.ids);
    const rows = readQueue();
    const undone = [];
    const items = [];
    rows.forEach((before, index) => {
      if (!wanted.has(before.id) || !isPending(before.status) || !before.sendNowAt) return;
      const row = clearSendNow(before, now);
      writeQueueRow(index, row);
      appendLog({ timestamp: now.toISOString(), queueId: row.id, to: row.to, status: "queued", code: "send_now_undone" });
      undone.push(row.id);
      items.push(view(row, now));
    });
    const notPending = request.ids.filter((id) => !undone.includes(id));
    console.log(`send now undone: ${undone.length}`);
    return { ok: true, data: { undone, notPending, items } };
  }
  function pushSettings(payload) {
    if (!isRecord3(payload)) return { ok: false, error: "invalid_settings" };
    const hasSend = SEND_KEYS.some((k) => k in payload) || !("alertEmail" in payload);
    const cells = hasSend ? settingsToCells(clampSendSettings(payload)) : {};
    if (typeof payload.alertEmail === "boolean") cells.ALERT_EMAIL = payload.alertEmail ? "TRUE" : "FALSE";
    writeSettings(cells);
    const after = parseSettings(readSettings());
    return { ok: true, data: { settings: after.send, alertEmail: after.alertEmail } };
  }
  function sendTestEmail(now, payload) {
    const email = payload === void 0 || payload === null ? buildTestEmail() : draftTestEmail(payload);
    if (email === null) return { ok: false, error: "invalid_test_email" };
    if (needsAuthorization()) return { ok: false, error: "needs_authorization" };
    const to = ownerEmail();
    if (to === null) return { ok: false, error: "needs_authorization" };
    if (!isValidEmail(to)) return { ok: false, error: "no_owner_email" };
    const settings = parseSettings(readSettings());
    const log2 = readLog();
    const timeZone = userTimeZone();
    if (capReached(countSendsLast24h(log2, now), todaysCap(settings, now, timeZone))) {
      return { ok: false, error: "cap_reached" };
    }
    const hold = getGoogleLimitUntil();
    if (hold !== null && now.getTime() < hold) return { ok: false, error: "google_limit" };
    const testsToday = countTestEmailsToday(log2, now, timeZone);
    if (testsToday >= MAX_TEST_EMAILS_PER_DAY) return { ok: false, error: "test_limit_reached" };
    const entry = { timestamp: now.toISOString(), queueId: testEmailId(now, testsToday + 1), to, code: TEST_EMAIL_CODE };
    appendLog({ ...entry, status: "sending" });
    try {
      sendEmail(to, email.subject, email.body);
    } catch (error) {
      if (classifyError(error) === "quota") {
        appendLog({ ...entry, status: "failed" });
        holdForGoogleLimit(now.getTime() + GOOGLE_LIMIT_RETRY_MS);
        console.log("test email refused: google limit");
        return { ok: false, error: "google_limit" };
      }
      appendLog({ ...entry, status: "uncertain" });
      console.log("test email failed");
      return { ok: false, error: "send_failed" };
    }
    appendLog({ ...entry, status: "sent" });
    console.log("test email sent");
    return { ok: true, data: { sentAt: now.toISOString(), to: maskEmail(to) } };
  }
  function getStatus(now) {
    const settings = parseSettings(readSettings());
    const next = getNextSendAt();
    const paused = isPaused();
    const rows = readQueue();
    const log2 = readLog();
    const timeZone = userTimeZone();
    const { sendWindow } = settings.send;
    const dailyCap = todaysCap(settings, now, timeZone);
    const hold = getGoogleLimitUntil();
    const googleLimitUntil = hold !== null && now.getTime() < hold ? hold : null;
    const capFrees = capFreesAtMs(log2, now, dailyCap);
    const lastRun = getLastRunAt();
    return {
      counts: countByStatus(withArchive(rows, readArchive())),
      sentToday: countSendsLast24h(log2, now),
      dailyCap,
      paused,
      pauseReason: paused ? getPauseReason() : null,
      nextSendAt: next === null ? null : new Date(next).toISOString(),
      devMode: settings.devMode,
      idleReason: idleReason({
        now,
        paused,
        settings,
        userTimeZone: timeZone,
        nextSendAtMs: next,
        log: log2,
        rows,
        exclusions: readExclusions(),
        digest: sha256Hex,
        dailyCap,
        googleLimitUntilMs: googleLimitUntil
      }),
      window: {
        days: [...sendWindow.days],
        start: sendWindow.start,
        end: sendWindow.end,
        timeZone: sendWindow.fallbackTimeZone ?? timeZone
      },
      version: SENDER_VERSION,
      sheetTimeZone: timeZone,
      settings: settings.send,
      allowlistCount: settings.allowlist.size,
      needsAuthorization: needsAuthorization(),
      lastTestEmailAt: lastTestEmailAt(log2),
      alertEmail: settings.alertEmail,
      ...accountIdField(),
      capFreesAt: capFrees === null ? null : new Date(capFrees).toISOString(),
      googleLimitUntil: googleLimitUntil === null ? null : new Date(googleLimitUntil).toISOString(),
      lastRunAt: lastRun === null ? null : new Date(lastRun).toISOString()
    };
  }
  function accountIdField() {
    const email = ownerEmail();
    return email ? { accountId: sha256Hex(email.trim().toLowerCase()).slice(0, 16) } : {};
  }

  // apps-script/src/main.ts
  var limits = {
    MAX_DAILY_SENDS,
    DEFAULT_DAILY_SENDS,
    MIN_GAP_MINUTES,
    DEFAULT_GAP_RANGE_MINUTES,
    DEFAULT_SEND_WINDOW
  };
  var TICK_HANDLER = "strikerTick";
  function doPost(e) {
    const response = handleRequest(e?.postData?.contents ?? "");
    return ContentService.createTextOutput(JSON.stringify(response)).setMimeType(ContentService.MimeType.JSON);
  }
  function strikerTick() {
    tick();
  }
  function onOpen() {
    SpreadsheetApp.getUi().createMenu("Striker").addItem("Set up / repair", "strikerSetup").addItem("Show status", "strikerShowStatus").addItem("Pause sending", "strikerPause").addItem("Resume sending", "strikerResume").addSeparator().addItem("Generate new secret", "strikerNewSecret").addToUi();
  }
  function webAppUrlOrExplain() {
    const raw = readSettings().WEBAPP_URL;
    const problem = webAppUrlProblem(raw);
    if (problem === null) return (raw ?? "").trim();
    SpreadsheetApp.getUi().alert("Striker: web app URL needed", WEBAPP_URL_HELP[problem], SpreadsheetApp.getUi().ButtonSet.OK);
    return null;
  }
  function strikerSetup() {
    requireAllScopes();
    ensureSheets();
    for (const trigger of ScriptApp.getProjectTriggers()) {
      if (trigger.getHandlerFunction() === TICK_HANDLER) ScriptApp.deleteTrigger(trigger);
    }
    ScriptApp.newTrigger(TICK_HANDLER).timeBased().everyMinutes(1).create();
    wakeNow();
    if (getSecret()) {
      SpreadsheetApp.getUi().alert(
        "Striker is set up. The connection code was shown when the secret was created and isn't stored anywhere you can see. If you lost it, use Striker → Generate new secret. That shows a new code; paste it into the extension, because the old one stops working."
      );
      return;
    }
    const url = webAppUrlOrExplain();
    if (url !== null) showCode(url, generateSecret());
  }
  function strikerNewSecret() {
    const url = webAppUrlOrExplain();
    if (url === null) return;
    const ui = SpreadsheetApp.getUi();
    const answer = ui.alert(
      "Generate a new secret?",
      "The extension stops working until you paste the new connection code into it.",
      ui.ButtonSet.OK_CANCEL
    );
    if (answer === ui.Button.OK) showCode(url, generateSecret());
  }
  function showCode(url, secret) {
    SpreadsheetApp.getUi().alert(
      "Striker connection code",
      `${formatConnectionCode(url, secret)}

Paste this into the Striker extension. It will not be shown again.`,
      SpreadsheetApp.getUi().ButtonSet.OK
    );
  }
  function strikerPause() {
    const ui = SpreadsheetApp.getUi();
    withLock(() => {
      pause("user");
      wakeNow();
    });
    ui.alert("Striker: sending paused", "Nothing is sent until you resume (Striker → Resume sending, or in the extension). Queued emails stay queued.", ui.ButtonSet.OK);
  }
  function strikerResume() {
    const ui = SpreadsheetApp.getUi();
    if (!isPaused()) {
      ui.alert("Striker", "Sending isn't paused.", ui.ButtonSet.OK);
      return;
    }
    withLock(() => {
      const now = Date.now();
      resume(now, computeNextSendAt(now, parseSettings(readSettings()).send.gapRangeMinutes));
      wakeNow();
    });
    ui.alert("Striker: sending resumed", "Queued emails go out at the usual pace, inside the sending window.", ui.ButtonSet.OK);
  }
  function withLock(fn) {
    const lock = LockService.getScriptLock();
    lock.waitLock(3e4);
    try {
      fn();
    } finally {
      lock.releaseLock();
    }
  }
  function strikerShowStatus() {
    const s = getStatus(/* @__PURE__ */ new Date());
    const urlProblem = webAppUrlProblem(readSettings().WEBAPP_URL);
    const warnings = [
      s.needsAuthorization && AUTHORIZATION_HELP,
      uncertainWarning(s.counts.uncertain),
      watchdogWarning(s, /* @__PURE__ */ new Date()),
      urlProblem && WEBAPP_URL_HELP[urlProblem]
    ].filter(
      (w) => Boolean(w)
    );
    const lines = [
      statusLine(s, { timeZone: s.sheetTimeZone, windowTimeZone: true }),
      `DEV_MODE: ${s.devMode ? "ON (allowlist only)" : "OFF"}`,
      `Sent in the last 24 hours: ${s.sentToday} of ${s.dailyCap}`,
      ...warnings.length ? ["", ...warnings] : [],
      "",
      ...Object.entries(s.counts).map(([status, n]) => `${status}: ${n}`)
    ];
    SpreadsheetApp.getUi().alert("Striker status", lines.join("\n"), SpreadsheetApp.getUi().ButtonSet.OK);
  }
  return __toCommonJS(main_exports);
})();
function doPost(e) { return Striker.doPost(e); }
function onOpen(e) { return Striker.onOpen(e); }
function strikerTick(e) { return Striker.strikerTick(e); }
function strikerSetup(e) { return Striker.strikerSetup(e); }
function strikerShowStatus(e) { return Striker.strikerShowStatus(e); }
function strikerNewSecret(e) { return Striker.strikerNewSecret(e); }
function strikerPause(e) { return Striker.strikerPause(e); }
function strikerResume(e) { return Striker.strikerResume(e); }
