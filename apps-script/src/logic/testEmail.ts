import { OPT_OUT_LINE } from "../../../shared/optout";
import { dayKey } from "./cap";
import type { LogEntry } from "./rows";

/** SendLog code for owner test emails; the bounce check ignores these (M3 §2.3). */
export const TEST_EMAIL_CODE = "test_email";
export const MAX_TEST_EMAILS_PER_DAY = 3;

/**
 * Each test email has its own queue id, so it counts exactly once toward the
 * cap and the daily test limit; `attempt` (1-based, per day) keeps two in the
 * same millisecond apart.
 */
export function testEmailId(now: Date, attempt: number): string {
  return `test-${now.toISOString()}-${attempt}`;
}

/** Test emails attempted today (any outcome), counted by queue id. */
export function countTestEmailsToday(log: readonly LogEntry[], now: Date, timeZone: string): number {
  const today = dayKey(now, timeZone);
  const ids = new Set<string>();
  for (const e of log) {
    if (e.code !== TEST_EMAIL_CODE) continue;
    const at = new Date(e.timestamp);
    if (!Number.isNaN(at.getTime()) && dayKey(at, timeZone) === today) ids.add(e.queueId);
  }
  return ids.size;
}

/**
 * When the latest test email that Gmail accepted went out, or null. Only
 * "sent" rows count: an "uncertain" one may never have arrived. Lets the
 * wizard accept a test email from earlier today (e.g. setup retried after
 * the daily test limit), M3 §2.3.
 */
export function lastTestEmailAt(log: readonly LogEntry[]): string | null {
  let best: number | null = null;
  for (const e of log) {
    if (e.code !== TEST_EMAIL_CODE || e.status !== "sent") continue;
    const at = new Date(e.timestamp).getTime();
    if (!Number.isNaN(at) && (best === null || at > best)) best = at;
  }
  return best === null ? null : new Date(best).toISOString();
}

/**
 * Fixed content, built here: the request can't choose recipient, subject or
 * body, so the secret can't turn the web app into a relay. Carries the
 * opt-out line like every email (NFR16).
 */
export function buildTestEmail(): { subject: string; body: string } {
  return {
    subject: "Striker test email",
    body: [
      "This is a test email from your Striker sender.",
      "",
      "If you can read it, your Sheet can send email from this Gmail account. Striker sends test emails only to the account that owns the sender.",
      "",
      OPT_OUT_LINE,
    ].join("\n"),
  };
}
