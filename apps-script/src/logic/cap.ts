import { MAX_DAILY_SENDS, type SendSettings, clampSendSettings } from "../../../shared/limits";
import type { QueueStatus } from "../../../shared/types";
import type { LogEntry } from "./rows";

export function dayKey(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Anything that may have reached Gmail counts toward the cap. */
const COUNTED: ReadonlySet<string> = new Set<QueueStatus>(["sending", "sent", "uncertain"]);

export function countSendsToday(log: readonly LogEntry[], now: Date, timeZone: string): number {
  const today = dayKey(now, timeZone);
  const ids = new Set<string>();
  for (const entry of log) {
    if (!COUNTED.has(entry.status)) continue;
    const at = new Date(entry.timestamp);
    if (Number.isNaN(at.getTime())) continue;
    if (dayKey(at, timeZone) === today) ids.add(entry.queueId);
  }
  return ids.size;
}

export const DAY_MS = 24 * 60 * 60 * 1000;

/** When each counted email first reached Gmail within the last 24 hours, oldest first. */
function countedTimesLast24h(log: readonly LogEntry[], now: Date): number[] {
  const end = now.getTime();
  const first = new Map<string, number>();
  for (const entry of log) {
    if (!COUNTED.has(entry.status)) continue;
    const at = Date.parse(entry.timestamp);
    if (Number.isNaN(at) || at <= end - DAY_MS || at > end) continue;
    const seen = first.get(entry.queueId);
    if (seen === undefined || at < seen) first.set(entry.queueId, at);
  }
  return [...first.values()].sort((a, b) => a - b);
}

/**
 * 1.10.0: emails counted toward the cap over the last 24 hours (rolling),
 * so no 24 hours ever hold more than the cap, whatever the time zones or
 * Send now. Google's script quota (100 recipients a day on personal
 * accounts) is not tied to the calendar day either.
 */
export function countSendsLast24h(log: readonly LogEntry[], now: Date): number {
  return countedTimesLast24h(log, now).length;
}

/** 1.10.0: when the cap has a free place again, or null when it isn't reached. */
export function capFreesAtMs(log: readonly LogEntry[], now: Date, dailyCap: number): number | null {
  const times = countedTimesLast24h(log, now);
  const cap = Math.min(clampSendSettings({ dailySends: dailyCap }).dailySends, MAX_DAILY_SENDS);
  if (times.length < cap) return null;
  return times[times.length - cap]! + DAY_MS;
}

export function capReached(sendsToday: number, dailyCap: number): boolean {
  const cap = Math.min(clampSendSettings({ dailySends: dailyCap }).dailySends, MAX_DAILY_SENDS);
  return sendsToday >= cap;
}

/**
 * 1.9.0: today's total, picked from the daily range and fixed for the day
 * (the Sheet's time zone). The same seed and day always give the same
 * number, so every tick and getStatus agree without storing it; changing
 * the range during the day picks again inside the new range.
 */
export function dailyTotal(
  send: Pick<SendSettings, "dailySends" | "dailySendsMin">,
  day: string,
  seed: string,
  digest: (text: string) => string,
): number {
  const { dailySends: max, dailySendsMin: min } = clampSendSettings(send);
  if (min >= max) return max;
  const n = Number.parseInt(digest(`${seed}|${day}`).slice(0, 8), 16);
  return min + (Number.isFinite(n) ? n : 0) % (max - min + 1);
}
