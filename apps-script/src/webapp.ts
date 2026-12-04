import { maskEmail } from "../../shared/connection";
import { type SendSettingsInput, clampSendSettings } from "../../shared/limits";
import { STATUS_REASONS, type ApiAction, type ApiResponse, type SenderStatus } from "../../shared/types";
import { capReached, countSendsToday } from "./logic/cap";
import { checkContacts } from "./logic/contactCheck";
import { isValidEmail } from "../../shared/email";
import { isExcluded, normalizeExclusion } from "./logic/exclusions";
import { computeNextSendAt } from "./logic/gap";
import { idleReason } from "./logic/plan";
import { buildQueueRows, countByStatus } from "./logic/queue";
import { type QueueRow, isPending } from "./logic/rows";
import { secretsMatch } from "./logic/secret";
import { parseSettings, settingsToCells } from "./logic/settings";
import {
  MAX_TEST_EMAILS_PER_DAY,
  TEST_EMAIL_CODE,
  buildTestEmail,
  countTestEmailsToday,
  lastTestEmailAt,
  testEmailId,
} from "./logic/testEmail";
import { sha256Hex } from "./digest";
import { needsAuthorization } from "./auth";
import { ownerEmail, sendPlainText } from "./sender";
import {
  appendExclusion,
  appendLog,
  appendQueueRows,
  readExclusions,
  readLog,
  readQueue,
  readSettings,
  userTimeZone,
  writeQueueRow,
  writeSettings,
} from "./sheet";
import * as state from "./state";
import { SENDER_VERSION } from "./version";

const ACTIONS: readonly ApiAction[] = [
  "addToQueue",
  "pause",
  "resume",
  "cancel",
  "getStatus",
  "addExclusion",
  "pushSettings",
  "sendTestEmail",
  "checkContacts",
];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Handles a POST body: {secret, action, payload}. The web app is deployed
 * ANYONE_ANONYMOUS, so the secret check here is the only gate (NFR12).
 * Errors never echo request contents.
 */
export function handleRequest(body: string): ApiResponse {
  let request: unknown;
  try {
    request = JSON.parse(body);
  } catch {
    return { ok: false, error: "invalid_json" };
  }
  if (!isRecord(request) || !secretsMatch(request.secret, state.getSecret())) {
    return { ok: false, error: "unauthorized" };
  }
  const action = request.action as ApiAction;
  if (!ACTIONS.includes(action)) return { ok: false, error: "unknown_action" };

  if (action === "getStatus") {
    try {
      return { ok: true, data: getStatus(new Date()) };
    } catch {
      console.log("request failed: getStatus");
      return { ok: false, error: "internal_error" };
    }
  }

  // Read-only like getStatus, so no lock (M4 design §5.4).
  if (action === "checkContacts") {
    try {
      const checked = checkContacts(request.payload, readQueue(), readExclusions());
      if ("error" in checked) return { ok: false, error: checked.error };
      console.log(`checked contacts: ${checked.result.matches.length} matches`);
      return { ok: true, data: checked.result };
    } catch {
      console.log("request failed: checkContacts");
      return { ok: false, error: "internal_error" };
    }
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10_000)) return { ok: false, error: "busy" };
  try {
    const now = new Date();
    switch (action) {
      case "addToQueue":
        return addToQueue(request.payload, now);
      case "pause":
        state.pause("user");
        return { ok: true, data: getStatus(now) };
      case "resume":
        return resume(now);
      case "cancel":
        return cancel(request.payload, now);
      case "addExclusion":
        return addExclusion(request.payload, now);
      case "pushSettings":
        return pushSettings(request.payload);
      case "sendTestEmail":
        return sendTestEmail(now);
    }
  } catch {
    console.log(`request failed: ${action}`);
    return { ok: false, error: "internal_error" };
  } finally {
    lock.releaseLock();
  }
}

function addToQueue(payload: unknown, now: Date): ApiResponse {
  const existing = new Set(readQueue().map((r) => r.id));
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

/** FR22: resuming restarts the gap from now. */
function resume(now: Date): ApiResponse {
  const gap = parseSettings(readSettings()).send.gapRangeMinutes;
  state.resume(now.getTime(), computeNextSendAt(now.getTime(), gap));
  return { ok: true, data: getStatus(now) };
}

function skipPending(match: (row: QueueRow) => boolean, reason: string, now: Date): number {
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

/**
 * FR21: skips the pending rows of one campaign. A non-empty string
 * campaignId is required; anything else is rejected so a malformed request
 * can never cancel every campaign.
 */
function cancel(payload: unknown, now: Date): ApiResponse {
  const campaignId = isRecord(payload) ? payload.campaignId : undefined;
  if (typeof campaignId !== "string" || campaignId.trim() === "") return { ok: false, error: "invalid_campaign_id" };
  const cancelled = skipPending((r) => r.campaignId === campaignId, STATUS_REASONS.cancelled, now);
  return { ok: true, data: { cancelled } };
}

/** FR26/FR27: adds an address or @domain and skips matching pending rows. */
function addExclusion(payload: unknown, now: Date): ApiResponse {
  const value = normalizeExclusion(isRecord(payload) ? payload.value : undefined);
  if (value === null) return { ok: false, error: "invalid_exclusion" };
  if (!readExclusions().some((e) => normalizeExclusion(e) === value)) {
    appendExclusion(value, "extension", now.toISOString());
  }
  const skipped = skipPending((r) => isExcluded(r.to, [value]), STATUS_REASONS.excluded, now);
  return { ok: true, data: { value, skipped } };
}

/**
 * M3 §2.2: writes the clamped send settings to the Settings tab (only the
 * PUSHABLE keys, never DEV_MODE, DEV_ALLOWLIST or WEBAPP_URL) and returns
 * what the Sheet now holds, so the extension can show any adjusted value.
 */
function pushSettings(payload: unknown): ApiResponse {
  if (!isRecord(payload)) return { ok: false, error: "invalid_settings" };
  writeSettings(settingsToCells(clampSendSettings(payload as SendSettingsInput)));
  return { ok: true, data: { settings: parseSettings(readSettings()).send } };
}

/**
 * M3 §2.3: a fixed email to the account owner. Counts toward the daily cap,
 * at most 3 a day, ignores the window, DEV_MODE and the gap (FR23
 * exception), never changes nextSendAt, and is left out of the bounce check.
 * Logged "sending" first, so an interrupted send still counts toward the cap;
 * a failed send is logged "uncertain" and never retried (NFR09).
 */
function sendTestEmail(now: Date): ApiResponse {
  if (needsAuthorization()) return { ok: false, error: "needs_authorization" };
  const to = ownerEmail();
  if (to === null) return { ok: false, error: "needs_authorization" };
  if (!isValidEmail(to)) return { ok: false, error: "no_owner_email" };
  const settings = parseSettings(readSettings());
  const log = readLog();
  const timeZone = userTimeZone();
  if (capReached(countSendsToday(log, now, timeZone), settings.send.dailySends)) {
    return { ok: false, error: "cap_reached" };
  }
  const testsToday = countTestEmailsToday(log, now, timeZone);
  if (testsToday >= MAX_TEST_EMAILS_PER_DAY) return { ok: false, error: "test_limit_reached" };
  const entry = { timestamp: now.toISOString(), queueId: testEmailId(now, testsToday + 1), to, code: TEST_EMAIL_CODE };
  appendLog({ ...entry, status: "sending" });
  const email = buildTestEmail();
  try {
    sendPlainText(to, email.subject, email.body);
  } catch {
    appendLog({ ...entry, status: "uncertain" });
    console.log("test email failed");
    return { ok: false, error: "send_failed" };
  }
  appendLog({ ...entry, status: "sent" });
  console.log("test email sent");
  return { ok: true, data: { sentAt: now.toISOString(), to: maskEmail(to) } };
}

export function getStatus(now: Date): SenderStatus {
  const settings = parseSettings(readSettings());
  const next = state.getNextSendAt();
  const paused = state.isPaused();
  const rows = readQueue();
  const log = readLog();
  const timeZone = userTimeZone();
  const { sendWindow } = settings.send;
  return {
    counts: countByStatus(rows),
    sentToday: countSendsToday(log, now, timeZone),
    dailyCap: settings.send.dailySends,
    paused,
    pauseReason: paused ? state.getPauseReason() : null,
    nextSendAt: next === null ? null : new Date(next).toISOString(),
    devMode: settings.devMode,
    idleReason: idleReason({
      now,
      paused,
      settings,
      userTimeZone: timeZone,
      nextSendAtMs: next,
      log,
      rows,
      exclusions: readExclusions(),
      digest: sha256Hex,
    }),
    window: {
      days: [...sendWindow.days],
      start: sendWindow.start,
      end: sendWindow.end,
      timeZone: sendWindow.fallbackTimeZone ?? timeZone,
    },
    version: SENDER_VERSION,
    sheetTimeZone: timeZone,
    settings: settings.send,
    allowlistCount: settings.allowlist.size,
    needsAuthorization: needsAuthorization(),
    lastTestEmailAt: lastTestEmailAt(log),
  };
}
