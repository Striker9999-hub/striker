/**
 * Column mapping with auto-detection (M4 design §3). Pure functions.
 * A mapping is field → column index; each field takes at most one column and
 * each column feeds at most one field. Two extra roles (flexible files,
 * 11 Dec 2026): more Body columns, joined after Body in column order with a
 * blank line between, and columns kept as contact info.
 */
import { isValidEmail } from "@/shared/email";
import { CONTACT_FIELDS, type ContactField, type ContactInput } from "./contactRules";

export type Mapping = Partial<Record<ContactField, number>> & {
  /** More parts of the email body, joined after the Body column in column order. */
  bodyMore?: number[];
  /** Columns kept as contact info (shown with the contact, never put in an email). */
  keep?: number[];
};

/** What one column does: a field, a further part of the body, kept as contact info, or nothing (null). */
export type ColumnRole = ContactField | "bodyMore" | "keep";

export const ROLE_LABELS: Readonly<Record<"bodyMore" | "keep", string>> = { bodyMore: "Body (next part)", keep: "Keep as contact info" };

export const FIELD_LABELS: Readonly<Record<ContactField, string>> = {
  email: "Email",
  firstName: "First name",
  lastName: "Last name",
  fullName: "Full name",
  company: "Company",
  title: "Job title",
  website: "Company website",
  profileUrl: "Profile URL",
  location: "Location",
  city: "City",
  region: "State / province",
  country: "Country",
  timeZone: "Time zone",
  subject: "Subject",
  body: "Body",
};

/** More header names for Email (a recipient column). */
const EMAIL_MORE = ["recipient", "recipientemail", "recipientaddress", "toaddress", "sendto"];

/** Header names per field, already normalised, best match first. */
const SYNONYMS: Readonly<Record<ContactField, readonly string[]>> = {
  email: ["email", "emailaddress", "workemail", "businessemail", "mail", "emailaddresses", ...EMAIL_MORE],
  firstName: ["firstname", "givenname", "first"],
  lastName: ["lastname", "surname", "familyname", "last"],
  fullName: ["name", "fullname", "contactname", "contact", "person"],
  company: ["company", "companyname", "organisation", "organization", "employer", "account", "accountname", "org"],
  title: ["title", "jobtitle", "position", "role", "job", "designation"],
  website: ["website", "companywebsite", "companysite", "companyurl", "companywebsiteurl", "websiteurl", "domain", "companydomain", "url", "site", "web", "homepage"],
  profileUrl: ["linkedin", "linkedinurl", "profile", "profileurl", "linkedinprofile", "linkedinprofileurl", "personlinkedinurl"],
  location: ["location", "personlocation", "contactlocation", "basedin", "geography", "geo"],
  city: ["city", "personcity", "contactcity", "town"],
  region: ["state", "province", "stateprovince", "stateorprovince", "region", "personstate", "contactstate"],
  country: ["country", "personcountry", "contactcountry", "countryname"],
  timeZone: ["timezone", "tz", "ianatimezone", "timezonename", "persontimezone"],
  subject: ["subject", "subjectline", "emailsubject", "topic", "emailtopic", "subjectheading"],
  body: ["body", "emailbody", "text", "emailtext", "message", "content", "mailtext", "emailcontent", "emailmessage", "messagebody", "mailbody", "letter"],
};

/** "Body 2", "Paragraph 1", "Part 3", "Message (cont.)": a body split across columns. */
const BODY_PART = /^(?:email)?(?:body|message|text|content|paragraph|para|part|section|mailtext|emailtext)(?:\d+|cont|continued|more)?$/;

/** Second pass: a header that contains one of these words. */
const CONTAINS: readonly [ContactField, string][] = [
  ["email", "email"],
  ["firstName", "firstname"],
  ["lastName", "lastname"],
  ["profileUrl", "linkedin"],
  ["website", "website"],
  ["website", "site"],
];

/** Lower-cased, without spaces, underscores, dashes, dots, brackets, colons or slashes ("E-mail" → "email"). */
export function normalizeHeader(header: string): string {
  return header.trim().toLowerCase().replace(/[\s_\-.()[\]:/]+/g, "");
}

export interface Detection {
  mapping: Mapping;
  /** True when Email was suggested from the values, not the header. */
  emailFromValues: boolean;
  /** False when code isn't sure (no Email, long text left unmatched, a subject without a body…): the AI may suggest a mapping. */
  confident: boolean;
}

const SAMPLE_ROWS = 200;
const EMAIL_SHARE = 0.8;

/** Share of non-blank sample values in a column that are valid email formats. */
function emailShare(rows: readonly (readonly string[])[], col: number): number {
  let filled = 0;
  let valid = 0;
  for (const cells of rows.slice(0, SAMPLE_ROWS)) {
    const v = (cells[col] ?? "").trim();
    if (v === "") continue;
    filled++;
    if (isValidEmail(v)) valid++;
  }
  return filled === 0 ? 0 : valid / filled;
}

export function detectMapping(headers: readonly string[], rows: readonly (readonly string[])[]): Detection {
  const normalized = headers.map(normalizeHeader);
  const mapping: Mapping = {};
  const used = new Set<number>();

  // Pass 1: exact names; a better-ranked synonym wins, then the leftmost column.
  const candidates: { field: ContactField; col: number; rank: number }[] = [];
  normalized.forEach((h, col) => {
    for (const field of CONTACT_FIELDS) {
      const rank = SYNONYMS[field].indexOf(h);
      if (rank >= 0) candidates.push({ field, col, rank });
    }
  });
  candidates.sort((a, b) => a.rank - b.rank || a.col - b.col);
  for (const { field, col } of candidates) {
    if (mapping[field] !== undefined || used.has(col)) continue;
    mapping[field] = col;
    used.add(col);
  }

  // Pass 2: headers containing a telling word ("Contact Email", "Person Linkedin Url").
  for (const [field, word] of CONTAINS) {
    if (mapping[field] !== undefined) continue;
    const col = normalized.findIndex((h, i) => !used.has(i) && h.includes(word));
    if (col >= 0) {
      mapping[field] = col;
      used.add(col);
    }
  }

  // Pass 3: no Email header → the column whose values are mostly addresses.
  let emailFromValues = false;
  if (mapping.email === undefined) {
    let best = -1;
    let bestShare = EMAIL_SHARE - Number.EPSILON;
    headers.forEach((_, col) => {
      const share = emailShare(rows, col);
      if (share > bestShare) {
        best = col;
        bestShare = share;
      }
    });
    if (best >= 0) {
      // The values win over a header guess ("Contact" holding addresses).
      for (const f of CONTACT_FIELDS) if (mapping[f] === best) delete mapping[f];
      mapping.email = best;
      emailFromValues = true;
    }
  }
  // Body split across columns: the first part is Body, the rest follow in column order.
  const parts = normalized.map((h, col) => (BODY_PART.test(h) && (!used.has(col) || mapping.body === col) ? col : -1)).filter((c) => c >= 0);
  if (parts.length > 1) {
    if (mapping.body !== undefined) used.delete(mapping.body);
    mapping.body = parts[0]!;
    mapping.bodyMore = parts.slice(1);
    for (const c of parts) used.add(c);
  }

  // A file with email bodies: its "Title" is the email's subject, not a job title (unless another column is the job title).
  if (mapping.body !== undefined && mapping.subject === undefined && mapping.title !== undefined && normalized[mapping.title] === "title") {
    mapping.subject = mapping.title;
    delete mapping.title;
    const job = normalized.findIndex((h, i) => !used.has(i) && SYNONYMS.title.slice(1).includes(h));
    if (job >= 0) {
      mapping.title = job;
      used.add(job);
    }
  }

  return { mapping, emailFromValues, confident: isConfident(headers, rows, mapping) };
}

/** Average length of the column's first non-blank values, and whether any spans lines. */
function textShape(rows: readonly (readonly string[])[], col: number): { avg: number; multiLine: boolean } {
  const vals = rows
    .slice(0, 20)
    .map((r) => (r[col] ?? "").trim())
    .filter(Boolean);
  if (!vals.length) return { avg: 0, multiLine: false };
  return { avg: vals.reduce((n, v) => n + v.length, 0) / vals.length, multiLine: vals.some((v) => v.includes("\n")) };
}

/** Starts with "Subject: …" on its first line. */
export const SUBJECT_LINE = /^\s*subject\s*:\s*(.+)$/im;

function isConfident(headers: readonly string[], rows: readonly (readonly string[])[], m: Mapping): boolean {
  if (m.email === undefined) return false;
  // Long text nobody matched is likely an email body under an unusual name.
  const free = headers.map((_, c) => c).filter((c) => roleOf(m, c) === null);
  if (m.body === undefined && free.some((c) => { const t = textShape(rows, c); return t.multiLine || t.avg >= 80; })) return false;
  if (m.subject !== undefined && m.body === undefined) return false;
  if (m.body !== undefined && m.subject === undefined) {
    const first = rows.find((r) => (r[m.body!] ?? "").trim());
    if (!first || !SUBJECT_LINE.test((first[m.body] ?? "").trim().split("\n")[0] ?? "")) return false;
  }
  return true;
}

/** Maps `field` to `column` (or unmaps it with null), keeping the mapping one-to-one. */
export function setField(mapping: Mapping, field: ContactField, column: number | null): Mapping {
  const next: Mapping = {};
  for (const f of CONTACT_FIELDS) {
    const c = mapping[f];
    if (c !== undefined && f !== field && c !== column) next[f] = c;
  }
  if (column !== null) next[field] = column;
  const more = (mapping.bodyMore ?? []).filter((c) => c !== column);
  const keep = (mapping.keep ?? []).filter((c) => c !== column);
  if (more.length) next.bodyMore = more;
  if (keep.length) next.keep = keep;
  return next;
}

/** The field a column feeds, or null when it's ignored (or has an extra role). */
export function fieldForColumn(mapping: Mapping, column: number): ContactField | null {
  return CONTACT_FIELDS.find((f) => mapping[f] === column) ?? null;
}

/** What a column does, or null when it isn't imported. */
export function roleOf(mapping: Mapping, column: number): ColumnRole | null {
  if (mapping.bodyMore?.includes(column)) return "bodyMore";
  if (mapping.keep?.includes(column)) return "keep";
  return fieldForColumn(mapping, column);
}

/** Gives a column one role (null: don't import), keeping the mapping one-to-one. */
export function setRole(mapping: Mapping, column: number, role: ColumnRole | null): Mapping {
  const old = fieldForColumn(mapping, column);
  let next = old ? setField(mapping, old, null) : mapping;
  const more = (next.bodyMore ?? []).filter((c) => c !== column);
  const keep = (next.keep ?? []).filter((c) => c !== column);
  next = { ...next };
  delete next.bodyMore;
  delete next.keep;
  if (role === "bodyMore") more.push(column);
  if (role === "keep") keep.push(column);
  if (more.length) next.bodyMore = more.sort((a, b) => a - b);
  if (keep.length) next.keep = keep.sort((a, b) => a - b);
  return role && role !== "bodyMore" && role !== "keep" ? setField(next, role, column) : next;
}

/** Remembered per header set, so re-importing the same export needs no clicks. */
export function headerSignature(headers: readonly string[]): string {
  return headers.map(normalizeHeader).sort().join("|");
}

/** What is remembered: field → normalised header name (not a column number, so a reordered file still maps right). */
export type RememberedMapping = Partial<Record<ContactField, string>> & { bodyMore?: string[]; keep?: string[] };

export function rememberable(mapping: Mapping, headers: readonly string[]): RememberedMapping {
  const out: RememberedMapping = {};
  for (const f of CONTACT_FIELDS) {
    const c = mapping[f];
    if (c !== undefined && headers[c] !== undefined) out[f] = normalizeHeader(headers[c]!);
  }
  for (const k of ["bodyMore", "keep"] as const) {
    const names = (mapping[k] ?? []).filter((c) => headers[c] !== undefined).map((c) => normalizeHeader(headers[c]!));
    if (names.length) out[k] = names;
  }
  return out;
}

/**
 * A remembered mapping for these headers, matched by header name. Mappings
 * saved before 9 Dec 2026 held column numbers, which break when the same
 * columns come in another order: those are ignored (detection runs again).
 */
export function restoreMapping(saved: unknown, headers: readonly string[]): Mapping | null {
  if (typeof saved !== "object" || saved === null || Array.isArray(saved)) return null;
  const normalized = headers.map(normalizeHeader);
  let mapping: Mapping = {};
  for (const f of CONTACT_FIELDS) {
    const h = (saved as Record<string, unknown>)[f];
    if (h === undefined) continue;
    if (typeof h !== "string") return null;
    const c = normalized.indexOf(h);
    if (c < 0) return null;
    mapping = setField(mapping, f, c);
  }
  for (const k of ["bodyMore", "keep"] as const) {
    const names = (saved as Record<string, unknown>)[k];
    if (!Array.isArray(names)) continue;
    for (const h of names) {
      const c = typeof h === "string" ? normalized.indexOf(h) : -1;
      if (c >= 0 && roleOf(mapping, c) === null) mapping = setRole(mapping, c, k);
    }
  }
  return mapping.email === undefined ? null : mapping;
}

/** Fields a list needs: Email to send, First name for the greeting. */
export const REQUIRED_FIELDS: readonly ContactField[] = ["email", "firstName"];

/**
 * A remembered mapping, with the required fields it lacks filled from
 * detection when that column is free (an old choice never hides a "First
 * Name" column).
 */
export function withRequired(remembered: Mapping, detected: Mapping): Mapping {
  let out = remembered;
  for (const f of REQUIRED_FIELDS) {
    const c = detected[f];
    if (out[f] === undefined && c !== undefined && fieldForColumn(out, c) === null) out = setField(out, f, c);
  }
  return out;
}

/** Cell values for one row by field; body parts joined with a blank line; kept columns by header. */
export function applyMapping(mapping: Mapping, cells: readonly string[], headers: readonly string[] = []): ContactInput {
  const input: ContactInput = {};
  for (const f of CONTACT_FIELDS) {
    const c = mapping[f];
    if (c !== undefined) input[f] = cells[c] ?? "";
  }
  if (mapping.bodyMore?.length) {
    const parts = [mapping.body, ...mapping.bodyMore].filter((c): c is number => c !== undefined).map((c) => (cells[c] ?? "").trim()).filter(Boolean);
    input.body = parts.join("\n\n");
  }
  if (mapping.keep?.length) {
    const extra = mapping.keep.map((c): [string, string] => [headers[c] ?? `Column ${c + 1}`, (cells[c] ?? "").trim()]).filter(([, v]) => v);
    if (extra.length) input.extra = extra;
  }
  return input;
}
