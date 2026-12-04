import { describe, expect, it } from "vitest";
import { detectMapping } from "@/utils/columnMapping";
import { buildPreview, contactsToImport, displayName, rejectedRows, rowNotes, sheetNotes, withSheetResults } from "@/utils/contactImport";
import type { Contact, ContactList } from "@/utils/contacts";
import { type CsvTable, parseCsv } from "@/utils/csv";

function tableOf(text: string): CsvTable {
  const r = parseCsv(text);
  if (!r.ok) throw new Error(r.error.message);
  return r.table;
}

const CSV = [
  "First Name,Last Name,Email,Company,Website",
  "Ann,Lee,ann@acme.com,Acme,acme.com",
  "Bob,,bob@acme.com,Acme Inc,",
  ",,info@beta.io,Beta,beta.io",
  "Cy,Ng,not-an-email,Gamma,",
  "Di,Ro,ANN@acme.com,Acme,",
  "Ed,Fo,ed@delta.net,Delta,delta.net",
].join("\n");

const list = (id: string, name: string): ContactList => ({
  id,
  name,
  fileName: `${name}.csv`,
  importedAt: "2026-12-02T09:00:00Z",
  counts: { imported: 1, warned: 0, rejected: 0 },
  sheetCheck: { state: "never", checked: 0 },
});
const stored = (email: string, l: ContactList, extra: Partial<Contact> = {}) => ({
  list: l,
  contact: { id: email, row: 2, email, emailRaw: email, warnings: [], info: [], selected: true, ...extra } as Contact,
});

describe("buildPreview", () => {
  const table = tableOf(CSV);
  const { mapping } = detectMapping(table.headers, table.rows.map((r) => r.cells));

  it("gives every row a verdict and counts them", () => {
    const p = buildPreview(table, mapping);
    expect(p.rows.map((r) => (r.verdict.ok ? r.verdict.contact.warnings : r.verdict.reject.code))).toEqual([
      [],
      [],
      ["no_name", "shared_mailbox"],
      "invalid_format",
      "duplicate_in_file",
      [],
    ]);
    expect(p.counts).toMatchObject({ total: 6, ready: 3, warned: 1, rejected: 2, inOtherLists: 0, excluded: 0, prior: 0 });
  });

  it("groups same-company contacts across the file and stored lists", () => {
    const old = list("l1", "Old");
    const p = buildPreview(table, mapping, [stored("cto@delta.net", old)]);
    const company = p.rows.map((r) => r.company);
    expect(company[0]).toEqual({ label: "acme.com", size: 2 });
    expect(company[1]).toEqual({ label: "acme.com", size: 2 });
    expect(company[2]).toBeUndefined();
    expect(company[5]).toEqual({ label: "delta.net", size: 2 });
    expect(p.counts.sameCompany).toBe(3);
  });

  it("flags addresses already in other lists without double-counting a stored copy as a colleague", () => {
    const a = list("l1", "Fintech CTOs");
    const b = list("l2", "Berlin");
    const p = buildPreview(table, mapping, [stored("ann@acme.com", a), stored("ann@acme.com", b)]);
    expect(p.rows[0]!.otherLists.map((l) => l.name)).toEqual(["Fintech CTOs", "Berlin"]);
    expect(p.rows[0]!.company).toEqual({ label: "acme.com", size: 2 });
    expect(p.counts.inOtherLists).toBe(1);
    expect(rowNotes(p.rows[0]!)).toEqual([
      'Already in list "Fintech CTOs" (imported 2 Dec).',
      'Already in list "Berlin" (imported 2 Dec).',
      "2 contacts at acme.com.",
    ]);
  });

  it("explains rejected rows with the address as written", () => {
    const p = buildPreview(table, mapping);
    expect(rowNotes(p.rows[3]!)).toEqual(['"not-an-email" isn\'t a valid email format.']);
    expect(rowNotes(p.rows[4]!)).toEqual(["Duplicate of row 2."]);
  });

  it("adds Sheet results and recounts", () => {
    const p = withSheetResults(
      buildPreview(table, mapping),
      new Map([
        ["ann@acme.com", { prior: "sent" as const, at: "2026-12-01T10:00:00Z" }],
        ["ed@delta.net", { excluded: true as const }],
      ]),
    );
    expect(p.counts).toMatchObject({ prior: 1, excluded: 1 });
    expect(rowNotes(p.rows[0]!)[0]).toBe("Already emailed on 1 Dec.");
    expect(rowNotes(p.rows[5]!)[0]).toBe("On your do-not-contact list.");
  });

  it("returns only valid contacts to import, with their rows", () => {
    const out = contactsToImport(buildPreview(table, mapping));
    expect(out.map((c) => [c.row, c.email])).toEqual([
      [2, "ann@acme.com"],
      [3, "bob@acme.com"],
      [4, "info@beta.io"],
      [7, "ed@delta.net"],
    ]);
  });

  it("builds the rejected-rows download with original cells and a reason", () => {
    expect(rejectedRows(table, buildPreview(table, mapping))).toEqual([
      ["row", "First Name", "Last Name", "Email", "Company", "Website", "reason"],
      ["5", "Cy", "Ng", "not-an-email", "Gamma", "", '"not-an-email" isn\'t a valid email format.'],
      ["6", "Di", "Ro", "ANN@acme.com", "Acme", "", "Duplicate of row 2."],
    ]);
  });
});

describe("text helpers", () => {
  it("phrases Sheet facts", () => {
    expect(sheetNotes({ prior: "queued" })).toEqual(["Already queued in your Sheet."]);
    expect(sheetNotes({ prior: "uncertain" })).toEqual(["An earlier email may have gone out: check Gmail Sent."]);
    expect(sheetNotes({ prior: "sent" })).toEqual(["Already emailed."]);
    expect(sheetNotes(undefined)).toEqual([]);
  });
  it("shows names without splitting full names", () => {
    expect(displayName({ firstName: "Ann", lastName: "Lee" })).toBe("Ann Lee");
    expect(displayName({ fullName: "Lee Ann Smith" })).toBe("Lee Ann Smith");
    expect(displayName({})).toBe("");
  });
});
