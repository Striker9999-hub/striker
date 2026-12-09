import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyMapping, detectMapping } from "@/utils/columnMapping";
import { validateContact } from "@/utils/contactRules";
import { parseCsv } from "@/utils/csv";

const table = (file: string) => {
  const r = parseCsv(readFileSync(`public/${file}`, "utf8"));
  if (!r.ok) throw new Error(r.error.message);
  return r.table;
};

describe("download templates", () => {
  it("Ready-made emails: the agreed columns, 2 rows with their own subjects and multi-line bodies", () => {
    const t = table("ready-emails-template.csv");
    expect(t.headers).toEqual(["Email", "First name", "Last name", "Company", "Location", "Subject", "Body"]);
    expect(t.rows).toHaveLength(2);
    const d = detectMapping(t.headers, t.rows.map((r) => r.cells));
    expect(d.confident).toBe(true);
    const contacts = t.rows.map((r) => validateContact(applyMapping(d.mapping, r.cells, t.headers)));
    for (const c of contacts) {
      expect(c.ok).toBe(true);
      if (!c.ok) continue;
      expect(c.contact.ready!.subject).not.toMatch(/\{/);
      expect(c.contact.ready!.body.split("\n\n").length).toBeGreaterThanOrEqual(3);
      expect(c.contact.ready!.unformatted).toBeUndefined();
    }
    const subjects = contacts.map((c) => (c.ok ? c.contact.ready!.subject : ""));
    expect(new Set(subjects).size).toBe(2);
  });

  it("Contacts only: no email columns", () => {
    const t = table("contacts-template.csv");
    const d = detectMapping(t.headers, t.rows.map((r) => r.cells));
    expect(d.mapping.subject).toBeUndefined();
    expect(d.mapping.body).toBeUndefined();
    expect(d.confident).toBe(true);
  });
});
