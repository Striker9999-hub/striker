import { normalizeEmail } from "../../../shared/email";
import type { LogEntry } from "./rows";

/** FR24: pause when 3+ of the last 20 sent recipients bounced. */
export const BOUNCE_LOOKBACK_SENDS = 20;
export const BOUNCE_PAUSE_THRESHOLD = 3;

export interface BounceMessage {
  date: number;
  text: string;
}

/** SendLog codes of emails to the owner, which never take a place in the window. */
const OWNER_CODES: readonly string[] = ["test_email", "pause_alert"];

/** Owner test emails (M3 §2.3) and pause alerts (M7 C12) never take a place in the window. */
export function recentSentRecipients(log: readonly LogEntry[], n = BOUNCE_LOOKBACK_SENDS): string[] {
  return log
    .filter((e) => e.status === "sent" && !OWNER_CODES.includes(e.code))
    .slice(-n)
    .map((e) => normalizeEmail(e.to));
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Counts distinct recipients that appear in a bounce newer than the last
 * acknowledgement (resume). The address must stand alone in the text:
 * "bob@x.com" doesn't match "jimbob@x.com" or "bob@x.com.au", but does match
 * "<bob@x.com>" or "bob@x.com." at the end of a sentence.
 */
export function countBouncedRecipients(
  recipients: readonly string[],
  bounces: readonly BounceMessage[],
  ackAtMs: number,
): number {
  return bouncedRecipients(recipients, bounces, ackAtMs).length;
}

/** The recipients (deduplicated, in order) named in a bounce newer than `ackAtMs`. */
export function bouncedRecipients(recipients: readonly string[], bounces: readonly BounceMessage[], ackAtMs: number): string[] {
  const fresh = bounces.filter((b) => b.date > ackAtMs).map((b) => b.text.toLowerCase());
  const out: string[] = [];
  for (const r of new Set(recipients)) {
    const re = new RegExp(`(^|[^a-z0-9._%+-])${escapeRegExp(r)}($|[^a-z0-9.-]|\\.(?![a-z0-9]))`);
    if (fresh.some((t) => re.test(t))) out.push(r);
  }
  return out;
}

export function bounceThresholdReached(count: number): boolean {
  return count >= BOUNCE_PAUSE_THRESHOLD;
}
