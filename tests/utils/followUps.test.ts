/** Follow-up campaigns from a second ready-made CSV (9 Dec 2026). */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import type { ContactOutcomes, QueueItemView } from "@/shared/types";
import { connectSender } from "@/utils/connection";
import { loadAllContacts, loadContacts, loadLists, mergeSheetResults, saveImport, saveNewList, startCampaignWithList, type Contact, type ContactList } from "@/utils/contacts";
import type { ValidContact } from "@/utils/contactRules";
import { approveAndQueue } from "@/utils/draftQueue";
import { leftOutLabel, routeContacts } from "@/utils/draftRouting";
import { loadBatch, newBatch, saveBatch, setCurrentBatch } from "@/utils/draftStore";
import { addBusinessDays, clampFollowUpDays, factsFromQueue, followUpVerdict, loadFollowUpDays, loadFollowUpFacts, saveFollowUpDays, weekendNoteVerdict } from "@/utils/followUps";
import { CODE, fakeTransport, status } from "./fakeSender";

const NOW = new Date("2026-12-09T10:00:00Z");
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();
const row = (to: string, status: string, sentAt = ""): QueueItemView => ({ id: `${to}-${status}-${sentAt}`, to, status, sentAt }) as QueueItemView;
const outcome = (to: string, ...outcomes: ContactOutcomes["outcomes"]): ContactOutcomes => ({ to, outcomes, at: NOW.toISOString() });

beforeEach(() => fakeBrowser.reset());
afterEach(() => fakeTransport([]));

describe("who may get a follow-up", () => {
  const facts = factsFromQueue(
    {
      items: [
        row("due@x.example", "sent", ago(4)),
        row("soon@x.example", "sent", ago(1)),
        row("twice@x.example", "sent", ago(10)),
        row("twice@x.example", "queued"),
        row("failed@x.example", "failed"),
        row("queued@x.example", "queued"),
        row("Replied@X.example", "sent", ago(5)),
        row("out@x.example", "sent", ago(5)),
        row("bounce@x.example", "sent", ago(5)),
        row("later@x.example", "sent", ago(5)),
        row("later@x.example", "sent", ago(9)),
      ],
      outcomes: [outcome("replied@x.example", "replied"), outcome("out@x.example", "opted_out"), outcome("bounce@x.example", "bounced"), outcome("notnow@x.example", "not_now"), outcome("due@x.example")],
    },
    NOW,
  );
  const v = (email: string) => followUpVerdict(facts, email, NOW);

  it("counts business days only: a Friday email's follow-up is due Tuesday", () => {
    const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 10, 0);
    expect(addBusinessDays(at(2026, 12, 4), 2)).toEqual(at(2026, 12, 8)); // Fri → Tue
    expect(addBusinessDays(at(2026, 12, 5), 2)).toEqual(at(2026, 12, 8)); // Sat → Tue
    expect(addBusinessDays(at(2026, 12, 9), 2)).toEqual(at(2026, 12, 11)); // Wed → Fri
    expect(addBusinessDays(at(2026, 12, 10), 2)).toEqual(at(2026, 12, 14)); // Thu → Mon
    expect([clampFollowUpDays(1), clampFollowUpDays(30), clampFollowUpDays("x"), clampFollowUpDays(5)]).toEqual([2, 14, 2, 5]);
  });

  it("keeps the wait as a setting, 2–14 business days, default 2", async () => {
    expect(await loadFollowUpDays()).toBe(2);
    expect(await saveFollowUpDays(20)).toBe(14);
    expect(await loadFollowUpDays()).toBe(14);
    // A longer wait leaves someone emailed 4 days ago waiting.
    expect(followUpVerdict(facts, "due@x.example", NOW, 5)).toMatchObject({ ok: false, reason: "too_soon" });
  });

  it("needs a first email sent 2+ business days ago and no answer of any kind", () => {
    expect(v("due@x.example")).toEqual({ ok: true, firstSentAt: ago(4) });
    expect(v("soon@x.example")).toEqual({ ok: false, reason: "too_soon", from: addBusinessDays(new Date(ago(1)), 2).toISOString() });
    expect(v("twice@x.example")).toEqual({ ok: false, reason: "followed_up" });
    expect(v("later@x.example")).toEqual({ ok: false, reason: "followed_up" });
    expect(v("failed@x.example")).toEqual({ ok: false, reason: "not_emailed" });
    expect(v("queued@x.example")).toEqual({ ok: false, reason: "not_emailed" });
    expect(v("nobody@x.example")).toEqual({ ok: false, reason: "not_emailed" });
    expect(v("REPLIED@x.example")).toEqual({ ok: false, reason: "replied" });
    expect(v("out@x.example")).toEqual({ ok: false, reason: "opted_out" });
    expect(v("bounce@x.example")).toEqual({ ok: false, reason: "bounced" });
    expect(v("notnow@x.example")).toEqual({ ok: false, reason: "not_now" });
    expect(followUpVerdict(null, "due@x.example", NOW)).toEqual({ ok: false, reason: "not_checked" });
  });

  it("routes a follow-up list by those rules, as the file's email", () => {
    const list = { id: "F", name: "Follow-ups", followUp: true } as ContactList;
    let n = 0;
    const c = (email: string, over: Partial<Contact> = {}) => ({
      list,
      contact: { id: `c${++n}`, email, emailRaw: email, warnings: [], info: [], row: 2, selected: true, company: "X", firstName: "Al", ready: { subject: "Following up", body: "Hi {first_name},\n\nJust following up.\n\nBest," }, sheet: { prior: "sent" }, ...over } as Contact,
    });
    const contacts = [c("due@x.example"), c("soon@x.example"), c("replied@x.example"), c("dnc@x.example", { sheet: { excluded: true } }), c("notext@x.example", { ready: undefined }), c("q@x.example")];
    const routed = routeContacts({ contacts, overrides: {}, records: {}, queued: new Set([contacts[5]!.contact.id]), useTemplate: new Set(), now: NOW, followUps: { ...facts, byEmail: { ...facts.byEmail, "notext@x.example": facts.byEmail["due@x.example"]!, "q@x.example": facts.byEmail["due@x.example"]! } } }).flatMap((r) => r.contacts);
    const by = Object.fromEntries(routed.map((r) => [r.email, r]));
    expect(by["due@x.example"]!.route).toEqual({ kind: "template", reason: "ready" });
    expect(by["due@x.example"]!.followUp).toEqual({ firstSentAt: ago(4) });
    expect(by["due@x.example"]!.ready?.subject).toBe("Following up");
    const soon = by["soon@x.example"]!.route;
    expect(soon).toMatchObject({ kind: "left_out", reason: "too_soon" });
    expect(soon.kind === "left_out" && leftOutLabel(soon, NOW)).toBe("Follow-up from 10 Dec");
    expect(by["replied@x.example"]!.route).toEqual({ kind: "left_out", reason: "replied" });
    expect(by["dnc@x.example"]!.route).toEqual({ kind: "left_out", reason: "excluded" });
    expect(by["notext@x.example"]!.route).toEqual({ kind: "left_out", reason: "no_text" });
    expect(by["q@x.example"]!.route).toEqual({ kind: "left_out", reason: "queued" });
    // Not checked yet: nobody goes.
    const unchecked = routeContacts({ contacts: [c("due2@x.example")], overrides: {}, records: {}, queued: new Set(), useTemplate: new Set(), now: NOW });
    expect(unchecked[0]!.contacts[0]!.route).toEqual({ kind: "left_out", reason: "not_checked" });
  });
});

describe("importing follow-ups", () => {
  const vc = (email: string, row: number, over: Partial<ValidContact> = {}) => ({ email, emailRaw: email, warnings: [], info: [], row, firstName: "Al", company: "X", ...over }) as ValidContact & { row: number };

  it("keeps the first list as it was and ticks people already emailed", async () => {
    await saveNewList({ name: "First", fileName: "a.csv", rejected: 0, contacts: [vc("al@x.example", 2, { ready: { subject: "First", body: "Hi,\n\nFirst.\n\nBest," } })] });
    const [first] = await loadLists();
    const old = await loadContacts(first!.id);
    await saveBatch({ id: "b", campaignId: "b", createdAt: "", updatedAt: "", drafts: [] });
    const sheet = new Map([["al@x.example", { prior: "sent" as const }], ["dnc@x.example", { excluded: true as const }]]);
    const r = await saveImport({
      name: "Follow-ups",
      fileName: "b.csv",
      rejected: 0,
      followUp: true,
      sheet,
      contacts: [vc("al@x.example", 2, { ready: { subject: "Second", body: "Hi,\n\nSecond.\n\nBest," } }), vc("dnc@x.example", 3, { ready: { subject: "S", body: "Hi,\n\nB.\n\nBest," } })],
    });
    expect(r.list.followUp).toBe(true);
    expect(r.updated).toBe(0);
    expect(r.moved).toEqual([]);
    expect(await loadContacts(first!.id)).toEqual(old);
    const mine = await loadContacts(r.list.id);
    expect(mine.map((c) => [c.email, c.selected, c.ready?.subject])).toEqual([
      ["al@x.example", true, "Second"],
      ["dnc@x.example", false, "S"],
    ]);
    // A later Sheet check or starting the campaign doesn't untick them.
    expect(mergeSheetResults(mine, new Set(["al@x.example"]), new Map([["al@x.example", { prior: "sent" as const }]]), true)[0]!.selected).toBe(true);
    expect(mergeSheetResults([{ ...mine[0]!, sheet: undefined }], new Set(["al@x.example"]), new Map([["al@x.example", { prior: "sent" as const }]]))[0]!.selected).toBe(false);
    expect(await startCampaignWithList(r.list.id)).toBe(1);
  });
});

describe("queueing follow-ups", () => {
  async function seed(): Promise<string> {
    await saveNewList({
      name: "F",
      fileName: "f.csv",
      rejected: 0,
      contacts: [
        { email: "due@x.example", emailRaw: "due@x.example", warnings: [], info: [], row: 2, firstName: "Al", company: "X" },
        { email: "replied@x.example", emailRaw: "replied@x.example", warnings: [], info: [], row: 3, firstName: "Bo", company: "Y" },
      ],
    });
    const all = await loadAllContacts();
    const b = newBatch(
      all.map(({ list, contact }) => ({
        listId: list.id,
        contactId: contact.id,
        email: contact.email,
        fields: { firstName: contact.firstName!, company: contact.company! },
        company: { key: contact.company!.toLowerCase(), name: contact.company!, domain: null },
        route: { kind: "template" as const, reason: "ready" as const },
        ready: { subject: `Following up, ${contact.firstName}`, body: "Hi {first_name},\n\nJust following up on my note.\n\nBest regards," },
        followUp: { firstSentAt: ago(4) },
      })),
      null,
      NOW,
    );
    expect(b.drafts.every((d) => d.state === "drafted" && d.followUp?.firstSentAt === ago(4))).toBe(true);
    await saveBatch(b, NOW);
    await setCurrentBatch(b.id);
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    return b.id;
  }

  it("checks again just before queueing: someone who replied since is left out", async () => {
    const id = await seed();
    const t = fakeTransport([
      { ok: true, data: { items: [row("due@x.example", "sent", ago(4)), row("replied@x.example", "sent", ago(4))], outcomes: [outcome("replied@x.example", "replied")] } },
      { ok: true, data: { added: 1, duplicates: [], rejected: [] } },
    ]);
    const r = await approveAndQueue(id, "JANE DOE\nQA ENGINEER", [], NOW);
    expect(r).toEqual({ ok: true, added: 1, duplicates: 0, rejected: [{ email: "replied@x.example", message: "Follow-up left out: Replied" }] });
    expect(t.calls.map((c) => c.body!.action)).toEqual(["listQueue", "addToQueue"]);
    const items = (t.calls[1]!.body as { payload: { items: { to: string; subject: string; body: string; fromName?: string }[] } }).payload.items;
    expect(items.map((i) => [i.to, i.subject])).toEqual([["due@x.example", "Following up, Al"]]);
    // Signature capitals: the From name and the signature are in normal case.
    expect(items[0]!.fromName).toBe("Jane Doe");
    expect(items[0]!.body).toContain("Best regards,\n\nJane Doe\nQA Engineer");
    expect((await loadBatch(id))!.drafts.map((d) => [d.email, d.state])).toEqual([
      ["due@x.example", "queued"],
      ["replied@x.example", "skipped"],
    ]);
    expect((await loadFollowUpFacts())?.byEmail["replied@x.example"]?.outcomes).toEqual(["replied"]);
  });

  it("queues nothing when the sent emails can't be checked", async () => {
    const id = await seed();
    const t = fakeTransport([{ ok: false, error: "server_error" }]);
    const r = await approveAndQueue(id, "Jane Doe", [], NOW);
    expect(r).toMatchObject({ ok: false, error: { kind: "blocked", message: "Couldn't check your sent emails, so the follow-ups and weekend notes weren't queued. Try again." } });
    expect(t.calls.every((c) => c.body!.action === "listQueue")).toBe(true);
    expect((await loadBatch(id))!.drafts.every((d) => d.state === "drafted")).toBe(true);
  });
});


describe("warm weekend notes (sender 1.14.0)", () => {
  const facts = factsFromQueue(
    {
      items: [
        row("due@x.example", "sent", ago(10)),
        row("due@x.example", "sent", ago(4)),
        row("recent@x.example", "sent", ago(1)),
        row("three@x.example", "sent", ago(20)),
        row("three@x.example", "sent", ago(15)),
        row("three@x.example", "sent", ago(10)),
        row("waiting@x.example", "sent", ago(10)),
        row("waiting@x.example", "queued"),
      ],
      outcomes: [outcome("due@x.example"), outcome("recent@x.example")],
    },
    NOW,
  );

  it("needs 2 business days since their last email, nothing waiting, and never a 4th email", () => {
    expect(weekendNoteVerdict(facts, "due@x.example", NOW)).toEqual({ ok: true, lastSentAt: ago(4) });
    expect(weekendNoteVerdict(facts, "recent@x.example", NOW)).toEqual({ ok: false, reason: "too_soon", from: addBusinessDays(new Date(ago(1)), 2).toISOString() });
    expect(weekendNoteVerdict(facts, "three@x.example", NOW)).toEqual({ ok: false, reason: "max_emails" });
    expect(weekendNoteVerdict(facts, "waiting@x.example", NOW)).toEqual({ ok: false, reason: "pending" });
    expect(weekendNoteVerdict(facts, "nobody@x.example", NOW)).toEqual({ ok: false, reason: "not_emailed" });
    const replied = factsFromQueue({ items: [row("r@x.example", "sent", ago(9))], outcomes: [outcome("r@x.example", "replied")] }, NOW);
    expect(weekendNoteVerdict(replied, "r@x.example", NOW)).toEqual({ ok: false, reason: "replied" });
    expect(weekendNoteVerdict(null, "due@x.example", NOW)).toEqual({ ok: false, reason: "not_checked" });
  });

  it("routes a weekend-note list and labels who waits", () => {
    const list = { id: "W", name: "Weekend", weekendNote: true } as ContactList;
    const c = (email: string, id: string) => ({ list, contact: { id, email, emailRaw: email, warnings: [], info: [], row: 2, selected: true, company: "X", ready: { subject: "Have a good weekend", body: "Hi,\n\nEnjoy the weekend.\n\nBest," } } as Contact });
    const routed = routeContacts({ contacts: [c("due@x.example", "a"), c("recent@x.example", "b")], overrides: {}, records: {}, queued: new Set(), useTemplate: new Set(), now: NOW, followUps: facts }).flatMap((r) => r.contacts);
    expect(routed[0]).toMatchObject({ route: { kind: "template", reason: "ready" }, weekendNote: { lastSentAt: ago(4) } });
    expect(routed[0]!.followUp).toBeUndefined();
    const r = routed[1]!.route;
    expect(r.kind === "left_out" && leftOutLabel(r, NOW)).toBe("Weekend note from 10 Dec");
  });

  async function seed(version?: string): Promise<string> {
    await saveNewList({ name: "W", fileName: "w.csv", rejected: 0, contacts: [{ email: "due@x.example", emailRaw: "due@x.example", warnings: [], info: [], row: 2, firstName: "Al", company: "X" }] });
    const { list, contact } = (await loadAllContacts())[0]!;
    const b = newBatch(
      [
        {
          listId: list.id,
          contactId: contact.id,
          email: contact.email,
          fields: { firstName: "Al", company: "X" },
          company: { key: "x", name: "X", domain: null },
          route: { kind: "template" as const, reason: "ready" as const },
          ready: { subject: "Have a good weekend", body: "Hi {first_name},\n\nEnjoy the weekend.\n\nBest regards," },
          weekendNote: { lastSentAt: ago(4) },
        },
      ],
      null,
      NOW,
    );
    await saveBatch(b, NOW);
    await setCurrentBatch(b.id);
    fakeTransport([{ ok: true, data: status(version ? { version } : {}) }]);
    await connectSender({ code: CODE });
    return b.id;
  }

  it("queues it with the weekend window after checking again", async () => {
    const id = await seed("1.14.0");
    const t = fakeTransport([{ ok: true, data: { items: [row("due@x.example", "sent", ago(4))], outcomes: [] } }, { ok: true, data: { added: 1, duplicates: [], rejected: [] } }]);
    expect(await approveAndQueue(id, "Jane Doe", [], NOW)).toEqual({ ok: true, added: 1, duplicates: 0, rejected: [] });
    const items = (t.calls[1]!.body as { payload: { items: { window?: string; subject: string }[] } }).payload.items;
    expect(items).toMatchObject([{ window: "weekend", subject: "Have a good weekend" }]);
    expect((await loadBatch(id))!.drafts[0]).toMatchObject({ state: "queued", weekendNote: { lastSentAt: ago(4) } });
  });

  it("is refused for an older sender, which would send it on a weekday", async () => {
    const id = await seed("1.13.0");
    const t = fakeTransport([]);
    expect(await approveAndQueue(id, "Jane Doe", [], NOW)).toMatchObject({ ok: false, error: { kind: "blocked", message: "Update your sender to 1.14.0 to send weekend notes (Settings → Sender)." } });
    expect(t.calls).toEqual([]);
  });
});
