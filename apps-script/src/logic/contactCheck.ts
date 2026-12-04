import { type CheckContactsResult, CHECK_CONTACTS_MAX, type ContactMatch, type PriorContact } from "../../../shared/types";
import { isValidEmail, normalizeEmail } from "../../../shared/email";
import { isExcluded } from "./exclusions";
import type { QueueRow } from "./rows";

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
 */
export function checkContacts(
  payload: unknown,
  rows: readonly QueueRow[],
  exclusions: readonly string[],
): { error: string } | { result: CheckContactsResult } {
  const emails = typeof payload === "object" && payload !== null ? (payload as { emails?: unknown }).emails : undefined;
  if (!Array.isArray(emails) || emails.length > CHECK_CONTACTS_MAX || !emails.every((e) => typeof e === "string")) {
    return { error: "invalid_emails" };
  }
  const wanted = new Set<string>();
  for (const e of emails as string[]) if (isValidEmail(e)) wanted.add(normalizeEmail(e));

  const prior = new Map<string, { prior: PriorContact; at: string }>();
  for (const row of rows) {
    const to = normalizeEmail(row.to);
    if (!wanted.has(to)) continue;
    const p = priorOf(row.status);
    if (p === null) continue;
    const at = p === "sent" && row.sentAt ? row.sentAt : row.updatedAt;
    const best = prior.get(to);
    if (!best || RANK[p] > RANK[best.prior] || (RANK[p] === RANK[best.prior] && at > best.at)) prior.set(to, { prior: p, at });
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
    if (m.excluded || m.prior) matches.push(m);
  }
  return { result: { matches } };
}
