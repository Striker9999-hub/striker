/**
 * Builds the import preview (M4 design §4, §5, §7). Pure: the page renders
 * it, utils/contacts.ts stores the result.
 */
import { NOT_NOW_DAYS, notNowText } from "./notNow";
import { FIELD_LABELS, type Mapping, applyMapping, setField } from "./columnMapping";
import type { ContactField } from "./contactRules";
import {
  type CompanyGroupable,
  type ContactInput,
  type RowVerdict,
  type ValidContact,
  groupByCompany,
  infoMessage,
  locationNote,
  rejectMessage,
  validateContact,
  validateRows,
  warningMessage,
} from "./contactRules";
import { type Contact, type ContactList, type SheetInfo, listsByEmail } from "./contacts";
import type { CsvTable } from "./csv";

/** One field a re-import changes on a contact already stored (empty = was blank). */
export interface FieldChange {
  field: UpdatableField;
  from: string;
  to: string;
}

export const UPDATABLE_FIELDS = ["firstName", "lastName", "fullName", "company", "title", "website", "profileUrl", "location"] as const;
export type UpdatableField = (typeof UPDATABLE_FIELDS)[number];

export const UPDATABLE_LABELS: Readonly<Record<UpdatableField, string>> = {
  firstName: "First name",
  lastName: "Last name",
  fullName: "Full name",
  company: "Company",
  title: "Job title",
  website: "Website",
  profileUrl: "Profile URL",
  location: "Location",
};

const LOCATION_INPUTS = ["location", "city", "region", "country", "timeZone"] as const;

/**
 * A stored contact with this file's row laid over it: a filled cell wins,
 * a blank cell keeps what was stored (re-importing a file with fewer columns
 * never erases data). Warnings are worked out again on the result.
 */
export function mergeContact(old: ValidContact, input: ContactInput): ValidContact {
  const filled = (v: string | undefined) => (v ?? "").trim() !== "";
  const merged: ContactInput = { email: input.email ?? old.emailRaw };
  for (const f of ["firstName", "lastName", "fullName", "company", "title", "website", "profileUrl"] as const) {
    if (filled(input[f])) merged[f] = input[f];
    else if (old[f]) merged[f] = old[f];
  }
  // A ready-made email comes only from this file: an older file's email doesn't carry over.
  if (input.subject !== undefined) merged.subject = input.subject;
  if (input.body !== undefined) merged.body = input.body;
  if (input.extra) merged.extra = input.extra;
  else if (old.extra) merged.extra = old.extra;
  const newPlace = LOCATION_INPUTS.some((f) => filled(input[f]));
  if (newPlace) for (const f of LOCATION_INPUTS) if (filled(input[f])) merged[f] = input[f];
  const v = validateContact(merged);
  if (!v.ok) return old;
  const c = v.contact;
  if (!newPlace) {
    for (const k of ["location", "timeZone", "timeZoneSource", "timeZoneIssue"] as const) delete c[k];
    if (old.location) c.location = old.location;
    if (old.timeZone && old.timeZoneSource) {
      c.timeZone = old.timeZone;
      c.timeZoneSource = old.timeZoneSource;
    }
    if (old.timeZoneIssue) c.timeZoneIssue = old.timeZoneIssue;
    c.warnings = c.warnings.filter((w) => w !== "location_unclear");
    if (old.warnings.includes("location_unclear")) c.warnings.push("location_unclear");
  }
  return c;
}

/** What a re-import changes, field by field. */
export function fieldChanges(old: ValidContact, next: ValidContact): FieldChange[] {
  return UPDATABLE_FIELDS.flatMap((field) => {
    const from = old[field] ?? "";
    const to = next[field] ?? "";
    return from === to ? [] : [{ field, from, to }];
  });
}

export interface PreviewRow {
  row: number;
  input: ContactInput;
  verdict: RowVerdict;
  /** Already stored (in any list): this row updates it; `changes` empty = nothing new. */
  update?: { changes: FieldChange[] };
  /** Other stored lists that already hold this address. */
  otherLists: ContactList[];
  /** Same-company group: label and size (including stored contacts). */
  company?: { label: string; size: number };
  sheet?: SheetInfo;
}

export interface PreviewCounts {
  total: number;
  ready: number;
  warned: number;
  rejected: number;
  inOtherLists: number;
  sameCompany: number;
  excluded: number;
  prior: number;
  /** Already stored and this file changes something about them. */
  updated: number;
  /** Already stored, nothing new in this file. */
  unchanged: number;
}

export interface Preview {
  rows: PreviewRow[];
  counts: PreviewCounts;
}

export type StoredContact = { list: ContactList; contact: Contact };

/**
 * Validates every row, then adds other-list matches and same-company groups
 * computed against the stored lists too.
 */
export function buildPreview(table: CsvTable, mapping: Mapping, stored: readonly StoredContact[] = []): Preview {
  const inputs = table.rows.map((r) => applyMapping(mapping, r.cells, table.headers));
  const validated = validateRows(table.rows.map((r, i) => ({ row: r.row, input: inputs[i]! })));
  const otherLists = listsByEmail(stored);

  // Same company: new valid contacts plus stored ones not already in this file.
  const valid = validated.flatMap((v, i) => (v.verdict.ok ? [{ i, contact: v.verdict.contact }] : []));
  const newEmails = new Set(valid.map((v) => v.contact.email));
  const storedOthers: CompanyGroupable[] = [];
  const seenStored = new Set<string>();
  for (const { contact } of stored) {
    if (newEmails.has(contact.email) || seenStored.has(contact.email)) continue;
    seenStored.add(contact.email);
    storedOthers.push(contact);
  }
  const groupable: CompanyGroupable[] = [...valid.map((v) => v.contact), ...storedOthers];
  const companyOf = new Map<number, { label: string; size: number }>();
  for (const g of groupByCompany(groupable)) {
    for (const m of g.members) {
      if (m < valid.length) companyOf.set(valid[m]!.i, { label: g.label, size: g.members.length });
    }
  }

  const storedByEmail = new Map<string, Contact>();
  for (const { contact } of stored) if (!storedByEmail.has(contact.email)) storedByEmail.set(contact.email, contact);

  const rows: PreviewRow[] = validated.map((v, i) => {
    let verdict = v.verdict;
    let update: PreviewRow["update"];
    if (verdict.ok) {
      const old = storedByEmail.get(verdict.contact.email);
      if (old) {
        const merged = mergeContact(old, inputs[i]!);
        update = { changes: fieldChanges(old, merged) };
        verdict = { ok: true, contact: merged };
      }
    }
    const row: PreviewRow = { row: v.row, input: inputs[i]!, verdict, otherLists: [] };
    if (update) row.update = update;
    if (verdict.ok) {
      row.otherLists = otherLists.get(verdict.contact.email) ?? [];
      const company = companyOf.get(i);
      if (company) row.company = company;
    }
    return row;
  });
  return { rows, counts: countPreview(rows) };
}

export function countPreview(rows: readonly PreviewRow[]): PreviewCounts {
  const c: PreviewCounts = { total: rows.length, ready: 0, warned: 0, rejected: 0, inOtherLists: 0, sameCompany: 0, excluded: 0, prior: 0, updated: 0, unchanged: 0 };
  for (const r of rows) {
    if (!r.verdict.ok) {
      c.rejected++;
      continue;
    }
    if (r.verdict.contact.warnings.length) c.warned++;
    else c.ready++;
    if (r.otherLists.length) c.inOtherLists++;
    if (r.update) r.update.changes.length ? c.updated++ : c.unchanged++;
    if (r.company) c.sameCompany++;
    if (r.sheet?.excluded) c.excluded++;
    else if (r.sheet?.prior) c.prior++;
  }
  return c;
}

/** Adds Sheet results (from checkContacts) to the preview rows. */
export function withSheetResults(preview: Preview, matches: ReadonlyMap<string, SheetInfo>): Preview {
  const rows = preview.rows.map((r) => {
    if (!r.verdict.ok) return r;
    const info = matches.get(r.verdict.contact.email);
    const next = { ...r };
    if (info) next.sheet = info;
    else delete next.sheet;
    return next;
  });
  return { rows, counts: countPreview(rows) };
}

/** Valid contacts to store, with their spreadsheet rows. */
export function contactsToImport(preview: Preview): (ValidContact & { row: number })[] {
  return preview.rows.flatMap((r) => (r.verdict.ok ? [{ ...r.verdict.contact, row: r.row }] : []));
}

const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

export function formatShortDate(iso: string | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : dateFmt.format(d);
}

/** Sheet facts as the user reads them (§5.1, §5.2); "Not now" with its date (sender 1.7.0). */
export function sheetNotes(sheet: SheetInfo | undefined, notNowDays: number = NOT_NOW_DAYS.default, now = new Date()): string[] {
  if (!sheet) return [];
  const notes: string[] = [];
  if (sheet.excluded) notes.push("On your do-not-contact list.");
  if (sheet.prior === "sent") notes.push(sheet.at ? `Already emailed on ${formatShortDate(sheet.at)}.` : "Already emailed.");
  if (sheet.prior === "queued") notes.push("Already queued in your Sheet.");
  if (sheet.prior === "uncertain") notes.push("An earlier email may have gone out: check Gmail Sent.");
  const notNow = notNowText(sheet, notNowDays, now);
  if (notNow) notes.push(`${notNow}.`);
  return notes;
}

/** Everything the user should read about one preview row, in order. */
export function rowNotes(r: PreviewRow, rawEmail = r.input.email ?? ""): string[] {
  if (!r.verdict.ok) return [rejectMessage(r.verdict.reject, rawEmail)];
  const contact = r.verdict.contact;
  const warnings = contact.warnings.map((w) => (w === "location_unclear" ? locationNote(contact) : warningMessage(w)));
  const notes = [...sheetNotes(r.sheet), ...warnings, ...contact.info.map((i) => infoMessage(i, contact))];
  if (r.update) notes.push(updateNote(r.update.changes, r.otherLists));
  else for (const l of r.otherLists) notes.push(`Already in list "${l.name}" (imported ${formatShortDate(l.importedAt)}).`);
  if (r.company) notes.push(`${r.company.size} contacts at ${r.company.label}.`);
  return notes;
}

const shownValue = (v: string) => (v ? `"${v}"` : "blank");

/** "Will be updated: Company "luxoft" → "Callback"." or "Already in list "A": nothing new." */
export function updateNote(changes: readonly FieldChange[], lists: readonly ContactList[]): string {
  const where = lists.length ? ` (now in "${lists.map((l) => l.name).join('", "')}"; moves to this list)` : "";
  if (!changes.length) return `Already saved, nothing new${where}.`;
  return `Will be updated${where}: ${changes.map((c) => `${UPDATABLE_LABELS[c.field]} ${shownValue(c.from)} → ${shownValue(c.to)}`).join("; ")}.`;
}

/** The "Download rejected rows" file: original cells plus a reason column. */
export function rejectedRows(table: CsvTable, preview: Preview): string[][] {
  const byRow = new Map(table.rows.map((r) => [r.row, r.cells]));
  const out: string[][] = [["row", ...table.headers, "reason"]];
  for (const r of preview.rows) {
    if (r.verdict.ok) continue;
    out.push([String(r.row), ...(byRow.get(r.row) ?? []), rejectMessage(r.verdict.reject, r.input.email ?? "")]);
  }
  return out;
}

/** Display name: first + last, else full name, else "". */
export function displayName(c: Pick<ValidContact, "firstName" | "lastName" | "fullName">): string {
  return [c.firstName, c.lastName].filter(Boolean).join(" ") || c.fullName || "";
}

/** Rows the Check step offers to fix inline (UX redesign §4): the email for a broken address, the first name when missing. */
export type RowFix = { field: "email"; value: string } | { field: "firstName"; value: string };

export function fixFor(r: PreviewRow): RowFix["field"] | null {
  if (!r.verdict.ok) return ["no_email", "multiple_emails", "invalid_format"].includes(r.verdict.reject.code) ? "email" : null;
  return r.verdict.contact.warnings.includes("no_name") && !r.verdict.contact.firstName ? "firstName" : null;
}

/**
 * The table with one row's cell set to what the user typed. A field with no
 * column gets one ("First name"), empty for the other rows. The file itself
 * is never changed; this is what gets imported.
 */
export function fixRow(table: CsvTable, mapping: Mapping, row: number, field: ContactField, value: string): { table: CsvTable; mapping: Mapping } {
  const v = value.replace(/\s+/g, " ").trim();
  let col = mapping[field];
  let headers = table.headers;
  let next = mapping;
  if (col === undefined) {
    col = headers.length;
    headers = [...headers, FIELD_LABELS[field]];
    next = setField(mapping, field, col);
  }
  const rows = table.rows.map((r) => {
    const cells = [...r.cells];
    while (cells.length < headers.length) cells.push("");
    if (r.row === row) cells[col!] = v;
    return { ...r, cells };
  });
  return { table: { ...table, headers, rows }, mapping: next };
}
