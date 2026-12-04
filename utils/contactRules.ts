/**
 * Contact validation for the CSV import (M4 design §4, §5.3). Pure functions.
 *
 * Email addresses are taken exactly as written: they are trimmed and
 * lower-cased for comparison, and nothing else. Striker never guesses,
 * completes, splits or repairs an address (FR04). A valid format is not proof
 * the mailbox exists.
 */
import { isValidEmail, normalizeEmail } from "@/shared/email";

export const CONTACT_FIELDS = ["email", "firstName", "lastName", "fullName", "company", "title", "website", "profileUrl"] as const;
export type ContactField = (typeof CONTACT_FIELDS)[number];

/** Raw cell values for one CSV row, by mapped field. */
export type ContactInput = Partial<Record<ContactField, string>>;

export type RejectCode = "no_email" | "display_name" | "multiple_emails" | "invalid_format" | "noreply" | "duplicate_in_file";

export type WarningCode =
  | "no_name"
  | "no_company"
  | "bad_website"
  | "bad_profile_url"
  | "shared_mailbox"
  | "personal_domain"
  | "domain_mismatch"
  | "formula_start";

export interface Reject {
  code: RejectCode;
  /** For duplicate_in_file: the row the address first appeared on. */
  firstRow?: number;
}

/** A contact that passed validation; optional fields are absent when blank. */
export interface ValidContact {
  /** Normalised (trimmed, lower-cased); used for every comparison. */
  email: string;
  /** As written in the file, trimmed. */
  emailRaw: string;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  company?: string;
  title?: string;
  /** https://host/path form; absent when the cell wasn't a web address. */
  website?: string;
  profileUrl?: string;
  warnings: WarningCode[];
}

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

function clean(value: string | undefined): string | undefined {
  const v = value?.trim();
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

/** Checks the email cell alone; returns the reject code or null. */
export function emailProblem(raw: string | undefined): RejectCode | null {
  const v = raw?.trim() ?? "";
  if (v === "") return "no_email";
  if (/^mailto:/i.test(v) || (v.includes("<") && v.includes(">"))) return "display_name";
  if ((v.match(/@/g) ?? []).length > 1) return "multiple_emails";
  if (!isValidEmail(v)) return "invalid_format";
  if (NOREPLY.has(localPart(normalizeEmail(v)))) return "noreply";
  return null;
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

/** Validates one row's values (no duplicate check; see validateRows). */
export function validateContact(input: ContactInput): RowVerdict {
  const problem = emailProblem(input.email);
  if (problem) return { ok: false, reject: { code: problem } };
  const emailRaw = input.email!.trim();
  const email = normalizeEmail(emailRaw);
  const contact: ValidContact = { email, emailRaw, warnings: [] };
  const warn = (w: WarningCode) => {
    if (!contact.warnings.includes(w)) contact.warnings.push(w);
  };

  for (const f of ["firstName", "lastName", "fullName", "company", "title"] as const) {
    const v = clean(input[f]);
    if (v !== undefined) contact[f] = v;
  }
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
  if (SHARED_MAILBOXES.has(localPart(email))) warn("shared_mailbox");
  const domain = emailDomain(email);
  if (isPersonalDomain(domain)) warn("personal_domain");
  else {
    const host = webHost(contact.website);
    if (host && !sameOrSubdomain(domain, host)) warn("domain_mismatch");
  }
  const texts = [contact.firstName, contact.lastName, contact.fullName, contact.company, contact.title];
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
  const shown = rawEmail.trim();
  switch (reject.code) {
    case "no_email":
      return "No email address.";
    case "display_name":
      return 'Write only the address, without a name or "mailto:".';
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
    case "personal_domain":
      return "Personal address: check that this is a work contact.";
    case "domain_mismatch":
      return "The email domain doesn't match the company website.";
    case "formula_start":
      return "A cell starts with = + - or @; it's kept as plain text.";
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
