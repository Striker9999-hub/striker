/**
 * Follow-up campaigns from a ready-made CSV (9 Dec 2026, built before M8).
 *
 * A list imported as follow-ups holds a second email per person already
 * emailed. Each goes out as a new email with the file's subject, at least
 * 2 business days (Mon–Fri; setting 2–14, 9 Dec 2026) after that person's
 * first email (a Friday email's follow-up is due Tuesday), through the
 * usual review, approval, cap and window. Left out: no first email sent yet, too soon, replied,
 * opted out, bounced, "Not now", do-not-contact, or already followed up.
 * When M8 is built these switch to replies in the same thread.
 *
 * The facts come from the sender's queue (every row, archived ones too, and
 * every outcome) and are cached here; they are checked again right before
 * queueing, so a reply that arrived meanwhile still leaves the person out.
 */
import { normalizeEmail } from "@/shared/email";
import type { ListQueueResult, Outcome } from "@/shared/types";
import { senderCall } from "./campaign";

/** Business days (Mon–Fri) to wait after the first email. */
export const FOLLOW_UP_DAYS = { min: 2, max: 14, default: 2 } as const;
const KEY = "followUpFacts";

export function clampFollowUpDays(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return FOLLOW_UP_DAYS.default;
  return Math.min(FOLLOW_UP_DAYS.max, Math.max(FOLLOW_UP_DAYS.min, Math.round(n)));
}

export const followUpDaysItem = storage.defineItem<number>("local:followUpBusinessDays", { fallback: FOLLOW_UP_DAYS.default });

export async function loadFollowUpDays(): Promise<number> {
  return clampFollowUpDays(await followUpDaysItem.getValue());
}

export async function saveFollowUpDays(v: unknown): Promise<number> {
  const days = clampFollowUpDays(v);
  await followUpDaysItem.setValue(days);
  return days;
}

/**
 * `days` business days after `from`, same clock time, in this computer's
 * time zone: Saturday and Sunday don't count (Fri + 2 → Tue, Sat + 2 → Tue).
 */
export function addBusinessDays(from: Date, days: number): Date {
  const d = new Date(from.getTime());
  for (let left = days; left > 0; ) {
    d.setDate(d.getDate() + 1);
    const wd = d.getDay();
    if (wd !== 0 && wd !== 6) left--;
  }
  return d;
}

/** What the sender's queue says about one address. */
export interface FollowUpFact {
  /** The earliest sent email to this address. */
  firstSentAt?: string;
  /** The latest sent email to this address (weekend notes wait from it). */
  lastSentAt?: string;
  /** Rows still waiting or that may have gone out (queued, scheduled, sending, uncertain). */
  pending?: number;
  /** Rows that went out or still may (sent, uncertain, queued, scheduled, sending). */
  rows: number;
  outcomes: Outcome[];
}

export interface FollowUpFacts {
  checkedAt: string;
  byEmail: Record<string, FollowUpFact>;
}

export type FollowUpReason = "not_checked" | "not_emailed" | "too_soon" | "replied" | "opted_out" | "bounced" | "not_now" | "followed_up" | "max_emails" | "pending";

export type FollowUpVerdict = { ok: true; firstSentAt: string } | { ok: false; reason: FollowUpReason; from?: string };

const LIVE = new Set(["sent", "uncertain", "queued", "scheduled", "sending"]);

/** The facts per address from listQueue. */
export function factsFromQueue(r: ListQueueResult, now: Date): FollowUpFacts {
  const byEmail: Record<string, FollowUpFact> = {};
  const fact = (to: string) => (byEmail[to] ??= { rows: 0, outcomes: [] });
  for (const item of r.items) {
    if (!LIVE.has(item.status)) continue;
    const f = fact(normalizeEmail(item.to));
    f.rows++;
    if (item.status !== "sent") f.pending = (f.pending ?? 0) + 1;
    if (item.status === "sent" && item.sentAt && (!f.firstSentAt || item.sentAt < f.firstSentAt)) f.firstSentAt = item.sentAt;
    if (item.status === "sent" && item.sentAt && (!f.lastSentAt || item.sentAt > f.lastSentAt)) f.lastSentAt = item.sentAt;
  }
  for (const o of r.outcomes) if (o.outcomes.length) fact(normalizeEmail(o.to)).outcomes = [...o.outcomes];
  return { checkedAt: now.toISOString(), byEmail };
}

/** Whether one address may get its follow-up now. */
export function followUpVerdict(facts: FollowUpFacts | null, email: string, now: Date, days: number = FOLLOW_UP_DAYS.default): FollowUpVerdict {
  if (!facts) return { ok: false, reason: "not_checked" };
  const f = facts.byEmail[normalizeEmail(email)];
  const has = (o: Outcome) => !!f?.outcomes.includes(o);
  if (has("bounced")) return { ok: false, reason: "bounced" };
  if (has("opted_out")) return { ok: false, reason: "opted_out" };
  if (has("replied") || has("positive") || has("interview")) return { ok: false, reason: "replied" };
  if (has("not_now")) return { ok: false, reason: "not_now" };
  if (!f?.firstSentAt) return { ok: false, reason: "not_emailed" };
  if (f.rows > 1) return { ok: false, reason: "followed_up" };
  const from = addBusinessDays(new Date(f.firstSentAt), clampFollowUpDays(days));
  if (now < from) return { ok: false, reason: "too_soon", from: from.toISOString() };
  return { ok: true, firstSentAt: f.firstSentAt };
}

/** At most this many emails per person in total (first email, follow-up, weekend note; 9 Dec 2026). */
export const MAX_EMAILS_PER_PERSON = 3;
/** Weekend notes wait at least this many business days after the person's last email. */
export const WEEKEND_NOTE_MIN_BUSINESS_DAYS = 2;

/**
 * Warm weekend notes (9 Dec 2026, sender 1.14.0): to someone already
 * emailed, at least 2 business days after their last email, with nothing
 * else waiting for them, and never a 4th email. The sender sends it only
 * Sat/Sun 10:00–16:00 in their time zone; a weekend that passes unsent
 * waits for the next one.
 */
export function weekendNoteVerdict(facts: FollowUpFacts | null, email: string, now: Date): { ok: true; lastSentAt: string } | { ok: false; reason: FollowUpReason; from?: string } {
  if (!facts) return { ok: false, reason: "not_checked" };
  const f = facts.byEmail[normalizeEmail(email)];
  const has = (o: Outcome) => !!f?.outcomes.includes(o);
  if (has("bounced")) return { ok: false, reason: "bounced" };
  if (has("opted_out")) return { ok: false, reason: "opted_out" };
  if (has("replied") || has("positive") || has("interview")) return { ok: false, reason: "replied" };
  if (has("not_now")) return { ok: false, reason: "not_now" };
  if (!f?.lastSentAt) return { ok: false, reason: "not_emailed" };
  if (f.rows >= MAX_EMAILS_PER_PERSON) return { ok: false, reason: "max_emails" };
  if (f.pending) return { ok: false, reason: "pending" };
  const from = addBusinessDays(new Date(f.lastSentAt), WEEKEND_NOTE_MIN_BUSINESS_DAYS);
  if (now < from) return { ok: false, reason: "too_soon", from: from.toISOString() };
  return { ok: true, lastSentAt: f.lastSentAt };
}

export async function loadFollowUpFacts(): Promise<FollowUpFacts | null> {
  const raw = (await browser.storage.local.get(KEY))[KEY] as FollowUpFacts | undefined;
  return raw && typeof raw.checkedAt === "string" && typeof raw.byEmail === "object" && raw.byEmail !== null ? raw : null;
}

/** Reads the sender's queue and keeps the facts; null when the sender can't be reached (the cache is kept). */
export async function refreshFollowUpFacts(now = new Date()): Promise<FollowUpFacts | null> {
  const r = await senderCall("listQueue");
  if (!r.ok) return null;
  const facts = factsFromQueue(r.data, now);
  await browser.storage.local.set({ [KEY]: facts });
  return facts;
}
