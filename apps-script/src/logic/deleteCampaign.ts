import { normalizeEmail } from "../../../shared/email";
import type { Outcome } from "../../../shared/types";
import type { OutcomeEntry } from "./outcomes";
import type { ContactedEntry, LogEntry, QueueRow } from "./rows";

/**
 * Sender 1.6.0: deleting a campaign (pure parts). The caller holds the
 * script lock, so the tick can't send one of these rows meanwhile.
 *
 * - Rows still queued or scheduled are cancelled first, then every row of
 *   the campaign is removed from the Queue.
 * - Addresses that were emailed (sent, or uncertain: may have gone out) are
 *   kept in the Contacted tab, without content, unless the user asks to
 *   forget them. Opt-outs and bounces live in Exclusions and are never
 *   touched.
 * - SendLog lines of the campaign are removed, except send lines of the
 *   last 7 days: the daily cap and the bounce pause count them (Gmail
 *   bounces are searched 7 days back). They hold no content.
 * - Outcomes lines for replies, positive answers and interviews are removed
 *   for addresses with no Queue row left. Opt-out, bounce and (1.7.0)
 *   "not now" lines stay: "not now" carries its cooldown.
 */

/** Send lines younger than this stay in SendLog (cap and bounce checks). */
export const KEEP_SEND_LINES_MS = 7 * 24 * 60 * 60 * 1000;

const SEND_STATUSES: readonly string[] = ["sending", "sent", "uncertain"];
const CONTENT_OUTCOMES: readonly string[] = ["replied", "positive", "interview"] satisfies Outcome[];

export interface DeleteRequest {
  campaignId: string;
  forget: boolean;
}

export function parseDeleteRequest(payload: unknown): DeleteRequest | { error: string } {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return { error: "invalid_campaign_id" };
  const p = payload as Record<string, unknown>;
  // Required and non-empty, so a malformed request can never match every campaign.
  if (typeof p.campaignId !== "string" || p.campaignId.trim() === "" || p.campaignId.length > 100) return { error: "invalid_campaign_id" };
  return { campaignId: p.campaignId, forget: p.forgetContacts === true };
}

export interface DeletePlan {
  /** Queue ids of the campaign. */
  ids: Set<string>;
  /** Every address of the campaign (normalised). */
  addresses: string[];
  /** Emailed addresses, one entry each (the strongest status, the latest time). */
  emailed: ContactedEntry[];
  /** Addresses without any Queue row once the campaign is gone. */
  orphans: Set<string>;
}

const RANK: Record<string, number> = { uncertain: 1, sent: 2 };
const rank = (status: string): number => RANK[status] ?? 0;
/** True when (status, at) beats the entry kept so far: a stronger status, else a later time. */
const beats = (status: string, at: string, cur: ContactedEntry | undefined) =>
  !cur || rank(status) > rank(cur.status) || (rank(status) === rank(cur.status) && at > cur.at);

export function planDelete(rows: readonly QueueRow[], campaignId: string): DeletePlan | { error: string } {
  const mine = rows.filter((r) => r.campaignId === campaignId);
  if (mine.length === 0) return { error: "not_found" };
  // A row interrupted mid-send is settled by the tick (found in Sent, or uncertain) first.
  if (mine.some((r) => r.status === "sending")) return { error: "sending_now" };
  const addresses = [...new Set(mine.map((r) => normalizeEmail(r.to)))];
  const best = new Map<string, ContactedEntry>();
  for (const r of mine) {
    if (!(r.status in RANK)) continue;
    const to = normalizeEmail(r.to);
    const at = r.status === "sent" && r.sentAt ? r.sentAt : r.updatedAt;
    if (beats(r.status, at, best.get(to))) best.set(to, { to, status: r.status, at });
  }
  const others = new Set(rows.filter((r) => r.campaignId !== campaignId).map((r) => normalizeEmail(r.to)));
  return {
    ids: new Set(mine.map((r) => r.id)),
    addresses,
    emailed: [...best.values()],
    orphans: new Set(addresses.filter((a) => !others.has(a))),
  };
}

/** True when this SendLog line goes: the campaign's, unless a recent send line. */
export function logLineGoes(entry: LogEntry, ids: ReadonlySet<string>, now: Date): boolean {
  if (!ids.has(entry.queueId)) return false;
  if (!SEND_STATUSES.includes(entry.status)) return true;
  const at = Date.parse(entry.timestamp);
  // A line with an unreadable time stays: it may be today's.
  return !Number.isNaN(at) && now.getTime() - at >= KEEP_SEND_LINES_MS;
}

/** True when this Outcomes line goes: a reply-type outcome of an address with no row left. */
export function outcomeLineGoes(entry: OutcomeEntry, orphans: ReadonlySet<string>): boolean {
  return CONTENT_OUTCOMES.includes(entry.outcome) && orphans.has(normalizeEmail(entry.to));
}

/** Contacted lines folded per address: the strongest status, the latest time. */
export function foldContacted(entries: readonly ContactedEntry[]): Map<string, ContactedEntry> {
  const out = new Map<string, ContactedEntry>();
  for (const e of entries) {
    if (!(e.status in RANK)) continue;
    const to = normalizeEmail(e.to);
    if (!to) continue;
    if (beats(e.status, e.at, out.get(to))) out.set(to, { to, status: e.status, at: e.at });
  }
  return out;
}
