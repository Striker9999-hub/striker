import { optOutSatisfied } from "../../../shared/optout";
import { type IdleReason, STATUS_REASONS } from "../../../shared/types";
import { isAllowedRecipient } from "./allowlist";
import { isSheetsError } from "./cells";
import { type Digest, contentMatches } from "./integrity";
import { capReached, countSendsLast24h } from "./cap";
import { isExcluded } from "./exclusions";
import { sendableIndices } from "./queue";
import { isInsideWeekendWindow, isInsideWindow, resolveTimeZone } from "./window";
import { WEEKEND_NOTE } from "../../../shared/limits";
import { gapPassed } from "./gap";
import { type LogEntry, type QueueRow, isPending } from "./rows";
import { isSendNow, sendNowReadyAt } from "./sendNow";
import type { Settings } from "./settings";

export interface PlanInput {
  now: Date;
  paused: boolean;
  settings: Settings;
  userTimeZone: string;
  nextSendAtMs: number | null;
  log: readonly LogEntry[];
  rows: readonly QueueRow[];
  exclusions: readonly string[];
  digest: Digest;
  /** 1.9.0: today's total from the daily range; missing = the top of the range. */
  dailyCap?: number;
  /** 1.10.0: Gmail refused a send for Google's daily quota; nothing goes before this time. */
  googleLimitUntilMs?: number | null;
}

export type TickIdle = "paused" | "google_limit" | "cap" | "nothing_sendable" | "gap";

export interface TickPlan {
  /** Pending rows that must be skipped, with the reason. */
  skips: { index: number; reason: string }[];
  /** Row to send now. */
  send: number | null;
  /** Row that will be sent once the gap passes. */
  scheduled: number | null;
  /** 1.8.0: when `scheduled` goes; null = the stored next send time. */
  scheduledAtMs: number | null;
  /** 1.8.0: the row to send or scheduled is a Send now row (the next gap is exactly the minimum). */
  sendNow: boolean;
  idle: TickIdle | null;
}

/** Why a pending row must not be sent, re-checked right before every send. */
export function skipReason(
  row: QueueRow,
  settings: Settings,
  exclusions: readonly string[],
  digest: Digest,
): string | null {
  if (isSheetsError(row.subject) || isSheetsError(row.body)) return STATUS_REASONS.sheetsError;
  if (!contentMatches(row, digest)) return STATUS_REASONS.contentChanged;
  if (isExcluded(row.to, exclusions)) return STATUS_REASONS.excluded;
  if (!isAllowedRecipient(row.to, settings.devMode, settings.allowlist)) return STATUS_REASONS.notInDevAllowlist;
  if (!optOutSatisfied(row.body, row.optOutLine)) return STATUS_REASONS.missingOptOut;
  return null;
}

/** Pure decision for one 1-minute tick. The caller applies it. */
export function planTick(input: PlanInput): TickPlan {
  const plan: TickPlan = { skips: [], send: null, scheduled: null, scheduledAtMs: null, sendNow: false, idle: null };
  if (input.paused) return { ...plan, idle: "paused" };
  if (input.googleLimitUntilMs != null && input.now.getTime() < input.googleLimitUntilMs) return { ...plan, idle: "google_limit" };

  // 1.10.0: the cap counts the last 24 hours, not the calendar day.
  const sendsToday = countSendsLast24h(input.log, input.now);
  if (capReached(sendsToday, input.dailyCap ?? input.settings.send.dailySends)) return { ...plan, idle: "cap" };

  const { sendWindow } = input.settings.send;
  const inWindow = (row: QueueRow) => {
    const zone = resolveTimeZone(row.recipientTimeZone, sendWindow.fallbackTimeZone, input.userTimeZone);
    // 1.14.0: weekend notes only in their own fixed window; every other row as before.
    return row.window === WEEKEND_NOTE ? isInsideWeekendWindow(input.now, zone) : isInsideWindow(input.now, sendWindow, zone);
  };

  // 1.8.0: Send now rows first, in Sheet order and whatever their window; then the rest as before.
  const now = (row: QueueRow) => isSendNow(row, input.now, input.userTimeZone);
  const first = input.rows.flatMap((row, i) => (now(row) ? [i] : []));
  const order = [...first, ...sendableIndices(input.rows, (row) => !now(row) && inWindow(row))];

  let next: number | null = null;
  for (const index of order) {
    const reason = skipReason(input.rows[index]!, input.settings, input.exclusions, input.digest);
    if (reason) {
      plan.skips.push({ index, reason });
      continue;
    }
    next = index;
    break;
  }
  if (next === null) return { ...plan, idle: "nothing_sendable" };
  if (now(input.rows[next]!)) {
    // Skips the random gap, never the minimum one after the last send (scheduled or not).
    const readyAt = sendNowReadyAt(input.log);
    if (readyAt !== null && input.now.getTime() < readyAt) return { ...plan, scheduled: next, scheduledAtMs: readyAt, sendNow: true, idle: "gap" };
    return { ...plan, send: next, sendNow: true };
  }
  if (!gapPassed(input.now.getTime(), input.nextSendAtMs)) return { ...plan, scheduled: next, idle: "gap" };
  return { ...plan, send: next };
}

/**
 * getStatus: why the next tick won't send, from the same decision the tick
 * makes. Pending rows that are neither in their window nor about to be
 * skipped mean "outside window"; otherwise there is nothing left to send.
 */
export function idleReason(input: PlanInput): IdleReason | null {
  const plan = planTick(input);
  if (plan.idle === null) return null;
  if (plan.idle === "paused") return "paused";
  if (plan.idle === "google_limit") return "google limit";
  if (plan.idle === "cap") return "cap reached";
  if (plan.idle === "gap") return "waiting for gap";
  const skipped = new Set(plan.skips.map((s) => s.index));
  return input.rows.some((row, i) => isPending(row.status) && !skipped.has(i)) ? "outside window" : "nothing queued";
}
