import { beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import type { Contact, ContactList } from "@/utils/contacts";
import { batchLimit, contactFields, routeContacts, type RoutedContact } from "@/utils/draftRouting";
import {
  deleteBatch,
  loadBatch,
  loadBatchIndex,
  loadCurrentBatch,
  loadUseTemplate,
  newBatch,
  queuedContactIds,
  saveBatch,
  setCurrentBatch,
  setUseTemplate,
  updateBatchDraft,
} from "@/utils/draftStore";
import type { CompanyResearch } from "@/utils/researchStore";
import { checkTemplate } from "@/utils/template";

const NOW = new Date("2026-12-06T12:00:00Z");
const list = { id: "L", name: "Leads" } as ContactList;
let n = 0;
const contact = (email: string, over: Partial<Contact> = {}): { list: ContactList; contact: Contact } => ({
  list,
  contact: { id: `c${++n}`, email, emailRaw: email, warnings: [], info: [], row: 2, selected: true, ...over } as Contact,
});
const rec = (key: string, status: CompanyResearch["status"], researchedAt = NOW.toISOString(), over: Partial<CompanyResearch> = {}): CompanyResearch => ({ key, domain: key, name: key, status, facts: [], pages: [], researchedAt, ...over });

beforeEach(() => fakeBrowser.reset());

describe("routeContacts (§2, D3, D4)", () => {
  const contacts = [
    contact("ann@ready.example", { company: "Ready", firstName: "Ann" }),
    contact("bo@stale.example", { company: "Stale" }),
    contact("cy@thin.example", { company: "Thin" }),
    contact("di@none.example", { company: "None" }),
    contact("ed@failed.example", { company: "Failed" }),
    contact("fa@held.example", { company: "Held" }),
    contact("gu@new.example", { company: "New" }),
    contact("ha@gmail.com", { company: "Solo" }),
    contact("ix@ready.example", { company: "Ready", sheet: { excluded: true } }),
    contact("jo@ready.example", { company: "Ready", sheet: { prior: "sent" } }),
    contact("ka@ready.example", { company: "Ready", selected: false }),
  ];
  const records = {
    "ready.example": rec("ready.example", "ready"),
    "stale.example": rec("stale.example", "ready", "2026-10-01T00:00:00Z"),
    "thin.example": rec("thin.example", "thin"),
    "none.example": rec("none.example", "none"),
    "failed.example": rec("failed.example", "failed"),
    "held.example": rec("held.example", "held", NOW.toISOString(), { hold: { reason: "parked" } }),
  };
  const routes = (useTemplate = new Set<string>(), queued = new Set<string>()) =>
    Object.fromEntries(routeContacts({ contacts, overrides: {}, records, queued, useTemplate, now: NOW }).flatMap((c) => c.contacts.map((x) => [x.email, x.route])));

  it("routes by research status and the Sheet", () => {
    expect(routes()).toEqual({
      "ann@ready.example": { kind: "ai" },
      "bo@stale.example": { kind: "ai", staleSince: "2026-10-01T00:00:00Z" },
      "cy@thin.example": { kind: "template", reason: "thin" },
      "di@none.example": { kind: "template", reason: "none" },
      "ed@failed.example": { kind: "template", reason: "failed" },
      "fa@held.example": { kind: "template", reason: "held" },
      "gu@new.example": { kind: "left_out", reason: "not_researched" },
      "ha@gmail.com": { kind: "template", reason: "no_website" },
      "ix@ready.example": { kind: "left_out", reason: "excluded" },
      "jo@ready.example": { kind: "left_out", reason: "contacted" },
    });
  });

  it("sends a not-researched company to the template when chosen, and leaves out queued contacts", () => {
    const r = routes(new Set(["new.example"]), new Set([contacts[0]!.contact.id]));
    expect(r["gu@new.example"]).toEqual({ kind: "template", reason: "not_researched" });
    expect(r["ann@ready.example"]).toEqual({ kind: "left_out", reason: "queued" });
  });

  it("takes the first name from a full name when the column is empty", () => {
    expect(contactFields({ fullName: "Ann B. Lee", company: " Acme ", title: "CTO" })).toEqual({ firstName: "Ann", lastName: "Lee", company: "Acme", title: "CTO" });
    expect(contactFields({ fullName: "Ann" })).toEqual({});
  });

  it("limits a batch to three days of the cap (D14)", () => {
    expect(batchLimit(40)).toBe(120);
    expect(batchLimit(10)).toBe(30);
  });
});

describe("draft batches", () => {
  const template = (() => {
    const r = checkTemplate({ subject: "Hello {company}", body: "Hi {first_name},\n\nI follow {company}.\n{personal_line}\n\nBest,", fallbacks: { company: { mode: "text", text: "your team" } } });
    if (!r.ok) throw new Error("bad template");
    return { ...r.template, savedAt: "" };
  })();
  const routed = (email: string, route: RoutedContact["route"], fields: RoutedContact["fields"] = { firstName: "Ann", company: "Acme" }): RoutedContact & { route: Exclude<RoutedContact["route"], { kind: "left_out" }> } => ({
    listId: "L",
    contactId: email,
    email,
    fields,
    company: { key: "acme.example", name: "Acme", domain: "acme.example" },
    route: route as Exclude<RoutedContact["route"], { kind: "left_out" }>,
  });

  it("starts AI drafts pending and fills template drafts at once", () => {
    const b = newBatch(
      [
        routed("a@x", { kind: "ai", staleSince: "2026-10-01T00:00:00Z" }),
        routed("b@x", { kind: "template", reason: "thin" }),
        routed("c@x", { kind: "template", reason: "failed" }, { company: "Acme" }),
      ],
      template,
      NOW,
    );
    expect(b.drafts.map((d) => [d.mode, d.state, d.subject, d.templateReason ?? null, d.staleSince ?? null])).toEqual([
      ["ai", "pending", "", null, "2026-10-01T00:00:00Z"],
      ["template", "drafted", "Hello Acme", "thin", null],
      ["template", "skipped", "", "failed", null],
    ]);
    expect(b.drafts[1]!.text).toBe("Hi Ann,\n\nI follow Acme.\n\nBest,");
    expect(b.drafts[2]!.note).toMatch(/No first name/);
  });

  it("with personal lines on, thin research gets the template plus a line; nothing found stays template only", () => {
    const b = newBatch([routed("a@x", { kind: "template", reason: "thin" }), routed("b@x", { kind: "template", reason: "none" }), routed("c@x", { kind: "ai" })], template, NOW, { personalLines: true });
    expect(b.drafts.map((d) => d.templateReason)).toEqual(["personal", "none", "personal"]);
    expect(newBatch([routed("a@x", { kind: "template", reason: "thin" })], template, NOW).drafts[0]!.templateReason).toBe("thin");
  });

  it("asks for a template when none is saved", () => {
    const b = newBatch([routed("b@x", { kind: "template", reason: "none" })], null, NOW);
    expect(b.drafts[0]).toMatchObject({ state: "needs_template", note: expect.stringContaining("Save an email template") });
  });

  it("saves, updates, indexes and deletes batches; queued contacts are remembered", async () => {
    const b = await saveBatch(newBatch([routed("a@x", { kind: "template", reason: "thin" }), routed("b@x", { kind: "ai" })], template, NOW), NOW);
    await setCurrentBatch(b.id);
    expect((await loadCurrentBatch())!.id).toBe(b.id);
    expect((await loadBatchIndex())[b.id]).toMatchObject({ total: 2, counts: { drafted: 1, pending: 1 } });
    await updateBatchDraft(b.id, b.drafts[1]!.id, (d) => ({ ...d, state: "skipped" }), NOW);
    expect((await loadBatch(b.id))!.drafts[1]!.state).toBe("skipped");
    expect(await queuedContactIds()).toEqual(new Set());
    const loaded = (await loadBatch(b.id))!;
    await saveBatch({ ...loaded, queuedAt: NOW.toISOString(), drafts: loaded.drafts.map((d) => (d.state === "drafted" ? { ...d, state: "queued" } : d)) }, NOW);
    expect(await queuedContactIds()).toEqual(new Set(["a@x"]));
    expect(await loadCurrentBatch()).toBeNull();
    await deleteBatch(b.id);
    expect(await loadBatch(b.id)).toBeNull();
    expect(await loadBatchIndex()).toEqual({});
  });

  it("remembers companies sent to the template (D4)", async () => {
    await setUseTemplate("new.example", true);
    expect(await loadUseTemplate()).toEqual(new Set(["new.example"]));
    await setUseTemplate("new.example", false);
    expect(await loadUseTemplate()).toEqual(new Set());
  });
});

describe("Not now in routing (sender 1.7.0)", () => {
  const AT = "2026-09-01T10:00:00.000Z"; // 96 days before NOW
  const records = { "ready.example": rec("ready.example", "ready") };
  const make = () => [
    contact("a@ready.example", { company: "Ready", sheet: { prior: "sent", at: "2026-08-20T00:00:00Z", notNowAt: AT, latestAt: "2026-08-20T00:00:00Z" } }),
    contact("b@ready.example", { company: "Ready", sheet: { prior: "sent", notNowAt: AT, latestAt: "2026-10-01T00:00:00Z" } }), // emailed again since
    contact("c@ready.example", { company: "Ready", sheet: { prior: "sent", notNowAt: AT } }), // queued here since (below)
    contact("d@ready.example", { company: "Ready", sheet: { excluded: true, prior: "sent", notNowAt: AT } }),
  ];
  const route = (days: number) => {
    const contacts = make();
    const queuedAt = new Map([[contacts[2]!.contact.id, "2026-11-01T00:00:00Z"]]);
    return Object.fromEntries(
      routeContacts({ contacts, overrides: {}, records, queued: new Set(queuedAt.keys()), queuedAt, useTemplate: new Set(), now: NOW, notNowDays: days }).flatMap((c) =>
        c.contacts.map((x) => [x.email, x.route]),
      ),
    );
  };

  it("waits for the cooldown, then offers one new email; an email since, or an exclusion, wins", () => {
    expect(route(120)).toEqual({
      "a@ready.example": { kind: "left_out", reason: "not_now" },
      "b@ready.example": { kind: "left_out", reason: "contacted" },
      "c@ready.example": { kind: "left_out", reason: "contacted" },
      "d@ready.example": { kind: "left_out", reason: "excluded" },
    });
    expect(route(90)["a@ready.example"]).toEqual({ kind: "ai" });
  });
});
