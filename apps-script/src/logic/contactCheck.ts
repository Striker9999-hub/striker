import { type CheckContactsResult, CHECK_CONTACTS_MAX, type ContactMatch, type ContactOutcomes, type PriorContact } from "../../../shared/types";
import { isValidEmail, normalizeEmail } from "../../../shared/email";
import { isExcluded } from "./exclusions";
import { foldContacted } from "./deleteCampaign";
import type { ContactedEntry, QueueRow } from "./rows";

/** Higher wins: a confirmed send outranks a possible one, which outranks a pending one. */
const RANK: Record<PriorContact, number> = { queued: 1, uncertain: 2, sent: 3 };

function priorOf(status: string): PriorContact | null {
  if (status === "sent") return "sent";
  if (status === "uncertain") return "uncertain";
  if (status === "queued" || status === "scheduled" || status === "sending") return "queued";
  return null; // failed, skipped: nothing went out
}

/**
 * M4 design §5.4 (sender 1.3.0): which of the given addresses are excluded or
 * already in the Queue. Returns only addresses with something to report and
 * never the Exclusions or Queue lists themselves. Every Queue row for an
 * address counts, so an old send isn't hidden by a later cancelled row.
 * 1.6.0: addresses kept from deleted campaigns (the Contacted tab) count as
 * sent or uncertain too.
 */
export function checkContacts(
  payload: unknown,
  rows: readonly QueueRow[],
  exclusions: readonly string[],
  contacted: readonly ContactedEntry[] = [],
  outcomes: ReadonlyMap<string, ContactOutcomes> = new Map(),
): { error: string } | { result: CheckContactsResult } {
  const emails = typeof payload === "object" && payload !== null ? (payload as { emails?: unknown }).emails : undefined;
  if (!Array.isArray(emails) || emails.length > CHECK_CONTACTS_MAX || !emails.every((e) => typeof e === "string")) {
    return { error: "invalid_emails" };
  }
  return { result: { matches: contactMatches(emails as string[], rows, exclusions, contacted, outcomes) } };
}

/** The matches for these addresses (any number; invalid ones are ignored). */
export function contactMatches(
  emails: readonly string[],
  rows: readonly QueueRow[],
  exclusions: readonly string[],
  contacted: readonly ContactedEntry[] = [],
  outcomes: ReadonlyMap<string, ContactOutcomes> = new Map(),
): ContactMatch[] {
  const wanted = new Set<string>();
  for (const e of emails) if (isValidEmail(e)) wanted.add(normalizeEmail(e));

  const prior = new Map<string, { prior: PriorContact; at: string }>();
  const latest = new Map<string, string>();
  const consider = (to: string, p: PriorContact, at: string) => {
    if (at > (latest.get(to) ?? "")) latest.set(to, at);
    const best = prior.get(to);
    if (!best || RANK[p] > RANK[best.prior] || (RANK[p] === RANK[best.prior] && at > best.at)) prior.set(to, { prior: p, at });
  };
  for (const row of rows) {
    const to = normalizeEmail(row.to);
    if (!wanted.has(to)) continue;
    const p = priorOf(row.status);
    if (p === null) continue;
    consider(to, p, p === "sent" && row.sentAt ? row.sentAt : row.updatedAt);
  }
  for (const e of foldContacted(contacted).values()) {
    if (wanted.has(e.to)) consider(e.to, e.status as PriorContact, e.at);
  }

  const matches: ContactMatch[] = [];
  for (const email of wanted) {
    const m: ContactMatch = { email };
    if (isExcluded(email, exclusions)) m.excluded = true;
    const p = prior.get(email);
    if (p) {
      m.prior = p.prior;
      if (p.at) m.at = p.at;
    }
    // 1.7.0: "Not now" and the latest contact let the extension apply its cooldown.
    const notNowAt = outcomes.get(email)?.notNowAt;
    if (notNowAt) m.notNowAt = notNowAt;
    const last = latest.get(email);
    if (notNowAt && last) m.latestAt = last;
    if (m.excluded || m.prior || m.notNowAt) matches.push(m);
  }
  return matches;
}
