/**
 * Status wording shared by the Sheet's "Show status" dialog and the side
 * panel (M3 design §2.5, §5), so both say the same thing.
 */
import type { EffectiveWindow, PauseReason, SenderStatus } from "./types";

export const PAUSE_HELP: Record<PauseReason, string> = {
  user: "Paused by you.",
  quota: "Paused: Google reported a sending limit. Resume tomorrow.",
  auth: "Paused: authorization was revoked. Run Striker → Set up / repair to re-authorize, then resume.",
  bounces: "Paused: 3 or more of the last 20 emails bounced. Check your contact list before resuming.",
};

/** Shown when getStatus reports needsAuthorization (a scope added by an update isn't granted yet). */
export const AUTHORIZATION_HELP =
  "Google access is incomplete: an update needs a permission you haven't granted yet. Open the Sheet → Striker → Set up / repair and allow access.";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** [1,2,3,4,5] → "Mon–Fri"; [1,3,5] → "Mon, Wed, Fri". */
export function formatDays(days: readonly number[]): string {
  const sorted = [...days].sort((a, b) => a - b);
  const name = (d: number) => DAY_NAMES[d] ?? String(d);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const consecutive = sorted.length > 2 && sorted.every((d, i) => i === 0 || d === (sorted[i - 1] ?? -1) + 1);
  if (consecutive && first !== undefined && last !== undefined) return `${name(first)}–${name(last)}`;
  return sorted.map(name).join(", ");
}

/** "Mon–Fri 09:00–17:00" (+ ", Europe/London for recipients without a time zone"). */
export function formatWindow(window: EffectiveWindow, withTimeZone: boolean): string {
  const base = `${formatDays(window.days)} ${window.start}–${window.end}`;
  return withTimeZone ? `${base}, ${window.timeZone} for recipients without a time zone` : base;
}

/** "14:32" in `timeZone` (the viewer's zone when omitted). */
export function formatClock(iso: string, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone }).format(
    new Date(iso),
  );
}

/**
 * True when `iso` falls on the same calendar day as `now` in `timeZone`: the
 * same day boundary the sender uses for its daily counts. False for a
 * missing or unparsable time.
 */
export function isSameDayIn(iso: string | null | undefined, now: Date, timeZone: string): boolean {
  if (!iso) return false;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return false;
  const key = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  try {
    return key(at) === key(now);
  } catch {
    return false; // unknown time zone
  }
}

export type StatusForText = Pick<
  SenderStatus,
  "paused" | "pauseReason" | "idleReason" | "nextSendAt" | "sentToday" | "dailyCap" | "window" | "capFreesAt" | "googleLimitUntil"
>;

/**
 * One line saying what the sender is doing. `nextSendAt` is only shown for
 * "waiting for gap": in every other state it may be in the past and would
 * read as overdue.
 */
export function statusLine(s: StatusForText, opts: { timeZone?: string; windowTimeZone?: boolean } = {}): string {
  if (s.paused) return PAUSE_HELP[s.pauseReason ?? "user"];
  switch (s.idleReason) {
    case null:
      return "Sending: next email within a minute.";
    case "waiting for gap":
      return s.nextSendAt
        ? `Sending: next email at ${formatClock(s.nextSendAt, opts.timeZone)}.`
        : "Sending: next email within a minute.";
    case "outside window":
      return `Waiting for the sending window (${formatWindow(s.window, opts.windowTimeZone ?? false)}).`;
    case "cap reached":
      // 1.10.0 counts the last 24 hours and says when a place frees up; older senders count the calendar day.
      if (s.capFreesAt === undefined) return `Daily limit reached (${s.sentToday}/${s.dailyCap}). Continues tomorrow.`;
      return s.capFreesAt
        ? `Daily limit reached (${s.sentToday}/${s.dailyCap} in the last 24 hours). Continues at ${formatClock(s.capFreesAt, opts.timeZone)}.`
        : `Daily limit reached (${s.sentToday}/${s.dailyCap} in the last 24 hours).`;
    case "google limit":
      return s.googleLimitUntil
        ? `Google's daily limit reached, continues automatically (next try at ${formatClock(s.googleLimitUntil, opts.timeZone)}).`
        : "Google's daily limit reached, continues automatically.";
    case "nothing queued":
      return "Nothing to send.";
    case "paused":
      return PAUSE_HELP[s.pauseReason ?? "user"];
  }
}

/** "Sent in the last 24 hours" for 1.10.0 senders (rolling cap), "Sent today" for older ones. */
export function sentCountLabel(s: Pick<SenderStatus, "capFreesAt">): string {
  return s.capFreesAt === undefined ? "Sent today" : "Sent in the last 24 hours";
}

/** NFR09 warning, or null when nothing is uncertain. */
export function uncertainWarning(uncertain: number): string | null {
  if (uncertain <= 0) return null;
  const n = uncertain === 1 ? "1 email" : `${uncertain} emails`;
  return `${n} may or may not have gone out. Striker won't retry them. Check Gmail Sent, then mark them in the Queue tab.`;
}

/** 1.10.0: no full run for this long while emails wait means the trigger stopped. */
export const WATCHDOG_MINUTES = 30;

function duration(minutes: number): string {
  if (minutes < 120) return `${minutes} minutes`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} hours` : `${Math.floor(hours / 24)} days`;
}

/**
 * 1.10.0 watchdog: the sender records each full run (at least every 15
 * minutes while its trigger works). No run for WATCHDOG_MINUTES while an
 * email is due or waiting for its gap means the trigger stopped. Null for
 * senders that don't report lastRunAt.
 */
export function watchdogWarning(
  s: Pick<SenderStatus, "paused" | "idleReason" | "lastRunAt">,
  now: Date,
): string | null {
  if (s.paused || !s.lastRunAt) return null;
  if (s.idleReason !== null && s.idleReason !== "waiting for gap") return null;
  const at = Date.parse(s.lastRunAt);
  if (Number.isNaN(at)) return null;
  const minutes = Math.floor((now.getTime() - at) / 60_000);
  if (minutes < WATCHDOG_MINUTES) return null;
  return (
    `The sender hasn't run for ${duration(minutes)}, and emails are waiting. ` +
    "Open your Sheet → Striker → Set up / repair to restart its timer. " +
    "If it still doesn't run, open Extensions → Apps Script → Executions and look for errors: " +
    "Google may have stopped it for today after too much run time."
  );
}
