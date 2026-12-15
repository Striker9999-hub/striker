/**
 * Contact validation for the CSV import (M4 design §4, §5.3). Pure functions.
 *
 * Email addresses are kept exactly as written, only trimmed. Comparisons
 * (duplicates, the Sheet check) ignore case. "Name <addr>" and "mailto:addr"
 * cells give their exact address, with a note showing the original text.
 * Striker never guesses, completes, splits or repairs an address (FR04). A
 * valid format is not proof the mailbox exists.
 */
import { formatBody, normalizeBody } from "./bodyFormat";
export { normalizeBody };
import { isValidEmail, normalizeEmail } from "@/shared/email";
import { type ZoneResult, looksLikePlace, resolveTimeZone, zoneProblemMessage } from "./timeZones";

export const CONTACT_FIELDS = [
  "email", "firstName", "lastName", "fullName", "company", "title", "website", "profileUrl",
  "location", "city", "region", "country", "timeZone", "subject", "body",
] as const;
export type ContactField = (typeof CONTACT_FIELDS)[number];

/** Raw cell values for one CSV row, by mapped field. */
export type ContactInput = Partial<Record<ContactField, string>> & {
  /** Columns kept as contact info: [header, value]. */
  extra?: [string, string][];
};

/** Kept columns per contact, and their sizes. */
export const EXTRA_LIMITS = { columns: 10, labelChars: 60, valueChars: 300 } as const;

export type RejectCode = "no_email" | "multiple_emails" | "invalid_format" | "noreply" | "duplicate_in_file";

export type WarningCode =
  | "no_name"
  | "no_company"
  | "bad_website"
  | "bad_profile_url"
  | "shared_mailbox"
  | "domain_mismatch"
  | "formula_start"
  | "location_unclear"
  | "company_place";

/** Neutral labels: shown, but not warnings (the row counts as ready). */
export type InfoCode = "personal_address" | "address_extracted";

export interface Reject {
  code: RejectCode;
  /** For duplicate_in_file: the row the address first appeared on. */
  firstRow?: number;
}

/** A contact that passed validation; optional fields are absent when blank. */
export interface ValidContact {
  /** Lower-cased; used only for comparisons (duplicates, Sheet check). */
  email: string;
  /** The address exactly as written, trimmed; what is shown and used. */
  emailRaw: string;
  /** The whole cell, when the address was taken from "Name <addr>" or "mailto:addr". */
  emailCell?: string;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  company?: string;
  title?: string;
  /** https://host/path form; absent when the cell wasn't a web address. */
  website?: string;
  profileUrl?: string;
  /** The location as written (Location, or City, State, Country joined). */
  location?: string;
  /** A ready-made email from the file's Subject and Body columns (10 Dec 2026): used as written, placeholders filled. */
  ready?: ReadyEmail;
  /** The file had a Subject or a Body for this row, but not both: Striker writes this email. */
  readyMissing?: "subject" | "body";
  /** Columns kept as contact info (flexible files): [header, value], never put in an email. */
  extra?: [string, string][];
  /** IANA zone from the contact's own columns (§3.1); else the list default applies. */
  timeZone?: string;
  timeZoneSource?: TimeZoneSource;
  /** Why the location gave no zone (with location_unclear). */
  timeZoneIssue?: Extract<ZoneResult, { ok: false }>;
  warnings: WarningCode[];
  info: InfoCode[];
}

/** Where a contact's time zone came from (§3.3). The Sheet fallback is the absence of a zone. */
/** country_main: the location named only a multi-zone country; its main zone is used (FR03). */
/** chosen (1.18.0): picked by the user in Recipients. */
export type TimeZoneSource = "time_zone" | "location" | "country_main" | "list_default" | "chosen";

export type RowVerdict = { ok: true; contact: ValidContact } | { ok: false; reject: Reject };

/** D3: shared mailboxes are flagged, not rejected. */
const SHARED_MAILBOXES = new Set([
  "info", "contact", "contacts", "hello", "hi", "jobs", "job", "careers", "career", "hr", "recruiting",
  "recruitment", "talent", "sales", "support", "help", "admin", "office", "team", "enquiries", "inquiries",
  "mail", "general", "marketing",
]);

/** D3: nobody reads these, so they're rejected. */
const NOREPLY = new Set(["noreply", "no-reply", "no_reply", "donotreply", "do-not-reply", "do_not_reply"]);

/** Free personal mail providers (not a company domain). */
export const PERSONAL_DOMAINS: ReadonlySet<string> = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "hotmail.co.uk", "live.com", "live.co.uk", "msn.com",
  "yahoo.com", "yahoo.co.uk", "ymail.com", "icloud.com", "me.com", "mac.com", "aol.com", "proton.me",
  "protonmail.com", "pm.me", "gmx.com", "gmx.de", "gmx.net", "web.de", "mail.com", "yandex.com", "yandex.ru",
  "zoho.com", "qq.com", "163.com", "126.com", "fastmail.com", "hey.com", "tutanota.com",
]);

const FORMULA_START = /^[=+\-@]/;

/** Trims spaces, including invisible ones copying can add at either end. */
export function trimCell(value: string | undefined): string {
  return (value ?? "").replace(/^[\s\u200B-\u200D\u2060\uFEFF]+|[\s\u200B-\u200D\u2060\uFEFF]+$/g, "");
}

function clean(value: string | undefined): string | undefined {
  const v = trimCell(value);
  return v ? v : undefined;
}

function localPart(email: string): string {
  // "info+jobs@x.com" is still the shared "info" mailbox; only for this check.
  return email.slice(0, email.lastIndexOf("@")).split("+")[0]!;
}

export function emailDomain(email: string): string {
  return email.slice(email.lastIndexOf("@") + 1);
}

export function isPersonalDomain(domain: string): boolean {
  return PERSONAL_DOMAINS.has(domain.toLowerCase());
}

export type EmailCell =
  | { ok: true; address: string; extracted: boolean; displayName?: string }
  | { ok: false; code: RejectCode };

const DISPLAY_FORM = /^(?:"([^"]*)"|([^"<>]*?))\s*<\s*([^<>\s]+)\s*>$/;
const MAILTO = /^mailto:([^?\s]+)(\?.*)?$/i;

/**
 * Reads the email cell. A plain address is kept as written (trimmed);
 * "Name <addr>", "<addr>" and "mailto:addr" give their exact address. Several
 * addresses, invalid formats and no-reply addresses are rejected.
 */
export function readEmailCell(raw: string | undefined): EmailCell {
  const v = trimCell(raw);
  if (v === "") return { ok: false, code: "no_email" };
  if ((v.match(/@/g) ?? []).length > 1) return { ok: false, code: "multiple_emails" };
  let address = v;
  let extracted = false;
  let displayName: string | undefined;
  const display = DISPLAY_FORM.exec(v);
  const mailto = MAILTO.exec(v);
  if (display) {
    address = display[3]!;
    extracted = true;
    const name = trimCell(display[1] ?? display[2]);
    if (name) displayName = name;
  } else if (mailto) {
    address = mailto[1]!;
    extracted = true;
  }
  if (!isValidEmail(address)) return { ok: false, code: "invalid_format" };
  if (NOREPLY.has(localPart(normalizeEmail(address)))) return { ok: false, code: "noreply" };
  return displayName ? { ok: true, address, extracted, displayName } : { ok: true, address, extracted };
}

/** Checks the email cell alone; returns the reject code or null. */
export function emailProblem(raw: string | undefined): RejectCode | null {
  const cell = readEmailCell(raw);
  return cell.ok ? null : cell.code;
}

/**
 * Accepts "acme.com", "www.acme.com/careers" or a full http(s) URL; returns it
 * as a URL string with a scheme, or null when it isn't a web address.
 */
export function normalizeWebAddress(raw: string | undefined): string | null {
  const v = raw?.trim();
  if (!v || /\s/.test(v)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  if (!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(url.hostname)) return null;
  return url.href;
}

/** Host without a leading "www.", or null. */
export function webHost(url: string | undefined): string | null {
  const href = normalizeWebAddress(url);
  return href === null ? null : new URL(href).hostname.replace(/^www\./, "");
}

function sameOrSubdomain(a: string, b: string): boolean {
  return a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
}

export interface ReadyEmail {
  subject: string;
  /** Line endings normalised to \n, trailing spaces and extra blank lines removed; the words as written. */
  body: string;
  /** Import option: the body already ends with your signature, so Striker doesn't add it. */
  ownSignature?: true;
  /** The body as written, when Striker split a one-block body into paragraphs ("Undo formatting"). */
  unformatted?: string;
}

/**
 * Subject and Body cells → the ready-made email, or which half is missing.
 * A body whose first line is "Subject: …" gives the subject (when the
 * Subject cell is blank) and loses that line.
 */
export function readyEmailOf(input: ContactInput): { ready?: ReadyEmail; missing?: "subject" | "body" } {
  let subject = (input.subject ?? "").replace(/\s+/g, " ").trim();
  let body = normalizeBody(input.body ?? "");
  const head = /^subject\s*:[ \t]*(.*)(?:\n|$)/i.exec(body);
  if (head) {
    if (!subject) subject = head[1]!.replace(/\s+/g, " ").trim();
    body = normalizeBody(body.slice(head[0].length));
  }
  const formatted = formatBody(body);
  if (subject && formatted.changed) return { ready: { subject, body: formatted.body, unformatted: body } };
  if (subject && body) return { ready: { subject, body } };
  if (subject) return { missing: "body" };
  if (body) return { missing: "subject" };
  return {};
}

/** Validates one row's values (no duplicate check; see validateRows). */
export function validateContact(input: ContactInput): RowVerdict {
  const cell = readEmailCell(input.email);
  if (!cell.ok) return { ok: false, reject: { code: cell.code } };
  const contact: ValidContact = { email: normalizeEmail(cell.address), emailRaw: cell.address, warnings: [], info: [] };
  const warn = (w: WarningCode) => {
    if (!contact.warnings.includes(w)) contact.warnings.push(w);
  };
  if (cell.extracted) {
    contact.emailCell = trimCell(input.email);
    contact.info.push("address_extracted");
  }
  const email = contact.email;

  for (const f of ["firstName", "lastName", "fullName", "company", "title"] as const) {
    const v = clean(input[f]);
    if (v !== undefined) contact[f] = v;
  }
  // The name in "Name <addr>" fills in only when every name column is empty.
  if (cell.displayName && !contact.firstName && !contact.lastName && !contact.fullName) contact.fullName = cell.displayName;
  const websiteRaw = clean(input.website);
  if (websiteRaw !== undefined) {
    const w = normalizeWebAddress(websiteRaw);
    if (w) contact.website = w;
    else warn("bad_website");
  }
  const profileRaw = clean(input.profileUrl);
  if (profileRaw !== undefined) {
    const p = normalizeWebAddress(profileRaw);
    if (p) contact.profileUrl = p;
    else warn("bad_profile_url");
  }

  if (!contact.firstName && !contact.lastName && !contact.fullName) warn("no_name");
  if (!contact.company && !contact.website) warn("no_company");
  else if (looksLikePlace(contact.company)) warn("company_place");
  if (SHARED_MAILBOXES.has(localPart(email))) warn("shared_mailbox");
  const domain = emailDomain(email);
  if (isPersonalDomain(domain)) contact.info.push("personal_address");
  else {
    const host = webHost(contact.website);
    if (host && !sameOrSubdomain(domain, host)) warn("domain_mismatch");
  }
  const places = [input.location, input.city, input.region, input.country].map(clean).filter((p): p is string => p !== undefined);
  if (places.length) contact.location = places.join(", ");
  const zone = resolveTimeZone({ timeZone: clean(input.timeZone), places });
  if (zone?.ok) {
    contact.timeZone = zone.zone;
    contact.timeZoneSource = zone.via === "time_zone" ? "time_zone" : zone.via === "country_main" ? "country_main" : "location";
  } else if (zone) {
    contact.timeZoneIssue = zone;
    warn("location_unclear");
  }

  const r = readyEmailOf(input);
  if (r.ready) contact.ready = r.ready;
  if (r.missing) contact.readyMissing = r.missing;
  const extra = (input.extra ?? [])
    .map(([k, v]): [string, string] => [k.replace(/\s+/g, " ").trim().slice(0, EXTRA_LIMITS.labelChars), v.replace(/\s+/g, " ").trim().slice(0, EXTRA_LIMITS.valueChars)])
    .filter(([k, v]) => k && v)
    .slice(0, EXTRA_LIMITS.columns);
  if (extra.length) contact.extra = extra;

  const texts = [contact.firstName, contact.lastName, contact.fullName, contact.company, contact.title, contact.location];
  if (texts.some((t) => t !== undefined && FORMULA_START.test(t))) warn("formula_start");
  return { ok: true, contact };
}

/**
 * Validates rows in file order. A repeated address (after normalising) is
 * rejected as a duplicate of the first row that had it; the first is kept.
 */
export function validateRows(rows: readonly { row: number; input: ContactInput }[]): { row: number; verdict: RowVerdict }[] {
  const firstRow = new Map<string, number>();
  return rows.map(({ row, input }) => {
    const verdict = validateContact(input);
    if (!verdict.ok) return { row, verdict };
    const seen = firstRow.get(verdict.contact.email);
    if (seen !== undefined) return { row, verdict: { ok: false, reject: { code: "duplicate_in_file", firstRow: seen } } };
    firstRow.set(verdict.contact.email, row);
    return { row, verdict };
  });
}

/** What the user reads for a rejected row (§4.1). */
export function rejectMessage(reject: Reject, rawEmail = ""): string {
  const shown = trimCell(rawEmail);
  switch (reject.code) {
    case "no_email":
      return "No email address.";
    case "multiple_emails":
      return "More than one address in one cell. Put each contact on its own row.";
    case "invalid_format":
      return `"${shown}" isn't a valid email format.`;
    case "noreply":
      return "A no-reply address: nobody reads it.";
    case "duplicate_in_file":
      return `Duplicate of row ${reject.firstRow}.`;
  }
}

/** What the user reads for a warning (§4.2). */
export function warningMessage(code: WarningCode): string {
  switch (code) {
    case "no_name":
      return "No name: the email can't greet them by name.";
    case "no_company":
      return "No company or website: research will be limited.";
    case "bad_website":
      return "The website isn't a web address, so it was left out.";
    case "bad_profile_url":
      return "The profile link isn't a web address, so it was left out.";
    case "shared_mailbox":
      return "Shared mailbox, not a person.";
    case "domain_mismatch":
      return "The email domain doesn't match the company website.";
    case "formula_start":
      return "A cell starts with = + - or @; it's kept as plain text.";
    case "location_unclear":
      return "The location doesn't settle a time zone, so the list default applies.";
    case "company_place":
      return "The company looks like a city or country. Check that the Company column holds company names.";
  }
}

/** The warning text with the specific reason, when there is one. */
export function locationNote(contact: Pick<ValidContact, "timeZoneIssue">): string {
  return contact.timeZoneIssue ? `${zoneProblemMessage(contact.timeZoneIssue)} The list default applies.` : warningMessage("location_unclear");
}

/** Neutral labels (§4.3). */
export function infoMessage(code: InfoCode, contact: Pick<ValidContact, "emailCell">): string {
  switch (code) {
    case "personal_address":
      return "Personal address.";
    case "address_extracted":
      return `Address taken from "${contact.emailCell ?? ""}".`;
  }
}

const COMPANY_SUFFIXES =
  /\b(inc|incorporated|ltd|limited|llc|llp|plc|gmbh|ag|sa|sas|sarl|bv|nv|oy|ab|as|aps|srl|spa|pty|co|corp|corporation|company|group|holdings?)\b/g;

/** "Acme, Inc." → "acme"; "" when nothing meaningful is left. */
export function normalizeCompanyName(name: string | undefined): string {
  return (name ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(COMPANY_SUFFIXES, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Company cells that don't name a company, so they never group people. */
const NOT_A_COMPANY = new Set(["freelance", "freelancer", "self employed", "independent", "stealth", "stealth startup", "n a", "na", "none", "unknown", "confidential"]);

/** "Freelance", "Stealth", "N/A" and the like: not a company name. */
export const isNotACompany = (name: string | undefined): boolean => NOT_A_COMPANY.has(normalizeCompanyName(name));

export interface CompanyGroupable {
  email: string;
  company?: string;
  website?: string;
}

/** Keys that identify a contact's company: website host, work email domain, company name. */
export function companyKeys(c: CompanyGroupable): string[] {
  const keys: string[] = [];
  const host = webHost(c.website);
  if (host) keys.push(`d:${host}`);
  const domain = emailDomain(c.email);
  if (!isPersonalDomain(domain) && `d:${domain}` !== keys[0]) keys.push(`d:${domain}`);
  const name = normalizeCompanyName(c.company);
  if (name && !NOT_A_COMPANY.has(name)) keys.push(`n:${name}`);
  return keys;
}

export interface CompanyGroup {
  /** Indexes into the input array, in input order. */
  members: number[];
  /** Shown to the user: the website host or email domain, else the company name. */
  label: string;
}

/**
 * Groups contacts that share any company key (§5.3), so "Acme" with
 * acme.com and bob@acme.com land together. Only groups of 2+ are returned.
 */
export function groupByCompany(contacts: readonly CompanyGroupable[]): CompanyGroup[] {
  const parent = contacts.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const owner = new Map<string, number>();
  contacts.forEach((c, i) => {
    for (const key of companyKeys(c)) {
      const j = owner.get(key);
      if (j === undefined) owner.set(key, i);
      else parent[find(i)] = find(j);
    }
  });
  const byRoot = new Map<number, number[]>();
  contacts.forEach((_, i) => {
    const r = find(i);
    byRoot.set(r, [...(byRoot.get(r) ?? []), i]);
  });
  const groups: CompanyGroup[] = [];
  for (const members of byRoot.values()) {
    if (members.length < 2) continue;
    groups.push({ members, label: groupLabel(members.map((i) => contacts[i]!)) });
  }
  return groups;
}

function groupLabel(members: readonly CompanyGroupable[]): string {
  const counts = new Map<string, number>();
  for (const m of members) {
    for (const k of companyKeys(m).filter((k) => k.startsWith("d:"))) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (top) return top[0].slice(2);
  return members.find((m) => m.company?.trim())?.company?.trim() ?? "";
}
