import { beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { detectMapping } from "@/utils/columnMapping";
import { buildPreview, contactsToImport } from "@/utils/contactImport";
import { normalizeBody, readyEmailOf } from "@/utils/contactRules";
import { loadAllContacts, loadContacts, loadLists, saveImport, type Contact, type ContactList } from "@/utils/contacts";
import { parseCsv } from "@/utils/csv";
import { batchFlags } from "@/utils/draftChecks";
import { routeContacts, type RoutedContact } from "@/utils/draftRouting";
import { newBatch, restoreBatch, signatureFor } from "@/utils/draftStore";
import { finalBody } from "@/utils/emailAssembly";
import { checkTemplate } from "@/utils/template";

const NOW = new Date("2026-12-11T12:00:00Z");
const CSV = [
  "Email,First name,Last name,Company,Subject,Body",
  'ann@acme.example,Ann,Lee,Acme,"Your robots, {first_name}","Hi {first_name},',
  "",
  "I liked the Acme arm demo.",
  "Could we talk next week?",
  "",
  'Best regards,"',
  'bo@beta.example,Bo,Ray,Beta,Only a subject,',
  'cy@gamma.example,Cy,Wu,Gamma,"Hello Gamma","Hi Cy,\r\n\r\nI hope this email finds you well. I\'m reaching out about Gamma.\r\n\r\nThanks,"',
].join("\n");

function tableOf(text: string) {
  const r = parseCsv(text);
  if (!r.ok) throw new Error(r.error.code);
  return r.table;
}

async function importCsv(text: string, ownSignature = false) {
  const table = tableOf(text);
  const mapping = detectMapping(table.headers, table.rows.map((r) => r.cells)).mapping;
  const preview = buildPreview(table, mapping, await loadAllContacts());
  return saveImport({ name: "Ready", fileName: "ready.csv", contacts: contactsToImport(preview), rejected: preview.counts.rejected, ownSignature }, NOW);
}

beforeEach(() => fakeBrowser.reset());

describe("ready-made emails from a file", () => {
  it("parses multi-line quoted bodies and maps Subject and Body", () => {
    const table = tableOf(CSV);
    expect(table.rows).toHaveLength(3);
    expect(table.rows[0]!.cells[5]).toContain("\n\nI liked the Acme arm demo.\n");
    const m = detectMapping(table.headers, table.rows.map((r) => r.cells)).mapping;
    expect(m.subject).toBe(4);
    expect(m.body).toBe(5);
  });

  it("normalises line endings and spaces without changing words", () => {
    expect(normalizeBody("Hi  Ann,  \r\n\r\n\r\n\r\nGreat   work.\r\n")).toBe("Hi Ann,\n\nGreat work.");
    expect(readyEmailOf({ subject: " A ", body: "B" })).toEqual({ ready: { subject: "A", body: "B" } });
    expect(readyEmailOf({ subject: "A" })).toEqual({ missing: "body" });
    expect(readyEmailOf({ body: "B" })).toEqual({ missing: "subject" });
  });

  it("stores the emails, the count and the signature option", async () => {
    const r = await importCsv(CSV, true);
    expect(r.list.readyMade).toEqual({ count: 2, ownSignature: true });
    const [list] = await loadLists();
    expect(list!.readyMade).toEqual({ count: 2, ownSignature: true });
    const cs = await loadContacts(r.list.id);
    expect(cs.find((c) => c.email === "ann@acme.example")!.ready).toMatchObject({ subject: "Your robots, {first_name}", ownSignature: true });
    expect(cs.find((c) => c.email === "bo@beta.example")!.readyMissing).toBe("body");
  });

  it("routes ready contacts without research and fills their placeholders", async () => {
    const r = await importCsv(CSV);
    const all = await loadAllContacts();
    const routed = routeContacts({ contacts: all, overrides: {}, records: {}, queued: new Set(), useTemplate: new Set(), now: NOW }).flatMap((c) => c.contacts);
    const byEmail = Object.fromEntries(routed.map((c) => [c.email, c]));
    expect(byEmail["ann@acme.example"]!.route).toEqual({ kind: "template", reason: "ready" });
    expect(byEmail["bo@beta.example"]!.route).toEqual({ kind: "left_out", reason: "not_researched" });
    expect(byEmail["bo@beta.example"]!.readyMissing).toBe("body");

    const checked = checkTemplate({ subject: "Template subject", body: "Hi {first_name},\n\nTemplate.\n\nBest,", fallbacks: {} });
    if (!checked.ok) throw new Error("template");
    const tpl = { ...checked.template, savedAt: "" };
    const inc = routed.filter((c) => c.route.kind !== "left_out") as (RoutedContact & { route: { kind: "template"; reason: "ready" } })[];
    const b = newBatch(inc, tpl, NOW, { personalLines: true });
    const ann = b.drafts.find((d) => d.email === "ann@acme.example")!;
    expect(ann).toMatchObject({ mode: "template", templateReason: "ready", state: "drafted", subject: "Your robots, Ann" });
    expect(ann.text).toBe("Hi Ann,\n\nI liked the Acme arm demo.\nCould we talk next week?\n\nBest regards,");
    // Kept across storage.
    expect(restoreBatch(JSON.parse(JSON.stringify(b)))!.drafts[0]!.ready).toEqual(ann.ready);
    expect(r.list.readyMade).toEqual({ count: 2 });
  });

  it("adds the signature unless the bodies already include it; style warnings never block", async () => {
    await importCsv(CSV, true);
    const all = await loadAllContacts();
    const inc = routeContacts({ contacts: all, overrides: {}, records: {}, queued: new Set(), useTemplate: new Set(), now: NOW })
      .flatMap((c) => c.contacts)
      .filter((c) => c.route.kind !== "left_out") as Parameters<typeof newBatch>[0][number][];
    const b = newBatch(inc, null, NOW);
    const cy = b.drafts.find((d) => d.email === "cy@gamma.example")!;
    expect(signatureFor(cy, "Sam\nsam.example")).toBe("");
    expect(finalBody(cy.text, signatureFor(cy, "Sam"))).not.toContain("Sam");
    expect(signatureFor({}, "Sam")).toBe("Sam");
    const flags = batchFlags(b, "Sam").get(cy.id)!;
    const style = flags.find((f) => f.code === "filler")!;
    expect(style.severity).toBe("warn");
    expect(style.message).toContain("I hope this email finds you well");
    expect(flags.some((f) => f.severity === "block")).toBe(false);
  });

  it("leaves do-not-contact and already-contacted people out", () => {
    const list = { id: "L", name: "L" } as ContactList;
    const mk = (email: string, over: Partial<Contact>) => ({ list, contact: { id: email, email, emailRaw: email, warnings: [], info: [], row: 2, selected: true, ready: { subject: "S", body: "B" }, ...over } as Contact });
    const routes = routeContacts({
      contacts: [mk("a@x.example", { sheet: { excluded: true }, selected: true }), mk("b@y.example", { sheet: { prior: "sent" } })],
      overrides: {},
      records: {},
      queued: new Set(),
      useTemplate: new Set(),
      now: NOW,
    }).flatMap((c) => c.contacts.map((x) => x.route));
    expect(routes).toEqual([
      { kind: "left_out", reason: "excluded" },
      { kind: "left_out", reason: "contacted" },
    ]);
  });
});
