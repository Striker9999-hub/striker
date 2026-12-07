import { MIN_GAP_MINUTES } from "../../shared/limits";
import { type PauseReason, STATUS_REASONS } from "../../shared/types";
import { alertPause } from "./alert";
import { bounceThresholdReached, countBouncedRecipients, recentSentRecipients } from "./logic/bounces";
import { archivable } from "./logic/archive";
import { dayKey } from "./logic/cap";
import { GOOGLE_LIMIT_RETRY_MS, classifyError, outcomeForError } from "./logic/errors";
import { computeNextSendAt } from "./logic/gap";
import { type PlanInput, planTick } from "./logic/plan";
import { stuckSendingIndices } from "./logic/queue";
import type { QueueRow } from "./logic/rows";
import { parseSettings } from "./logic/settings";
import { todaysCap } from "./dailyCap";
import { sha256Hex } from "./digest";
import { foundInSent, recentBounces, sendEmail } from "./sender";
import { nextWakeMs } from "./logic/wake";
import { appendLog, archiveQueueRows, readExclusions, readLog, readQueue, readSettings, userTimeZone, writeQueueRow } from "./sheet";
import {
  finishRun,
  getArchivedOn,
  getBounceAckAt,
  getGoogleLimitUntil,
  getNextRunAt,
  getNextSendAt,
  holdForGoogleLimit,
  isPaused,
  pause,
  setArchivedOn,
  setNextSendAt,
} from "./state";

/** A row still "sending" after this long was interrupted (executions cap at 6 min). */
const STUCK_AFTER_MS = 10 * 60_000;

/**
 * Time-driven trigger, every minute. At most one email per tick. 1.10.0:
 * until the wake time the last full run stored, a tick only reads that one
 * property (Google allows 90 minutes of trigger time a day on personal
 * accounts; a full run reads several tabs).
 */
export function tick(): void {
  const wake = getNextRunAt();
  if (wake !== null && Date.now() < wake) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    const now = new Date();
    finishRun(now.getTime(), runTick(now));
  } finally {
    lock.releaseLock();
  }
}

function update(rows: QueueRow[], index: number, changes: Partial<QueueRow>, now: Date): QueueRow {
  const row = { ...rows[index], ...changes, updatedAt: now.toISOString() };
  rows[index] = row;
  writeQueueRow(index, row);
  return row;
}

function log(row: QueueRow, status: string, code: string, now: Date): void {
  appendLog({ timestamp: now.toISOString(), queueId: row.id, to: row.to, status, code });
}

/** One full run; returns when the next full run is due (null = the next minute). */
function runTick(now: Date): number | null {
  const rows = readQueue();
  recoverStuckRows(rows, now);

  const settings = parseSettings(readSettings());
  const timeZone = userTimeZone();
  const sendLog = readLog();
  const caps = new Map<string, number>();
  const capFor = (at: Date) => {
    const day = dayKey(at, timeZone);
    if (!caps.has(day)) caps.set(day, todaysCap(settings, at, timeZone));
    return caps.get(day)!;
  };
  const input: PlanInput = {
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
    googleLimitUntilMs: getGoogleLimitUntil(),
  };
  const plan = planTick(input);

  for (const { index, reason } of plan.skips) {
    const row = update(rows, index, { status: "skipped", statusReason: reason }, now);
    log(row, "skipped", reason, now);
    console.log(`skipped ${row.id}: ${reason}`);
  }

  // Only one row is ever "scheduled": the one that goes next.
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
    // The skips above were written to `rows`, so the replay sees them as done.
    return nextWakeMs({ ...input, rows }, capFor, { rows, afterMs: STUCK_AFTER_MS });
  }

  // FR24: check bounces only when about to send.
  const bounced = countBouncedRecipients(recentSentRecipients(sendLog), recentBounces(), getBounceAckAt());
  if (bounceThresholdReached(bounced)) {
    pause("bounces");
    console.log(`auto-paused: bounces=${bounced}`);
    alertPause("bounces", settings, now);
    return null;
  }

  // 1.8.0: after a Send now email the next one (Send now or scheduled) waits exactly the minimum gap.
  const gap: readonly [number, number] = plan.sendNow ? [MIN_GAP_MINUTES, MIN_GAP_MINUTES] : settings.send.gapRangeMinutes;
  const paused = sendOne(rows, plan.send, gap, now);
  if (paused) alertPause(paused, settings, now);
  return null;
}

/** 1.10.0: once a day, on a run that sends nothing, old finished rows move to QueueArchive. */
function archiveOncePerDay(now: Date, timeZone: string): void {
  const today = dayKey(now, timeZone);
  if (getArchivedOn() === today) return;
  const moved = archiveQueueRows((row) => archivable(row, now.getTime()));
  setArchivedOn(today);
  if (moved > 0) console.log(`archived ${moved} rows`);
}

/** Sends one row; returns the pause reason when the error paused the sender. */
function sendOne(rows: QueueRow[], index: number, gapRange: readonly [number, number], now: Date): PauseReason | null {
  let row = rows[index];
  const attempts = Number(row.attempts) + 1 || 1;
  const retried = attempts > 1 || row.statusReason === STATUS_REASONS.retryRequested;

  // NFR09: a retry (automatic, or asked for by the user, M7 §4) first checks
  // whether an earlier attempt actually went out.
  if (retried && foundInSent(row.to, row.subject, Date.parse(row.approvedAt))) {
    row = update(rows, index, { status: "sent", statusReason: "", sentAt: now.toISOString() }, now);
    log(row, "sent", "found_in_sent", now);
    return null;
  }

  row = update(rows, index, { status: "sending", attempts: String(attempts), scheduledAt: "" }, now);
  log(row, "sending", "", now);
  SpreadsheetApp.flush(); // persist "sending" before handing to Gmail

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

/** NFR09: interrupted sends become "sent" if found in Gmail Sent, else "uncertain". */
function recoverStuckRows(rows: QueueRow[], now: Date): void {
  for (const index of stuckSendingIndices(rows, now.getTime(), STUCK_AFTER_MS)) {
    const row = rows[index];
    const since = Date.parse(row.updatedAt) || Date.parse(row.approvedAt) || 0;
    if (foundInSent(row.to, row.subject, since - 60_000)) {
      log(update(rows, index, { status: "sent", statusReason: "", sentAt: row.updatedAt }, now), "sent", "found_in_sent", now);
    } else {
      const reason = STATUS_REASONS.stuckSending;
      log(update(rows, index, { status: "uncertain", statusReason: reason }, now), "uncertain", "stuck_sending", now);
    }
  }
}
