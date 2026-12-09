/**
 * Batch approval and queueing (M6 design §9, §10; FR19, NFR08, NFR09; D2,
 * D13, D14). Approval is recorded first, then the approved emails go to the
 * user's Sheet through the sender's addToQueue, which re-checks every item
 * and reports ids it already has as duplicates, so queueing again after a
 * failure never adds an email twice.
 */
import { optOutLineOf } from "./preferences";
import { OPT_OUT_OFF } from "@/shared/optout";
import { loadPreferences } from "./profileStore";
import type { SendSettings } from "@/shared/limits";
import { isSenderVersionSupported, loadSender, OPT_OUT_OFF_SENDER, WEEKEND_NOTE_SENDER } from "./connection";
import { loadContacts, recipientTimeZone } from "./contacts";
import { finalBody } from "./emailAssembly";
import { blockedDrafts, batchFlags, toSend } from "./draftChecks";
import { fromNameOfSignature } from "@/shared/fromName";
import { leftOutLabel } from "./draftRouting";
import { followUpVerdict, loadFollowUpDays, refreshFollowUpFacts, weekendNoteVerdict } from "./followUps";
import { WEEKEND_NOTE } from "@/shared/limits";
import { fixAllCaps } from "./nameCase";
import { isApproved, loadBatch, saveBatch, setCurrentBatch, signatureFor, type DraftBatch } from "./draftStore";
import { callSender, type SenderError } from "./sender";
import type { QueueItemInput } from "@/shared/types";

/** Mirrors the sender's MAX_ITEMS_PER_REQUEST. */
export const QUEUE_CHUNK = 200;

export interface ScheduleDay {
  /** Local date, YYYY-MM-DD. */
  date: string;
  count: number;
}

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * D14: when `count` new emails would go out, from the daily cap, the average
 * gap and the weekday window (in this computer's time zone; the Sheet uses
 * each recipient's). Emails already queued go first. An estimate only.
 */
export function sendSchedule(count: number, settings: SendSettings, now: Date, opts: { sentToday?: number; alreadyQueued?: number } = {}): ScheduleDay[] {
  const out: ScheduleDay[] = [];
  const gap = (settings.gapRangeMinutes[0] + settings.gapRangeMinutes[1]) / 2;
  const start = minutes(settings.sendWindow.start);
  const end = minutes(settings.sendWindow.end);
  let ahead = opts.alreadyQueued ?? 0;
  let left = count;
  for (let i = 0; left > 0 && i < 60; i++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    if (!settings.sendWindow.days.includes(day.getDay())) continue;
    const from = i === 0 ? Math.max(start, now.getHours() * 60 + now.getMinutes()) : start;
    if (from >= end) continue;
    const fit = Math.floor((end - from) / gap) + 1;
    let capacity = Math.min(settings.dailySends - (i === 0 ? (opts.sentToday ?? 0) : 0), fit);
    if (capacity <= 0) continue;
    const used = Math.min(ahead, capacity);
    ahead -= used;
    capacity -= used;
    const n = Math.min(left, capacity);
    if (n > 0) out.push({ date: localDate(day), count: n });
    left -= n;
  }
  return out;
}

export function scheduleText(days: readonly ScheduleDay[]): string {
  const fmt = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  if (days.length === 0) return "";
  return `About ${days.map((d) => `${d.count} on ${fmt(d.date)}`).join(", ")} (estimate; your Sheet decides, in each recipient's time zone).`;
}

export type QueueResult =
  | { ok: true; added: number; duplicates: number; rejected: { email: string; message: string }[] }
  | { ok: false; error: SenderError | { kind: "blocked" | "nothing" | "no_sender"; message: string } };

/**
 * Approves and queues a batch. Blocking flags or a missing sender stop it
 * before anything is recorded. The approval time is saved before the first
 * request, and each answered chunk marks its drafts queued.
 */
export async function approveAndQueue(
  batchId: string,
  signature: string,
  knownTerms: readonly string[] = [],
  now = new Date(),
  /** M9 U5: queue only the emails approved in review; the others stay out. */
  opts: { onlyApproved?: boolean } = {},
): Promise<QueueResult> {
  const batch = await loadBatch(batchId);
  if (!batch) return { ok: false, error: { kind: "nothing", message: "This batch no longer exists." } };
  const sending = opts.onlyApproved ? toSend(batch).filter(isApproved) : toSend(batch);
  if (sending.length === 0) return { ok: false, error: { kind: "nothing", message: opts.onlyApproved ? "No approved emails to queue." : "No drafted emails to approve." } };
  const ids = new Set(sending.map((d) => d.id));
  // Sender 1.7.0: the user's opt-out line from Profile, sent with each email (1.12.0: OPT_OUT_OFF when turned off).
  const optOutLine = optOutLineOf(await loadPreferences());
  if (blockedDrafts(batchFlags(batch, signature, knownTerms, optOutLine)).some((id) => ids.has(id))) return { ok: false, error: { kind: "blocked", message: "Fix the emails marked “Must fix” first." } };
  const sender = await loadSender();
  if (!sender) return { ok: false, error: { kind: "no_sender", message: "Connect your sender in Settings first." } };
  // Older senders refuse emails without the opt-out line: say why before trying.
  const version = sender.lastCheck?.version;
  if (optOutLine === OPT_OUT_OFF && version && !isSenderVersionSupported(version, OPT_OUT_OFF_SENDER)) {
    return { ok: false, error: { kind: "blocked", message: `Update your sender to ${OPT_OUT_OFF_SENDER} to send emails without the opt-out line, or turn the line back on in Settings → Your email.` } };
  }

  // Weekend notes need a sender that knows their window (1.14.0); an older one would send them on a weekday.
  if (sending.some((d) => d.weekendNote) && !(version && isSenderVersionSupported(version, WEEKEND_NOTE_SENDER))) {
    return { ok: false, error: { kind: "blocked", message: `Update your sender to ${WEEKEND_NOTE_SENDER} to send weekend notes (Settings → Sender).` } };
  }

  // Follow-ups and weekend notes: checked again against the sender's queue right now, so a reply (or bounce, opt-out, Not now) since Review still leaves them out.
  const rejected: { email: string; message: string }[] = [];
  let toQueue = sending;
  if (sending.some((d) => d.followUp || d.weekendNote)) {
    const facts = await refreshFollowUpFacts(now);
    if (!facts) return { ok: false, error: { kind: "blocked", message: "Couldn't check your sent emails, so the follow-ups and weekend notes weren't queued. Try again." } };
    const dropped = new Map<string, string>();
    const days = await loadFollowUpDays();
    for (const d of sending) {
      if (!d.followUp && !d.weekendNote) continue;
      const v = d.weekendNote ? weekendNoteVerdict(facts, d.email, now) : followUpVerdict(facts, d.email, now, days);
      if (!v.ok) dropped.set(d.id, `${d.weekendNote ? "Weekend note" : "Follow-up"} left out: ${leftOutLabel({ kind: "left_out", reason: v.reason, ...(v.from ? { from: v.from } : {}), ...(d.weekendNote ? { weekend: true as const } : {}) }, now)}`);
    }
    if (dropped.size) {
      toQueue = sending.filter((d) => !dropped.has(d.id));
      await saveBatch({ ...batch, drafts: batch.drafts.map((d) => (dropped.has(d.id) ? { ...d, state: "skipped" as const, note: dropped.get(d.id)! } : d)) }, now);
      for (const d of sending) if (dropped.has(d.id)) rejected.push({ email: d.email, message: dropped.get(d.id)! });
    }
  }

  const approvedAt = batch.approvedAt ?? now.toISOString();
  let current: DraftBatch = await saveBatch({ ...((await loadBatch(batchId)) ?? batch), approvedAt }, now);

  const zones = new Map<string, string | undefined>();
  for (const listId of new Set(toQueue.map((d) => d.listId))) for (const c of await loadContacts(listId)) zones.set(c.id, recipientTimeZone(c));

  // Sender 1.5.0: the From name is the signature's first line, so name and signature match.
  const fromName = fromNameOfSignature(fixAllCaps(signature));
  const items: QueueItemInput[] = toQueue.map((d) => {
    const zone = zones.get(d.contactId);
    return {
      id: d.id,
      campaignId: batch.campaignId,
      to: d.email,
      subject: d.subject,
      body: finalBody(d.text, signatureFor(d, signature), optOutLine),
      optOutLine,
      ...(zone ? { recipientTimeZone: zone } : {}),
      ...(fromName ? { fromName } : {}),
      ...(d.weekendNote ? { window: WEEKEND_NOTE } : {}),
    };
  });

  let added = 0;
  let duplicates = 0;
  for (let i = 0; i < items.length; i += QUEUE_CHUNK) {
    const chunk = items.slice(i, i + QUEUE_CHUNK);
    const r = await callSender(sender, "addToQueue", { batchId: batch.id, approvedAt, items: chunk });
    if (!r.ok) return { ok: false, error: r.error };
    added += r.data.added;
    duplicates += r.data.duplicates.length;
    const refused = new Map(r.data.rejected.map((x) => [x.id, x.message ?? x.reason]));
    const accepted = new Set([...chunk.map((c) => c.id).filter((id) => !refused.has(id))]);
    current = await saveBatch(
      {
        ...current,
        drafts: current.drafts.map((d) => {
          if (accepted.has(d.id)) return { ...d, state: "queued" as const };
          if (refused.has(d.id)) return { ...d, note: `Your sender refused this email: ${refused.get(d.id)}` };
          return d;
        }),
      },
      now,
    );
    for (const [id, message] of refused) rejected.push({ email: current.drafts.find((d) => d.id === id)?.email ?? id, message });
  }
  const queue = { added, duplicates: [] as string[], rejected: rejected.map((r) => ({ id: r.email, reason: r.message })) };
  await saveBatch({ ...current, queuedAt: now.toISOString(), queue }, now);
  await setCurrentBatch(null);
  return { ok: true, added, duplicates, rejected };
}
