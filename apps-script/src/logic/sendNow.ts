import { MAX_DAILY_SENDS, MIN_GAP_MINUTES, WEEKEND_NOTE, clampSendSettings } from "../../../shared/limits";
import { dayKey } from "./cap";
import { type LogEntry, type QueueRow, isPending } from "./rows";

/**
 * 1.8.0 "Send now" (FR33). The user picks waiting emails to go out as soon
 * as the gap allows: their window, the weekday rule and the random gap are
 * skipped. Everything else still applies (cap, minimum gap, content and
 * opt-out checks, do-not-contact list, DEV_MODE, automatic pauses), because
 * the tick sends them through the same checks as any other row.
 *
 * A mark applies on the day it was made (the Sheet's time zone) only: a
 * row still waiting the next day, e.g. after a pause, goes back to the
 * normal schedule instead of going out at night.
 */

export const MAX_SEND_NOW_IDS = 200;
export const MIN_GAP_MS = MIN_GAP_MINUTES * 60_000;

/** Log statuses of anything that may have reached Gmail (as the cap counts them). */
const SEND_STATUSES: ReadonlySet<string> = new Set(["sending", "sent", "uncertain"]);

export function isSendNow(row: Pick<QueueRow, "status" | "sendNowAt"> & { window?: string }, now: Date, timeZone: string): boolean {
  // 1.14.0: a weekend note keeps its own window; Send now never applies to it.
  if (!isPending(row.status) || !row.sendNowAt || row.window === WEEKEND_NOTE) return false;
  const at = new Date(row.sendNowAt);
  return !Number.isNaN(at.getTime()) && dayKey(at, timeZone) === dayKey(now, timeZone);
}

/** The latest moment anything was handed to Gmail (any send, test emails included), or null. */
export function lastSendMs(log: readonly LogEntry[]): number | null {
  let last: number | null = null;
  for (const entry of log) {
    if (!SEND_STATUSES.has(entry.status)) continue;
    const at = Date.parse(entry.timestamp);
    if (!Number.isNaN(at) && (last === null || at > last)) last = at;
  }
  return last;
}

/** When a Send now row may go: the minimum gap after the last send (now, if nothing was sent). */
export function sendNowReadyAt(log: readonly LogEntry[]): number | null {
  const last = lastSendMs(log);
  return last === null ? null : last + MIN_GAP_MS;
}

/** Ids from a request: a non-empty list of short strings, at most MAX_SEND_NOW_IDS. */
export function parseIds(payload: unknown): { ids: string[] } | { error: string } {
  const ids = typeof payload === "object" && payload !== null && !Array.isArray(payload) ? (payload as Record<string, unknown>).ids : undefined;
  if (!Array.isArray(ids) || ids.length === 0) return { error: "invalid_ids" };
  if (ids.length > MAX_SEND_NOW_IDS) return { error: "too_many_ids" };
  if (!ids.every((id) => typeof id === "string" && id.trim() !== "" && id.length <= 100)) return { error: "invalid_ids" };
  return { ids: [...new Set(ids.map((id: string) => id.trim()))] };
}

export interface SendNowPlan {
  /** Row indices to mark (or keep marked), in Sheet order. */
  mark: number[];
  overCap: string[];
  notPending: string[];
  /** 1.14.0: weekend notes, which go only in their own window. */
  weekendOnly: string[];
}

/**
 * Which of the requested rows to mark. Room is today's cap minus sends so
 * far minus rows already marked outside this request; the rest stay on the
 * normal schedule. Rows are taken in the Sheet's order.
 */
export function planSendNow(rows: readonly QueueRow[], ids: readonly string[], sentToday: number, dailyCap: number, now: Date, timeZone: string): SendNowPlan {
  const wanted = new Set(ids);
  const cap = Math.min(clampSendSettings({ dailySends: dailyCap }).dailySends, MAX_DAILY_SENDS);
  const markedElsewhere = rows.filter((r) => !wanted.has(r.id) && isSendNow(r, now, timeZone)).length;
  let room = Math.max(0, cap - sentToday - markedElsewhere);
  const plan: SendNowPlan = { mark: [], overCap: [], notPending: [], weekendOnly: [] };
  const found = new Set<string>();
  rows.forEach((row, i) => {
    if (!wanted.has(row.id)) return;
    found.add(row.id);
    if (!isPending(row.status)) plan.notPending.push(row.id);
    else if (row.window === WEEKEND_NOTE) plan.weekendOnly.push(row.id);
    else if (room > 0) {
      plan.mark.push(i);
      room--;
    } else plan.overCap.push(row.id);
  });
  for (const id of ids) if (!found.has(id)) plan.notPending.push(id);
  return plan;
}

/** The row with Send now set; it waits as "queued" until the tick picks it. */
export function markSendNow(row: QueueRow, now: Date, timeZone: string): QueueRow {
  if (isSendNow(row, now, timeZone)) return row;
  return { ...row, sendNowAt: now.toISOString(), updatedAt: now.toISOString() };
}

/** Back to the normal schedule: the tick schedules it again when its turn comes. */
export function clearSendNow(row: QueueRow, now: Date): QueueRow {
  return { ...row, sendNowAt: "", status: "queued", scheduledAt: "", updatedAt: now.toISOString() };
}
