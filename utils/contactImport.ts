/**
 * Builds the import preview (M4 design §4, §5, §7). Pure: the page renders
 * it, utils/contacts.ts stores the result.
 */
import { NOT_NOW_DAYS, notNowText } from "./notNow";
import { type Mapping, applyMapping } from "./columnMapping";
import {
  type CompanyGroupable,
  type ContactInput,
  type RowVerdict,
  type ValidContact,
  groupByCompany,
  infoMessage,
  locationNote,
  rejectMessage,
  validateRows,
  warningMessage,
} from "./contactRules";
import { type Contact, type ContactList, type SheetInfo, listsByEmail } from "./contacts";
import type { CsvTable } from "./csv";

export interface PreviewRow {
  row: number;
  input: ContactInput;
  verdict: RowVerdict;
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
  const inputs = table.rows.map((r) => applyMapping(mapping, r.cells));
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

  const rows: PreviewRow[] = validated.map((v, i) => {
    const row: PreviewRow = { row: v.row, input: inputs[i]!, verdict: v.verdict, otherLists: [] };
    if (v.verdict.ok) {
      row.otherLists = otherLists.get(v.verdict.contact.email) ?? [];
      const company = companyOf.get(i);
      if (company) row.company = company;
    }
    return row;
  });
  return { rows, counts: countPreview(rows) };
}

export function countPreview(rows: readonly PreviewRow[]): PreviewCounts {
  const c: PreviewCounts = { total: rows.length, ready: 0, warned: 0, rejected: 0, inOtherLists: 0, sameCompany: 0, excluded: 0, prior: 0 };
  for (const r of rows) {
    if (!r.verdict.ok) {
      c.rejected++;
      continue;
    }
    if (r.verdict.contact.warnings.length) c.warned++;
    else c.ready++;
    if (r.otherLists.length) c.inOtherLists++;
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
  for (const l of r.otherLists) notes.push(`Already in list "${l.name}" (imported ${formatShortDate(l.importedAt)}).`);
  if (r.company) notes.push(`${r.company.size} contacts at ${r.company.label}.`);
  return notes;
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
