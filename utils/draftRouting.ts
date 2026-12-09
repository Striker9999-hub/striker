/**
 * Which contacts get a draft, and which kind (M6 design §2; D3, D4).
 *
 * - Ready research (fresh or stale, D3): an AI draft.
 * - Thin, None, Failed research, or no website: the template (FR30),
 *   labelled "Template (research failed/thin)".
 * - Held (identity unresolved): the template too (M5.1 W7). A held
 *   record keeps only the user's own notes, so nothing from the doubtful
 *   site reaches the email (NFR02). Resolving the hold gives AI drafts.
 * - Not researched yet: left out, unless the user chose "Use template" for
 *   that company (D4), or turned on "Always use my template for companies
 *   that aren't researched".
 * - Excluded, already contacted (per the Sheet) or already queued by
 *   Striker: left out. "Not now" (sender 1.7.0) counts as contacted until
 *   its cooldown passes; then the contact may get one new email, if nothing
 *   was queued or sent to them since (utils/notNow.ts).
 */
import { inCampaign, oncePerAddress, type Contact, type ContactList } from "./contacts";
import type { ReadyEmail } from "./contactRules";
import { groupCompanies, type GroupableContact, type ResearchCompany, type WebsiteOverrides } from "./researchDomains";
import { isStale, type CompanyResearch } from "./researchStore";
import type { ContactFields } from "./template";
import { NOT_NOW_DAYS, notNowState } from "./notNow";
import { formatDate } from "./dates";
import { followUpVerdict, weekendNoteVerdict, type FollowUpFacts, type FollowUpReason } from "./followUps";

export type TemplateReason = "thin" | "none" | "failed" | "no_website" | "held" | "not_researched" | "chosen" | "personal" | "ready";
export type LeftOutReason = "not_researched" | "excluded" | "contacted" | "queued" | "not_now" | Exclude<FollowUpReason, "not_now"> | "no_text";

export type Route =
  | { kind: "ai"; staleSince?: string }
  | { kind: "template"; reason: TemplateReason }
  /** `from`: too_soon only, when the follow-up (or weekend note, `weekend`) may go. */
  | { kind: "left_out"; reason: LeftOutReason; from?: string; weekend?: true };

export const TEMPLATE_REASON_LABELS: Record<TemplateReason, string> = {
  thin: "Template (research thin)",
  none: "Template (nothing found in research)",
  failed: "Template (research failed)",
  no_website: "Template (no company website)",
  held: "Template (website not confirmed)",
  not_researched: "Template (not researched)",
  chosen: "Template (your choice)",
  personal: "Your template with a personal line",
  ready: "Your ready-made email",
};

export const LEFT_OUT_LABELS: Record<LeftOutReason, string> = {
  not_researched: "Not researched yet",
  excluded: "On your do-not-contact list",
  contacted: "Already contacted (per your Sheet)",
  queued: "Already queued by Striker",
  not_now: "Not now: waiting for the cooldown",
  not_checked: "Follow-up: couldn't check your sent emails",
  not_emailed: "Follow-up: first email not sent yet",
  too_soon: "Follow-up: too soon after the first email",
  replied: "Replied",
  opted_out: "Opted out",
  bounced: "Bounced",
  followed_up: "Already followed up",
  no_text: "No text for them in the file",
  max_emails: "Already got 3 emails",
  pending: "Another email to them is still waiting",
};

/** The chip text for a left-out contact: "Follow-up from 12 Dec" when it's only too soon. */
export function leftOutLabel(route: Extract<Route, { kind: "left_out" }>, now = new Date()): string {
  return route.reason === "too_soon" && route.from ? `${route.weekend ? "Weekend note" : "Follow-up"} from ${formatDate(route.from, now)}` : LEFT_OUT_LABELS[route.reason];
}

export interface RoutedContact {
  listId: string;
  contactId: string;
  email: string;
  fields: ContactFields;
  company: { key: string; name: string; domain: string | null };
  route: Route;
  /** The subject and body from the imported file: used as written (placeholders still filled). */
  ready?: ReadyEmail;
  /** The file had only a subject or only a body for this row: Striker writes it, and Review says so. */
  readyMissing?: "subject" | "body";
  /** A follow-up (utils/followUps.ts): when the first email went out. */
  followUp?: { firstSentAt: string };
  /** A warm weekend note (sender 1.14.0): when their last email went out. */
  weekendNote?: { lastSentAt: string };
}

export interface RoutedCompany {
  company: ResearchCompany;
  record: CompanyResearch | null;
  contacts: RoutedContact[];
}

/** First name for the greeting: the column, else the first word of a two-word-or-longer full name. */
export function contactFields(c: Pick<Contact, "firstName" | "lastName" | "fullName" | "company" | "title">): ContactFields {
  const full = (c.fullName ?? "").trim().split(/\s+/).filter(Boolean);
  const f: ContactFields = {};
  const first = c.firstName?.trim() || (full.length >= 2 ? full[0] : "");
  const last = c.lastName?.trim() || (full.length >= 2 ? full.at(-1) : "");
  if (first) f.firstName = first;
  if (last) f.lastName = last;
  if (c.company?.trim()) f.company = c.company.trim();
  if (c.title?.trim()) f.title = c.title.trim();
  return f;
}

function toGroupable({ list, contact }: { list: ContactList; contact: Contact }): GroupableContact {
  const g: GroupableContact = { listId: list.id, id: contact.id, email: contact.email };
  for (const k of ["company", "website", "firstName", "lastName", "fullName", "title"] as const) if (contact[k]) g[k] = contact[k];
  return g;
}

/** The route for a company's contacts from its research. */
export function companyRoute(company: ResearchCompany, rec: CompanyResearch | null, useTemplate: ReadonlySet<string>, now: Date, templateUnresearched = false): Route {
  if (!company.domain) return { kind: "template", reason: "no_website" };
  const current = rec && rec.domain === company.domain ? rec : null;
  if (current?.status === "held") return { kind: "template", reason: "held" };
  if (!current || !current.researchedAt) return templateUnresearched || useTemplate.has(company.key) ? { kind: "template", reason: "not_researched" } : { kind: "left_out", reason: "not_researched" };
  switch (current.status) {
    case "ready":
      return isStale(current, now) ? { kind: "ai", staleSince: current.researchedAt } : { kind: "ai" };
    case "thin":
      return { kind: "template", reason: "thin" };
    case "none":
      return { kind: "template", reason: "none" };
    default:
      return { kind: "template", reason: "failed" };
  }
}

/**
 * Routes every contact selected for campaigns. `queued` holds contact ids
 * already in a batch queued by Striker; `useTemplate` the company keys the
 * user sent to the template (D4).
 */
export function routeContacts(input: {
  contacts: readonly { list: ContactList; contact: Contact }[];
  overrides: WebsiteOverrides;
  records: Readonly<Record<string, CompanyResearch | null>>;
  queued: ReadonlySet<string>;
  useTemplate: ReadonlySet<string>;
  now: Date;
  /** Setting: every company that isn't researched gets the template. */
  templateUnresearched?: boolean;
  /** "Not now" cooldown in days (setting, 30–365). */
  notNowDays?: number;
  /** Contact id → this browser's latest queue time (for "Not now"). */
  queuedAt?: ReadonlyMap<string, string>;
  /** The sender's queue facts for follow-up lists (null: not checked). */
  followUps?: FollowUpFacts | null;
  /** Business days to wait after the first email (setting, 2–14). */
  followUpDays?: number;
}): RoutedCompany[] {
  const selected = oncePerAddress(input.contacts.filter(inCampaign));
  const byId = new Map(selected.map((x) => [x.contact.id, x.contact]));
  const followUpLists = new Set(selected.filter((x) => x.list.followUp || x.list.weekendNote).map((x) => x.list.id));
  const weekendLists = new Set(selected.filter((x) => x.list.weekendNote).map((x) => x.list.id));
  // Follow-ups: the file's email as written, only to people whose first email went out at least the set number of business days ago and who haven't answered in any way.
  const followUpRoute = (listId: string, c: Contact, company: ResearchCompany): RoutedContact => {
    const routed: RoutedContact = { listId, contactId: c.id, email: c.email, fields: contactFields(c), company: { key: company.key, name: company.name, domain: company.domain }, route: { kind: "template", reason: "ready" } };
    const weekend = weekendLists.has(listId);
    const verdict = weekend ? weekendNoteVerdict(input.followUps ?? null, c.email, input.now) : followUpVerdict(input.followUps ?? null, c.email, input.now, input.followUpDays);
    if (c.sheet?.excluded) routed.route = { kind: "left_out", reason: "excluded" };
    else if (!verdict.ok) routed.route = { kind: "left_out", reason: verdict.reason, ...(verdict.from ? { from: verdict.from } : {}), ...(weekend ? { weekend: true as const } : {}) };
    else if (input.queued.has(c.id)) routed.route = { kind: "left_out", reason: "queued" };
    else if (!c.ready) routed.route = { kind: "left_out", reason: "no_text" };
    else {
      routed.ready = c.ready;
      if ("lastSentAt" in verdict) routed.weekendNote = { lastSentAt: verdict.lastSentAt };
      else routed.followUp = { firstSentAt: verdict.firstSentAt };
    }
    return routed;
  };
  return groupCompanies(selected.map(toGroupable), input.overrides).map((company) => {
    const record = input.records[company.key] ?? null;
    const base = companyRoute(company, record, input.useTemplate, input.now, input.templateUnresearched);
    const contacts = company.contacts.map((ref): RoutedContact => {
      const c = byId.get(ref.contactId)!;
      if (followUpLists.has(ref.listId)) return followUpRoute(ref.listId, c, company);
      let route = base;
      const queuedAt = input.queuedAt?.get(c.id);
      const notNow = notNowState(c.sheet && { ...c.sheet, ...(queuedAt ? { queuedAt } : {}) }, input.notNowDays ?? NOT_NOW_DAYS.default, input.now);
      if (c.sheet?.excluded) route = { kind: "left_out", reason: "excluded" };
      else if (notNow?.state === "cooling") route = { kind: "left_out", reason: "not_now" };
      else if (notNow?.state === "available") route = base;
      else if (c.sheet?.prior) route = { kind: "left_out", reason: "contacted" };
      else if (input.queued.has(c.id)) route = { kind: "left_out", reason: "queued" };
      // A ready-made email needs no research (left-out reasons still win).
      if (c.ready && (route.kind !== "left_out" || route.reason === "not_researched")) route = { kind: "template", reason: "ready" };
      const routed: RoutedContact = { listId: ref.listId, contactId: ref.contactId, email: c.email, fields: contactFields(c), company: { key: company.key, name: company.name, domain: company.domain }, route };
      if (c.ready) routed.ready = c.ready;
      else if (c.readyMissing) routed.readyMissing = c.readyMissing;
      return routed;
    });
    return { company, record, contacts };
  });
}

/** D14: a batch holds at most three days of the daily cap. */
export const BATCH_DAYS = 3;
export const batchLimit = (dailyCap: number) => Math.max(1, Math.floor(dailyCap)) * BATCH_DAYS;
