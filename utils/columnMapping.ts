/**
 * Column mapping with auto-detection (M4 design §3). Pure functions.
 * A mapping is field → column index; each field takes at most one column and
 * each column feeds at most one field.
 */
import { isValidEmail } from "@/shared/email";
import { CONTACT_FIELDS, type ContactField, type ContactInput } from "./contactRules";

export type Mapping = Partial<Record<ContactField, number>>;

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

/** Header names per field, already normalised, best match first. */
const SYNONYMS: Readonly<Record<ContactField, readonly string[]>> = {
  email: ["email", "emailaddress", "workemail", "businessemail", "mail", "emailaddresses"],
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
  subject: ["subject", "subjectline", "emailsubject"],
  body: ["body", "emailbody", "text", "emailtext"],
};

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
  return { mapping, emailFromValues };
}

/** Maps `field` to `column` (or unmaps it with null), keeping the mapping one-to-one. */
export function setField(mapping: Mapping, field: ContactField, column: number | null): Mapping {
  const next: Mapping = {};
  for (const f of CONTACT_FIELDS) {
    const c = mapping[f];
    if (c !== undefined && f !== field && c !== column) next[f] = c;
  }
  if (column !== null) next[field] = column;
  return next;
}

/** The field a column feeds, or null when it's ignored. */
export function fieldForColumn(mapping: Mapping, column: number): ContactField | null {
  return CONTACT_FIELDS.find((f) => mapping[f] === column) ?? null;
}

/** Remembered per header set, so re-importing the same export needs no clicks. */
export function headerSignature(headers: readonly string[]): string {
  return headers.map(normalizeHeader).sort().join("|");
}

/** What is remembered: field → normalised header name (not a column number, so a reordered file still maps right). */
export type RememberedMapping = Partial<Record<ContactField, string>>;

export function rememberable(mapping: Mapping, headers: readonly string[]): RememberedMapping {
  const out: RememberedMapping = {};
  for (const f of CONTACT_FIELDS) {
    const c = mapping[f];
    if (c !== undefined && headers[c] !== undefined) out[f] = normalizeHeader(headers[c]!);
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

/** Cell values for one row by field. */
export function applyMapping(mapping: Mapping, cells: readonly string[]): ContactInput {
  const input: ContactInput = {};
  for (const f of CONTACT_FIELDS) {
    const c = mapping[f];
    if (c !== undefined) input[f] = cells[c] ?? "";
  }
  return input;
}
