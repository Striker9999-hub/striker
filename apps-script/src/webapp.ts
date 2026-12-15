import { maskEmail } from "../../shared/connection";
import { type SendSettingsInput, clampSendSettings } from "../../shared/limits";
import {
  STATUS_REASONS,
  type ApiAction,
  type ApiResponse,
  type DeleteCampaignResult,
  type ListQueueResult,
  type QueueItemFull,
  type QueueItemView,
  type RecordOutcomeResult,
  type SendNowResult,
  type SenderStatus,
  type UndoSendNowResult,
  type UndoSenderUpdateResult,
  type UpdateSenderResult,
  type RenameSheetResult,
  type SetTestModeResult,
} from "../../shared/types";
import { cleanSheetName, isUnrenamedCopy } from "./logic/sheetName";
import { bundleDigestInput, compareVersions } from "../../shared/setupHandoff";
import { installBundle, restoreVersion } from "./deploy";
import { bundleVersion } from "./logic/deploy";
import { bouncedRecipients } from "./logic/bounces";
import { type RowChange, editRow, removeRow, resolveRow, restoreRow, retryRow } from "./logic/manage";
import { type OutcomeEntry, changeEntries, foldOutcomes, isOutcome } from "./logic/outcomes";
import { capFreesAtMs, capReached, countSendsLast24h } from "./logic/cap";
import { GOOGLE_LIMIT_RETRY_MS, classifyError } from "./logic/errors";
import { checkContacts, contactMatches } from "./logic/contactCheck";
import { KEEP_SEND_LINES_MS, foldContacted, logLineGoes, outcomeLineGoes, parseDeleteRequest, planDelete } from "./logic/deleteCampaign";
import { isValidEmail, normalizeEmail } from "../../shared/email";
import { isExcluded, normalizeExclusion } from "./logic/exclusions";
import { computeNextSendAt } from "./logic/gap";
import { idleReason } from "./logic/plan";
import { buildQueueRows, countByStatus } from "./logic/queue";
import { withArchive } from "./logic/archive";
import { type LogEntry, type QueueRow, isPending } from "./logic/rows";
import { secretsMatch } from "./logic/secret";
import { clearSendNow, isSendNow, markSendNow, parseIds, planSendNow } from "./logic/sendNow";
import { parseSettings, settingsToCells } from "./logic/settings";
import {
  MAX_TEST_EMAILS_PER_DAY,
  TEST_EMAIL_CODE,
  buildTestEmail,
  draftTestEmail,
  countTestEmailsToday,
  lastTestEmailAt,
  testEmailId,
} from "./logic/testEmail";
import { todaysCap } from "./dailyCap";
import { sha256Hex } from "./digest";
import { needsAuthorization } from "./auth";
import { foundInSent, ownerEmail, recentBounces, sendEmail } from "./sender";
import {
  TABS,
  appendContacted,
  appendExclusion,
  appendLog,
  appendOutcomes,
  appendQueueRows,
  deleteRowsWhere,
  readContacted,
  readExclusions,
  readLog,
  readOutcomes,
  readAllQueue,
  readArchive,
  readQueue,
  readSettings,
  unarchiveQueueRow,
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
  "undoSendNow",
  "updateSender",
  "undoSenderUpdate",
  "renameSheet",
  "setTestMode",
];

/** SendSettingsInput keys; pushSettings writes the send settings only when one is present. */
const SEND_KEYS = ["dailySends", "dailySendsMin", "gapRangeMinutes", "sendWindow"] as const;

/** Answered without the lock: they write nothing (M7 §10). */
const READ_ONLY: Partial<Record<ApiAction, (payload: unknown) => ApiResponse>> = {
  listQueue: () => listQueue(),
  getQueueItem: (payload) => getQueueItem(payload),
  checkSent: (payload) => checkSent(payload),
};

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
  if (!lock.tryLock(10_000)) return { ok: false, error: "busy" };
  try {
    const now = new Date();
    // 1.10.0: every locked action may change what the trigger should do, so its next run is a full one.
    state.wakeNow();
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
        return sendTestEmail(now, request.payload);
      case "removeQueued":
        return changeRow(request.payload, (row) => removeRow(row, now), now);
      case "restoreQueued":
        return changeRow(request.payload, (row) => restoreRow(row, readExclusions(), now), now);
      case "editQueued": {
        const p = isRecord(request.payload) ? request.payload : {};
        return changeRow(request.payload, (row) => editRow(row, { subject: p.subject, body: p.body, optOutLine: p.optOutLine }, now, sha256Hex), now);
      }
      case "retryFailed":
        return changeRow(request.payload, (row) => retryRow(row, now), now);
      case "resolveUncertain": {
        const as = isRecord(request.payload) ? request.payload.as : undefined;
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
      case "updateSender":
        return updateSender(request.payload);
      case "undoSenderUpdate":
        return undoSenderUpdate();
      case "renameSheet":
        return renameSheet(request.payload);
      case "setTestMode":
        return setTestMode(request.payload);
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

function addToQueue(payload: unknown, now: Date): ApiResponse {
  // 1.10.0: archived ids count too, so an old email is never queued twice.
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
  return { ok: true, data: { value, skipped: exclude(value, "extension", now) } };
}

/** Adds a normalised exclusion once and skips the pending rows it matches. */
function exclude(value: string, source: string, now: Date): number {
  if (!readExclusions().some((e) => normalizeExclusion(e) === value)) {
    appendExclusion(value, source, now.toISOString());
  }
  return skipPending((r) => isExcluded(r.to, [value]), STATUS_REASONS.excluded, now);
}

// ---------------------------------------------------------------------------
// M7: campaign controls and outcomes.

function view(row: QueueRow, now = new Date(), timeZone = userTimeZone()): QueueItemView {
  const { body: _body, contentHash: _hash, ...rest } = row;
  // 1.8.0: only a Send now that still applies is shown.
  return { ...rest, sendNowAt: isSendNow(row, now, timeZone) ? row.sendNowAt : "" };
}

function payloadId(payload: unknown): string | null {
  const id = isRecord(payload) ? payload.id : undefined;
  return typeof id === "string" && id.trim() !== "" && id.length <= 100 ? id.trim() : null;
}

function listQueue(): ApiResponse<ListQueueResult> {
  const now = new Date();
  const timeZone = userTimeZone();
  const items = readAllQueue().map((row) => view(row, now, timeZone));
  const outcomes = [...foldOutcomes(readOutcomes()).values()];
  return { ok: true, data: { items, outcomes } };
}

function getQueueItem(payload: unknown): ApiResponse<QueueItemFull> {
  const id = payloadId(payload);
  if (id === null) return { ok: false, error: "invalid_id" };
  const row = readAllQueue().find((r) => r.id === id);
  if (!row) return { ok: false, error: "not_found" };
  const { contentHash: _hash, ...rest } = row;
  return { ok: true, data: { ...rest, sendNowAt: view(row).sendNowAt } };
}

/** NFR09: looks for this email in Gmail Sent since it was approved. */
function checkSent(payload: unknown): ApiResponse {
  const id = payloadId(payload);
  if (id === null) return { ok: false, error: "invalid_id" };
  const row = readAllQueue().find((r) => r.id === id);
  if (!row) return { ok: false, error: "not_found" };
  return { ok: true, data: { found: foundInSent(row.to, row.subject, Date.parse(row.approvedAt) || 0) } };
}

/** Applies one user change to one row, read under the lock (M7 §4–§6). */
function changeRow(payload: unknown, change: (row: QueueRow) => RowChange, now: Date): ApiResponse<QueueItemView> {
  const id = payloadId(payload);
  if (id === null) return { ok: false, error: "invalid_id" };
  const rows = readQueue();
  const index = rows.findIndex((r) => r.id === id);
  // 1.10.0: an archived row (sent or cancelled long ago) goes back to the Queue only if the change applies.
  const archived = index < 0 ? readAllQueue().find((r) => r.id === id) : undefined;
  if (index < 0 && !archived) return { ok: false, error: "not_found" };
  const result = change(archived ?? rows[index]);
  if ("error" in result) return result.message ? { ok: false, error: `${result.error}: ${result.message}` } : { ok: false, error: result.error };
  if (archived) unarchiveQueueRow(result.row);
  else writeQueueRow(index, result.row);
  appendLog({ timestamp: now.toISOString(), queueId: id, to: result.row.to, status: result.log.status, code: result.log.code });
  console.log(`${result.log.code} ${id}`);
  return { ok: true, data: view(result.row, now) };
}

/** FR27 (M7 §7): records one outcome change; opted out and bounced add exclusions (C10, C11). */
function recordOutcome(payload: unknown, now: Date): ApiResponse<RecordOutcomeResult> {
  if (!isRecord(payload)) return { ok: false, error: "invalid_payload" };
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
  const excluded: string[] = [];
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

/** M7 §8: sent recipients named in a recent bounce are recorded once as bounced and excluded (C10). */
function syncBounces(now: Date): ApiResponse {
  const rows = readAllQueue();
  const lastSent = new Map<string, QueueRow>();
  for (const r of rows) if (r.status === "sent") lastSent.set(normalizeEmail(r.to), r);
  const known = foldOutcomes(readOutcomes());
  // 1.6.0: recent sends of deleted campaigns are checked too (bounces are searched 7 days back).
  const recent = [...foldContacted(readContacted()).values()].filter((e) => e.status === "sent" && now.getTime() - Date.parse(e.at) < KEEP_SEND_LINES_MS);
  const everyone = new Set([...lastSent.keys(), ...recent.map((e) => e.to)]);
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

/**
 * 1.6.0: deletes one campaign (see logic/deleteCampaign.ts). Order matters
 * if a step fails: who was emailed is recorded first, then waiting rows are
 * cancelled, and only then is anything removed.
 */
function deleteCampaign(payload: unknown, now: Date): ApiResponse<DeleteCampaignResult> {
  const request = parseDeleteRequest(payload);
  if ("error" in request) return { ok: false, error: request.error };
  const { campaignId, forget } = request;
  const plan = planDelete(readAllQueue(), campaignId);
  if ("error" in plan) return { ok: false, error: plan.error };

  const addresses = new Set(plan.addresses);
  if (forget) deleteRowsWhere(TABS.contacted, (e) => addresses.has(normalizeEmail(e.to)));
  else if (plan.emailed.length > 0) appendContacted(plan.emailed);

  const cancelled = skipPending((r) => r.campaignId === campaignId, STATUS_REASONS.cancelled, now);
  const removedRows =
    deleteRowsWhere(TABS.queue, (r) => r.campaignId === campaignId) + deleteRowsWhere(TABS.archive, (r) => r.campaignId === campaignId);
  let keptLogLines = 0;
  const removedLogLines = deleteRowsWhere(TABS.log, (e) => {
    const goes = logLineGoes(e as LogEntry, plan.ids, now);
    if (!goes && plan.ids.has(e.queueId)) keptLogLines++;
    return goes;
  });
  deleteRowsWhere(TABS.outcomes, (e) => outcomeLineGoes(e as unknown as OutcomeEntry, plan.orphans));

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
      contacts,
    },
  };
}

/**
 * 1.8.0 (FR33): marks waiting rows Send now, up to the room left under
 * today's cap; the rest stay on the normal schedule. Refused while paused:
 * resume first. The tick still runs every check before each send.
 */
function sendNow(payload: unknown, now: Date): ApiResponse<SendNowResult> {
  const request = parseIds(payload);
  if ("error" in request) return { ok: false, error: request.error };
  if (state.isPaused()) return { ok: false, error: "paused" };
  const rows = readQueue();
  const timeZone = userTimeZone();
  const settings = parseSettings(readSettings());
  const plan = planSendNow(rows, request.ids, countSendsLast24h(readLog(), now), todaysCap(settings, now, timeZone), now, timeZone);
  const items: QueueItemView[] = [];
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
  return { ok: true, data: { marked: plan.mark.map((i) => rows[i].id), overCap: plan.overCap, notPending: plan.notPending, weekendOnly: plan.weekendOnly, items } };
}

/** 1.8.0: Undo for emails not sent yet: back to the normal schedule. */
function undoSendNow(payload: unknown, now: Date): ApiResponse<UndoSendNowResult> {
  const request = parseIds(payload);
  if ("error" in request) return { ok: false, error: request.error };
  const wanted = new Set(request.ids);
  const rows = readQueue();
  const undone: string[] = [];
  const items: QueueItemView[] = [];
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

/**
 * M3 §2.2: writes the clamped send settings to the Settings tab (only the
 * PUSHABLE keys, never DEV_MODE, DEV_ALLOWLIST or WEBAPP_URL) and returns
 * what the Sheet now holds, so the extension can show any adjusted value.
 */
function pushSettings(payload: unknown): ApiResponse {
  if (!isRecord(payload)) return { ok: false, error: "invalid_settings" };
  // M7: a request with only alertEmail must not reset the send settings to their defaults.
  const hasSend = SEND_KEYS.some((k) => k in payload) || !("alertEmail" in payload);
  const cells: Record<string, string> = hasSend ? settingsToCells(clampSendSettings(payload as SendSettingsInput)) : {};
  if (typeof payload.alertEmail === "boolean") cells.ALERT_EMAIL = payload.alertEmail ? "TRUE" : "FALSE";
  writeSettings(cells);
  const after = parseSettings(readSettings());
  return { ok: true, data: { settings: after.send, alertEmail: after.alertEmail } };
}

/**
 * M3 §2.3: a fixed email to the account owner. Counts toward the daily cap,
 * at most 3 a day, ignores the window, DEV_MODE and the gap (FR23
 * exception), never changes nextSendAt, and is left out of the bounce check.
 * Logged "sending" first, so an interrupted send still counts toward the cap;
 * a failed send is logged "uncertain" and never retried (NFR09).
 */
function sendTestEmail(now: Date, payload?: unknown): ApiResponse {
  // 1.11.0: a payload is the user's draft (Review → Send a test to myself); none is the fixed setup test.
  const email = payload === undefined || payload === null ? buildTestEmail() : draftTestEmail(payload);
  if (email === null) return { ok: false, error: "invalid_test_email" };
  if (needsAuthorization()) return { ok: false, error: "needs_authorization" };
  const to = ownerEmail();
  if (to === null) return { ok: false, error: "needs_authorization" };
  if (!isValidEmail(to)) return { ok: false, error: "no_owner_email" };
  const settings = parseSettings(readSettings());
  const log = readLog();
  const timeZone = userTimeZone();
  if (capReached(countSendsLast24h(log, now), todaysCap(settings, now, timeZone))) {
    return { ok: false, error: "cap_reached" };
  }
  const hold = state.getGoogleLimitUntil();
  if (hold !== null && now.getTime() < hold) return { ok: false, error: "google_limit" };
  const testsToday = countTestEmailsToday(log, now, timeZone);
  if (testsToday >= MAX_TEST_EMAILS_PER_DAY) return { ok: false, error: "test_limit_reached" };
  const entry = { timestamp: now.toISOString(), queueId: testEmailId(now, testsToday + 1), to, code: TEST_EMAIL_CODE };
  appendLog({ ...entry, status: "sending" });
  try {
    sendEmail(to, email.subject, email.body);
  } catch (error) {
    // 1.10.0: Google's quota means it wasn't sent; sending holds and continues by itself.
    if (classifyError(error) === "quota") {
      appendLog({ ...entry, status: "failed" });
      state.holdForGoogleLimit(now.getTime() + GOOGLE_LIMIT_RETRY_MS);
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

export function getStatus(now: Date): SenderStatus {
  const settings = parseSettings(readSettings());
  const next = state.getNextSendAt();
  const paused = state.isPaused();
  const rows = readQueue();
  const log = readLog();
  const timeZone = userTimeZone();
  const { sendWindow } = settings.send;
  const dailyCap = todaysCap(settings, now, timeZone);
  const hold = state.getGoogleLimitUntil();
  const googleLimitUntil = hold !== null && now.getTime() < hold ? hold : null;
  const capFrees = capFreesAtMs(log, now, dailyCap);
  const lastRun = state.getLastRunAt();
  return {
    counts: countByStatus(withArchive(rows, readArchive())),
    sentToday: countSendsLast24h(log, now),
    dailyCap,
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
      dailyCap,
      googleLimitUntilMs: googleLimitUntil,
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
    alertEmail: settings.alertEmail,
    ...accountIdField(),
    capFreesAt: capFrees === null ? null : new Date(capFrees).toISOString(),
    googleLimitUntil: googleLimitUntil === null ? null : new Date(googleLimitUntil).toISOString(),
    lastRunAt: lastRun === null ? null : new Date(lastRun).toISOString(),
    undoVersion: state.getUndo()?.senderVersion ?? null,
    ...sheetFields(),
  };
}

/** 1.16.0: the Sheet's name and link; left out if Google won't say. */
function sheetFields(): { sheetName?: string; sheetUrl?: string } {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    return { sheetName: ss.getName(), sheetUrl: ss.getUrl() };
  } catch {
    return {};
  }
}

/**
 * 1.16.0: names the Sheet. From the setup wizard ({name}) only while it's
 * still "Copy of Striker", never a name the user already chose; from
 * Settings → Rename ({name, always: true}) whatever it's called now.
 */
/**
 * 1.18.0: the Test mode switch (the user confirmed in the extension). Only
 * DEV_MODE changes; DEV_ALLOWLIST stays. Emails already skipped in test
 * mode stay skipped.
 */
function setTestMode(payload: unknown): ApiResponse<SetTestModeResult> {
  const on = isRecord(payload) ? payload.on : undefined;
  if (typeof on !== "boolean") return { ok: false, error: "invalid_test_mode" };
  writeSettings({ DEV_MODE: on ? "TRUE" : "FALSE" });
  return { ok: true, data: { devMode: parseSettings(readSettings()).devMode } };
}

function renameSheet(payload: unknown): ApiResponse<RenameSheetResult> {
  const p = isRecord(payload) ? payload : {};
  const name = cleanSheetName(p.name);
  if (name === null) return { ok: false, error: "invalid_sheet_name" };
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const current = ss.getName();
  const renamed = (p.always === true || isUnrenamedCopy(current)) && current !== name;
  if (renamed) ss.rename(name);
  return { ok: true, data: { renamed, name: renamed ? name : current, url: ss.getUrl() } };
}

/**
 * 1.15.0 (M11): replaces the sender with the bundle the extension shipped,
 * only when the user clicked Update. Checked first: the bundle's own version
 * must be newer (never a downgrade) and match, and its SHA-256 must equal
 * the hash the extension shipped with. The same deployment is kept, so the
 * URL and connection code don't change; the old version stays saved for Undo.
 * Runs under the lock, so never while an email is being sent.
 */
function updateSender(payload: unknown): ApiResponse<UpdateSenderResult> {
  if (!isRecord(payload)) return { ok: false, error: "invalid_bundle" };
  const { code, manifest, sha256, version } = payload;
  if (typeof code !== "string" || typeof manifest !== "string" || typeof sha256 !== "string" || typeof version !== "string") {
    return { ok: false, error: "invalid_bundle" };
  }
  if (code.length > 2_000_000 || manifest.length > 20_000 || bundleVersion(code) !== version) return { ok: false, error: "invalid_bundle" };
  try {
    JSON.parse(manifest);
  } catch {
    return { ok: false, error: "invalid_bundle" };
  }
  const order = compareVersions(version, SENDER_VERSION);
  if (order === null) return { ok: false, error: "invalid_bundle" };
  if (order < 0) return { ok: false, error: "downgrade" };
  if (order === 0) return { ok: false, error: "same_version" };
  if (sha256Hex(bundleDigestInput(code, manifest)) !== sha256.toLowerCase()) return { ok: false, error: "hash_mismatch" };
  const installed = installBundle(code, manifest, `Striker sender ${version}`);
  if (!installed.ok) return { ok: false, error: installed.error };
  state.setUndo({ versionNumber: installed.previous, senderVersion: SENDER_VERSION });
  console.log(`sender updated: ${SENDER_VERSION} -> ${version}`);
  return { ok: true, data: { from: SENDER_VERSION, to: version } };
}

/** 1.15.0: puts back the version the last update replaced (its code and the deployment). */
function undoSenderUpdate(): ApiResponse<UndoSenderUpdateResult> {
  const undo = state.getUndo();
  if (!undo) return { ok: false, error: "nothing_to_undo" };
  const restored = restoreVersion(undo.versionNumber, `Striker sender ${undo.senderVersion} (undo)`);
  if (!restored.ok) return { ok: false, error: restored.error };
  state.setUndo(null);
  console.log(`sender update undone: back to ${undo.senderVersion}`);
  return { ok: true, data: { restored: undo.senderVersion } };
}

/**
 * 1.5.0: a short hash of the account the sender runs as, never the address.
 * Lets test tooling tell two senders' accounts apart (bounce tests must not
 * run from the real sending account). Missing when Google won't say.
 */
function accountIdField(): { accountId?: string } {
  const email = ownerEmail();
  return email ? { accountId: sha256Hex(email.trim().toLowerCase()).slice(0, 16) } : {};
}
