/**
 * "Send now" in the extension (sender 1.8.0, FR33): what the confirmation
 * says before the sender is asked. The sender decides for real (cap,
 * minimum gap, every check); these are the same rules, estimated here so
 * the dialog can say how many go, when, and who gets one at an odd hour.
 */
import { MIN_GAP_MINUTES, WEEKEND_NOTE, isValidTimeZone } from "@/shared/limits";
import type { QueueItemView, SenderStatus } from "@/shared/types";
import { isSenderVersionSupported } from "./connection";

export const SEND_NOW_SENDER_VERSION = "1.8.0";
/** Recipients' local hours that count as polite for a Send now email. */
export const POLITE_HOURS = { start: 8, end: 20 } as const;

const MINUTE_MS = 60_000;
const GAP_MS = MIN_GAP_MINUTES * MINUTE_MS;

export function supportsSendNow(status: Pick<SenderStatus, "version"> | null | undefined): boolean {
  return !!status && isSenderVersionSupported(status.version, SEND_NOW_SENDER_VERSION);
}

export const isPendingItem = (i: Pick<QueueItemView, "status">) => i.status === "queued" || i.status === "scheduled";
/** Waiting with Send now (the sender only reports a mark that still applies). */
export const isSendingNow = (i: Pick<QueueItemView, "status" | "sendNowAt">) => isPendingItem(i) && !!i.sendNowAt;

export interface OffHours {
  item: QueueItemView;
  /** When it would go, estimated. */
  at: Date;
  /** "Sat 23:15", the recipient's local time then. */
  local: string;
  timeZone: string;
}

export interface SendNowEstimate {
  /** The emails that go now, in the Sheet's order. */
  send: QueueItemView[];
  /** Selected emails that stay on the normal schedule: today's cap has no room. */
  overCap: number;
  /** Estimated times of the first and the last email. */
  first: Date;
  done: Date;
  /** Recipients for whom it would be outside 08:00–20:00 or a weekend. */
  offHours: OffHours[];
}

function localParts(at: Date, timeZone: string): { day: string; hour: number; text: string } {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { day: get("weekday"), hour: Number(get("hour")) % 24, text: `${get("weekday")} ${get("hour")}:${get("minute")}` };
}

/** True when `at` is outside 08:00–20:00 or on a weekend for someone in `timeZone`. */
export function isOffHours(at: Date, timeZone: string): boolean {
  const { day, hour } = localParts(at, timeZone);
  return day === "Sat" || day === "Sun" || hour < POLITE_HOURS.start || hour >= POLITE_HOURS.end;
}

/** The recipient's zone as the sender resolves it: theirs, else the window's, else the Sheet's. */
export function recipientZone(item: Pick<QueueItemView, "recipientTimeZone">, status: Pick<SenderStatus, "window" | "sheetTimeZone"> | null): string {
  if (isValidTimeZone(item.recipientTimeZone)) return item.recipientTimeZone;
  const fallback = status?.window?.timeZone ?? status?.sheetTimeZone;
  return isValidTimeZone(fallback) ? fallback : Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * Which selected emails go and when. `all` is every email the sender
 * listed (for the last send and the marks already made); the room is
 * today's cap less sends so far less other emails already marked. The
 * first goes on the next run (about a minute), never sooner than 5 minutes
 * after the last send; then one every 5 minutes.
 */
export function estimateSendNow(
  selected: ReadonlySet<string>,
  all: readonly QueueItemView[],
  status: Pick<SenderStatus, "sentToday" | "dailyCap" | "window" | "sheetTimeZone">,
  now: Date,
): SendNowEstimate {
  // Weekend notes (sender 1.14.0) never go by Send now.
  const chosen = all.filter((i) => selected.has(i.id) && isPendingItem(i) && i.window !== WEEKEND_NOTE);
  const markedElsewhere = all.filter((i) => !selected.has(i.id) && isSendingNow(i)).length;
  const room = Math.max(0, status.dailyCap - status.sentToday - markedElsewhere);
  const send = chosen.slice(0, room);
  const lastSent = Math.max(0, ...all.map((i) => Date.parse(i.sentAt)).filter((t) => !Number.isNaN(t)));
  const nextMinute = Math.ceil((now.getTime() + 1) / MINUTE_MS) * MINUTE_MS;
  const firstMs = Math.max(nextMinute, Math.ceil((lastSent + GAP_MS) / MINUTE_MS) * MINUTE_MS);
  const offHours: OffHours[] = [];
  send.forEach((item, k) => {
    const at = new Date(firstMs + k * GAP_MS);
    const timeZone = recipientZone(item, status);
    if (isOffHours(at, timeZone)) offHours.push({ item, at, local: localParts(at, timeZone).text, timeZone });
  });
  return {
    send,
    overCap: chosen.length - send.length,
    first: new Date(firstMs),
    done: new Date(firstMs + Math.max(0, send.length - 1) * GAP_MS),
    offHours,
  };
}

const clock = (d: Date) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);

/** "Send 6 emails now?" */
export function sendNowQuestion(n: number): string {
  return n === 1 ? "Send 1 email now?" : `Send ${n} emails now?`;
}

/** "First one in about a minute, then one every 5 minutes (done around 14:30)." */
export function sendNowTiming(e: Pick<SendNowEstimate, "send" | "first" | "done">, now: Date): string {
  const minutes = Math.max(1, Math.round((e.first.getTime() - now.getTime()) / MINUTE_MS));
  const wait = minutes <= 1 ? "in about a minute" : `in about ${minutes} minutes`;
  if (e.send.length === 1) return `It goes ${wait} (around ${clock(e.first)}).`;
  return `First one ${wait}, then one every ${MIN_GAP_MINUTES} minutes (done around ${clock(e.done)}).`;
}

/** Why some stay scheduled, or null. */
export function overCapText(overCap: number, sending: number): string | null {
  if (overCap <= 0) return null;
  const rest = overCap === 1 ? "1 other email stays" : `${overCap} other emails stay`;
  return sending === 0
    ? `Today's sending limit has no room left: ${overCap === 1 ? "this email stays" : "these emails stay"} on the normal schedule.`
    : `Today's sending limit leaves room for ${sending}: ${rest} on the normal schedule.`;
}

/** What happened, in words. */
export function sentNowMessage(marked: number, overCap: number, notPending: number, weekendOnly = 0): string {
  const parts: string[] = [];
  if (marked) parts.push(marked === 1 ? "1 email goes out now." : `${marked} emails go out now, one every ${MIN_GAP_MINUTES} minutes.`);
  else parts.push("No email was moved to Send now.");
  if (overCap) parts.push(`${overCap} stay${overCap === 1 ? "s" : ""} on the normal schedule (today's sending limit).`);
  if (notPending) parts.push(`${notPending} ${notPending === 1 ? "wasn't" : "weren't"} waiting any more.`);
  if (weekendOnly) parts.push(`${weekendOnly} ${weekendOnly === 1 ? "is a weekend note: it goes" : "are weekend notes: they go"} only Saturday or Sunday, 10:00–16:00 their time.`);
  return parts.join(" ");
}

// ---------------------------------------------------------------------------
// Progress while a Send now run goes out (9 Dec 2026).

/** The emails of the latest Send now, kept so "#3 of 9" still counts the ones already sent. */
export interface SendNowRun {
  ids: string[];
  at: string;
}

const runItem = storage.defineItem<SendNowRun | null>("local:sendNowRun", { fallback: null });

export async function loadSendNowRun(): Promise<SendNowRun | null> {
  const r = await runItem.getValue();
  return r && Array.isArray(r.ids) && typeof r.at === "string" ? r : null;
}

/**
 * Remembers a Send now: the ids just marked, plus the ones of the run still
 * going (a second Send now during a run extends it). A finished run starts over.
 */
export async function rememberSendNow(marked: readonly string[], items: readonly QueueItemView[], now = new Date()): Promise<SendNowRun | null> {
  if (marked.length === 0) return loadSendNowRun();
  const old = await loadSendNowRun();
  const live = old && sendNowProgress(items, old, now).size > 0 ? old.ids : [];
  const run = { ids: [...new Set([...live, ...marked])], at: now.toISOString() };
  await runItem.setValue(run);
  return run;
}

export interface SendNowPosition {
  /** This email's place in the run, counting the ones already sent. */
  position: number;
  total: number;
  /** About how many minutes until it goes (at least 1). */
  minutes: number;
}

/**
 * Where each Send now email stands: the one going or scheduled first, then
 * the others in the Sheet's order, one every 5 minutes. Emails of the run
 * already sent count towards the place; failed or removed ones don't.
 */
export function sendNowProgress(items: readonly QueueItemView[], run: SendNowRun | null, now: Date): Map<string, SendNowPosition> {
  const inRun = new Set(run?.ids ?? []);
  const going = items.filter((i) => isSendingNow(i) || (i.status === "sending" && inRun.has(i.id)));
  const rank = (i: QueueItemView) => (i.status === "sending" ? 0 : i.status === "scheduled" ? 1 : 2);
  const order = going.map((item, n) => ({ item, n })).sort((a, b) => rank(a.item) - rank(b.item) || a.n - b.n).map((x) => x.item);
  const sent = items.filter((i) => inRun.has(i.id) && i.status === "sent").length;
  const total = sent + order.length;
  const out = new Map<string, SendNowPosition>();
  const first = order[0];
  let ms = !first ? 0 : first.status === "sending" ? 0 : first.status === "scheduled" && first.scheduledAt ? Math.max(0, Date.parse(first.scheduledAt) - now.getTime()) : MINUTE_MS;
  order.forEach((item, i) => {
    if (i > 0) ms += GAP_MS;
    out.set(item.id, { position: sent + i + 1, total, minutes: Math.max(1, Math.ceil(ms / MINUTE_MS)) });
  });
  return out;
}

/** "Sending now · #3 of 9, about 15 min left". */
export function sendNowLabel(p: SendNowPosition): string {
  return `Sending now · #${p.position} of ${p.total}, about ${p.minutes} min left`;
}
