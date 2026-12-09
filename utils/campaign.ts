/**
 * Campaign controls and outcomes in the extension (M7 design). Shared by
 * the side panel and the Campaign page: status words, grouping by campaign,
 * stats and what to do after a pause. Talks to the sender only through
 * utils/sender.ts.
 */
import type { ContactOutcomes, DeleteCampaignResult, Outcome, PauseReason, QueueItemView, SenderStatus } from "@/shared/types";
import { STATUS_REASONS } from "@/shared/types";
import { openApp, ROUTES } from "./appNav";
import { isSenderVersionSupported, loadSender } from "./connection";
import { applySheetResults } from "./contacts";
import { deleteCampaignBatches, loadBatch, saveBatch } from "./draftStore";
import { cleanText, finalBody } from "./emailAssembly";
import { type ActionData, type SenderAction, type SenderResult, callSender } from "./sender";

/** The Campaign page's actions need this sender; Pause/Resume work with any. */
export const CAMPAIGN_SENDER_VERSION = "1.4.0";
/** Deleting a campaign needs this sender. */
export const DELETE_SENDER_VERSION = "1.6.0";
/** C13: status refresh while a Striker page is visible. */
export const REFRESH_MS = 60_000;
/** While a Send now run or a send is under way (9 Dec 2026). */
export const LIVE_REFRESH_MS = 15_000;

/** Opens Campaigns in the Striker app (M9). */
export async function openCampaignPage(): Promise<void> {
  await openApp(ROUTES.campaigns);
}

export function supportsCampaigns(status: Pick<SenderStatus, "version"> | null | undefined): boolean {
  return !!status && isSenderVersionSupported(status.version, CAMPAIGN_SENDER_VERSION);
}

export function supportsDelete(status: Pick<SenderStatus, "version"> | null | undefined): boolean {
  return !!status && isSenderVersionSupported(status.version, DELETE_SENDER_VERSION);
}

/** Calls the connected sender; a clear error when this browser isn't connected. */
export async function senderCall<A extends SenderAction>(action: A, payload?: unknown): Promise<SenderResult<ActionData[A]>> {
  const s = await loadSender();
  if (!s) return { ok: false, error: { kind: "invalid_connection", message: "Not connected to your sender. Paste your connection code in the settings." } };
  return callSender(s, action, payload);
}

// ---------------------------------------------------------------------------
// Pause, resume and alerts (M7 §9, C12).

/** What to do, per pause reason (the status line already says why). */
export const PAUSE_GUIDANCE: Record<PauseReason, string> = {
  user: "Resume when you're ready; the gap between emails starts again.",
  quota: "Gmail stopped accepting emails for today. Resume tomorrow, or after checking Gmail's Sent folder.",
  auth: "Open the Sheet → Striker → Set up / repair and allow access, then resume.",
  bounces: "Check the bounced addresses on the Campaign page (they're marked Bounced and blocked) before resuming.",
};

/** A confirmation before resuming after an automatic pause; null when none is needed. */
export function resumeConfirmation(reason: PauseReason | null): string | null {
  if (reason === "quota") return "Gmail reported its sending limit. If it's still reached, sending pauses again.";
  if (reason === "bounces") return "Only resume after checking the bounced addresses. Bounces seen so far won't count again.";
  if (reason === "auth") return "Only resume after allowing access again in the Sheet.";
  return null;
}

/** Resume is disabled while the sender still lacks a permission (auth pause). */
export function canResume(status: Pick<SenderStatus, "paused" | "pauseReason" | "needsAuthorization">): boolean {
  return status.paused && !(status.pauseReason === "auth" && status.needsAuthorization);
}

/** C12: "!" on the toolbar icon while the sender has paused itself. No permission needed. */
export async function updateBadge(status: Pick<SenderStatus, "paused" | "pauseReason"> | null): Promise<void> {
  const alert = !!status && status.paused && status.pauseReason !== null && status.pauseReason !== "user";
  try {
    await browser.action?.setBadgeText?.({ text: alert ? "!" : "" });
    if (alert) await browser.action?.setBadgeBackgroundColor?.({ color: "#b3261e" });
  } catch {
    // The badge is a hint only.
  }
}

// ---------------------------------------------------------------------------
// Per-email status (M7 §4).

export const QUEUE_STATUS_LABELS: Record<string, string> = {
  queued: "Queued",
  scheduled: "Next",
  sending: "Sending…",
  sent: "Sent",
  failed: "Failed",
  skipped: "Skipped",
  uncertain: "Check needed",
};

const REASON_TEXT: Record<string, string> = {
  [STATUS_REASONS.notInDevAllowlist]: "Not one of your test addresses (test mode is on)",
  [STATUS_REASONS.excluded]: "On your do-not-contact list",
  [STATUS_REASONS.missingOptOut]: "The opt-out line was missing",
  [STATUS_REASONS.cancelled]: "Campaign cancelled",
  [STATUS_REASONS.invalidRecipient]: "Gmail said the address is invalid",
  [STATUS_REASONS.retriesExhausted]: "Gmail had temporary errors 3 times",
  [STATUS_REASONS.unknownError]: "Gmail reported an unknown error; it may have gone out",
  [STATUS_REASONS.stuckSending]: "Interrupted while sending and not found in Sent",
  [STATUS_REASONS.contentChanged]: "Edited in the Sheet after approval",
  [STATUS_REASONS.sheetsError]: "The Sheet shows an error value instead of the text",
  [STATUS_REASONS.removedByUser]: "Removed by you",
  [STATUS_REASONS.resolvedNotSent]: "You marked it not sent",
  [STATUS_REASONS.retryRequested]: "Retry: Gmail Sent is checked first",
};

/** The status in words; "Sending now" for an email the user chose Send now for (1.8.0). */
export function statusLabel(item: Pick<QueueItemView, "status" | "sendNowAt">): string {
  if ((item.status === "queued" || item.status === "scheduled") && item.sendNowAt) return "Sending now";
  return QUEUE_STATUS_LABELS[item.status] ?? item.status;
}

/** The status chip's colour: green sent, cyan going out now, amber needs you, red failed, grey waiting or skipped. */
export function statusTone(item: Pick<QueueItemView, "status" | "sendNowAt">): "green" | "blue" | "yellow" | "red" | "gray" {
  if (item.status === "sent") return "green";
  if (item.status === "sending" || ((item.status === "queued" || item.status === "scheduled") && item.sendNowAt)) return "blue";
  if (item.status === "uncertain") return "yellow";
  if (item.status === "failed") return "red";
  return "gray";
}

export function reasonText(item: Pick<QueueItemView, "statusReason">): string {
  return item.statusReason ? (REASON_TEXT[item.statusReason] ?? item.statusReason) : "";
}

export type ItemAction = "undoSendNow" | "edit" | "remove" | "restore" | "retry" | "resolve" | "outcomes";

/** The safe next steps for one email (C4–C7). */
export function itemActions(item: Pick<QueueItemView, "status" | "statusReason" | "sendNowAt">): ItemAction[] {
  switch (item.status) {
    case "queued":
    case "scheduled":
      return item.sendNowAt ? ["undoSendNow", "edit", "remove"] : ["edit", "remove"];
    case "sent":
      return ["outcomes"];
    case "failed":
      return item.statusReason === STATUS_REASONS.retriesExhausted ? ["retry"] : [];
    case "skipped":
      return item.statusReason === STATUS_REASONS.cancelled || item.statusReason === STATUS_REASONS.removedByUser ? ["restore"] : [];
    case "uncertain":
      return ["resolve"];
    default:
      return [];
  }
}

/** The time worth showing for an email, with what it means. */
export function itemTime(item: Pick<QueueItemView, "status" | "scheduledAt" | "sentAt" | "updatedAt">): { label: string; at: string } | null {
  if (item.status === "sent" && item.sentAt) return { label: "sent", at: item.sentAt };
  if (item.status === "scheduled" && item.scheduledAt) return { label: "at", at: item.scheduledAt };
  if (item.updatedAt && item.status !== "queued") return { label: "updated", at: item.updatedAt };
  return null;
}

// ---------------------------------------------------------------------------
// Campaigns (M7 §3).

export interface Campaign {
  id: string;
  /** Earliest approval among its emails (an edit re-approves one email later). */
  approvedAt: string;
  items: QueueItemView[];
  counts: Record<string, number>;
  /** The scheduled send time, when one of its emails goes next. */
  next: string | null;
}

const PENDING = new Set(["queued", "scheduled", "sending"]);

/** Queue rows grouped by campaign, newest campaign first; rows keep Sheet order. */
export function groupCampaigns(items: readonly QueueItemView[]): Campaign[] {
  const map = new Map<string, Campaign>();
  for (const item of items) {
    const c = map.get(item.campaignId) ?? { id: item.campaignId, approvedAt: item.approvedAt, items: [], counts: {}, next: null };
    c.items.push(item);
    c.counts[item.status] = (c.counts[item.status] ?? 0) + 1;
    if (item.approvedAt && (!c.approvedAt || item.approvedAt < c.approvedAt)) c.approvedAt = item.approvedAt;
    if (item.status === "scheduled" && item.scheduledAt) c.next = item.scheduledAt;
    map.set(item.campaignId, c);
  }
  return [...map.values()].sort((a, b) => (a.approvedAt < b.approvedAt ? 1 : a.approvedAt > b.approvedAt ? -1 : 0));
}

export function pendingCount(c: Campaign): number {
  return c.items.filter((i) => PENDING.has(i.status) && i.status !== "sending").length;
}

/** "12 of 30 sent · 1 failed · 2 skipped · 3 to check". */
export function progressText(c: Campaign): string {
  const n = (s: string) => c.counts[s] ?? 0;
  const parts = [`${n("sent")} of ${c.items.length} sent`];
  if (n("failed")) parts.push(`${n("failed")} failed`);
  if (n("skipped")) parts.push(`${n("skipped")} skipped`);
  if (n("uncertain")) parts.push(`${n("uncertain")} to check`);
  const waiting = n("queued") + n("scheduled") + n("sending");
  if (waiting) parts.push(`${waiting} waiting`);
  return parts.join(" · ");
}

// ---------------------------------------------------------------------------
// Outcomes and stats (M7 §7–§8).

export const OUTCOME_LABELS: Record<Outcome, string> = {
  replied: "Replied",
  positive: "Positive",
  interview: "Interview",
  not_now: "Not now",
  opted_out: "Opted out",
  bounced: "Bounced",
};

export function outcomeMap(list: readonly ContactOutcomes[]): Map<string, Set<Outcome>> {
  return new Map(list.map((o) => [o.to.trim().toLowerCase(), new Set(o.outcomes)]));
}

/** Address → when "Not now" was marked (sender 1.7.0). */
export function notNowDates(list: readonly ContactOutcomes[]): Map<string, string> {
  return new Map(list.filter((o) => o.notNowAt).map((o) => [o.to.trim().toLowerCase(), o.notNowAt!]));
}

export interface Stats {
  sent: number;
  replied: number;
  positive: number;
  interview: number;
  not_now: number;
  opted_out: number;
  bounced: number;
}

/**
 * Per contact that was sent an email (in `items`): each outcome counts once.
 * Replies are what the user marked (reply detection is FR28, deferred).
 */
export function stats(items: readonly QueueItemView[], outcomes: Map<string, Set<Outcome>>): Stats {
  const sentTo = new Set(items.filter((i) => i.status === "sent").map((i) => i.to.trim().toLowerCase()));
  const s: Stats = { sent: sentTo.size, replied: 0, positive: 0, interview: 0, not_now: 0, opted_out: 0, bounced: 0 };
  for (const to of sentTo) for (const o of outcomes.get(to) ?? []) s[o]++;
  return s;
}

/** "25%" of `of`; "–" when nothing was sent. */
export function percent(n: number, of: number): string {
  return of > 0 ? `${Math.round((n / of) * 100)}%` : "–";
}

// ---------------------------------------------------------------------------
// Editing a queued email (M7 §5).

/**
 * The draft text (greeting to closing) inside a queued body: the body
 * without the signature and opt-out line that finalBody added, when they
 * are still there as added. Null when the user changed them, so the local
 * copy keeps its old text rather than a guess.
 */
export function draftTextOf(body: string, signature: string, optOutLine?: string): string | null {
  const clean = cleanText(body);
  const tail = cleanText(finalBody("x", signature, optOutLine)).slice(1);
  if (!clean.endsWith(tail)) return null;
  const text = clean.slice(0, clean.length - tail.length).trim();
  return text || null;
}

/** Keeps this browser's batch copy in step with an edit made from the Campaign page. */
export async function updateLocalDraft(campaignId: string, id: string, subject: string, body: string, signature: string, optOutLine?: string): Promise<void> {
  const batch = await loadBatch(campaignId);
  if (!batch) return;
  const text = draftTextOf(body, signature, optOutLine || undefined);
  const drafts = batch.drafts.map((d) => (d.id === id ? { ...d, subject, ...(text !== null ? { text } : {}), edited: true } : d));
  await saveBatch({ ...batch, drafts });
}

// ---------------------------------------------------------------------------
// Deleting a campaign (sender 1.6.0).

/**
 * Deletes a queued campaign in the Sheet, then here: its batch, and what
 * the Sheet now says about its contacts (emailed addresses stay "already
 * contacted" unless forgotten). A campaign the Sheet no longer has
 * ("not_found", e.g. deleted before a lost reply) is removed here too.
 */
export async function deleteCampaign(campaignId: string, forget: boolean): Promise<SenderResult<DeleteCampaignResult | null>> {
  const r = await senderCall("deleteCampaign", { campaignId, ...(forget ? { forgetContacts: true } : {}) });
  if (!r.ok && r.error.kind !== "not_found") return r;
  await deleteCampaignBatches(campaignId);
  if (!r.ok) return { ok: true, data: null };
  await applySheetResults(r.data.checked, r.data.contacts);
  return r;
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What happened, in words. `null`: the Sheet had already lost it. */
export function deletedMessage(d: DeleteCampaignResult | null): string {
  if (!d) return "Campaign deleted. Your Sheet no longer had it.";
  const parts = ["Campaign deleted."];
  if (d.cancelled) parts.push(`${count(d.cancelled, "email")} not sent yet ${d.cancelled === 1 ? "was" : "were"} cancelled.`);
  if (d.suppressed) parts.push(`${count(d.suppressed, "emailed address", "emailed addresses")} ${d.suppressed === 1 ? "is" : "are"} remembered, so Striker won't email ${d.suppressed === 1 ? "it" : "them"} again.`);
  if (d.forgotten) parts.push(`${count(d.forgotten, "emailed address", "emailed addresses")} ${d.forgotten === 1 ? "was" : "were"} forgotten: you can email ${d.forgotten === 1 ? "it" : "them"} again. Opt-outs and bounces stay on your do-not-contact list.`);
  // Each email leaves more than one log line (attempt, result), so no count here: it would overstate the emails.
  if (d.keptLogLines) parts.push("SendLog keeps this campaign's send records from the last 7 days (no content) for the daily limit and the bounce check.");
  return parts.join(" ");
}
