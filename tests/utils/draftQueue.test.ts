import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { OPT_OUT_LINE, OPT_OUT_OFF } from "@/shared/optout";
import { clampSendSettings } from "@/shared/limits";
import { connectSender } from "@/utils/connection";
import { saveNewList, loadAllContacts } from "@/utils/contacts";
import { approveAndQueue, scheduleText, sendSchedule } from "@/utils/draftQueue";
import { loadBatch, loadCurrentBatch, newBatch, queuedContactIds, saveBatch, setCurrentBatch, type DraftBatch } from "@/utils/draftStore";
import { checkTemplate } from "@/utils/template";
import { CODE, fakeTransport, status } from "./fakeSender";

const NOW = new Date("2026-12-07T10:00:00"); // a Monday, local time
const SIG = "Jane Doe\nhttps://jane.dev";
const settings = clampSendSettings({ dailySends: 10, gapRangeMinutes: [5, 6], sendWindow: { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" } });

beforeEach(() => fakeBrowser.reset());
afterEach(() => fakeTransport([]));

describe("sendSchedule (D14)", () => {
  it("fills days up to the cap on weekdays only, starting now", () => {
    expect(sendSchedule(25, settings, NOW)).toEqual([
      { date: "2026-12-07", count: 10 },
      { date: "2026-12-08", count: 10 },
      { date: "2026-12-09", count: 5 },
    ]);
    // Friday afternoon: the rest goes to Monday.
    expect(sendSchedule(12, settings, new Date("2026-12-11T16:40:00"))).toEqual([
      { date: "2026-12-11", count: 4 },
      { date: "2026-12-14", count: 8 },
    ]);
  });

  it("counts today's sends and emails already queued", () => {
    expect(sendSchedule(5, settings, NOW, { sentToday: 8, alreadyQueued: 1 })).toEqual([
      { date: "2026-12-07", count: 1 },
      { date: "2026-12-08", count: 4 },
    ]);
    expect(scheduleText(sendSchedule(3, settings, NOW))).toBe("About 3 on Mon 7 Dec (estimate; your Sheet decides, in each recipient's time zone).");
  });

  it("starts tomorrow after the window has closed", () => {
    expect(sendSchedule(2, settings, new Date("2026-12-07T18:00:00"))[0]!.date).toBe("2026-12-08");
  });
});

describe("approveAndQueue (D2, D13)", () => {
  const template = (() => {
    const r = checkTemplate({ subject: "Hello {company}", body: "Hi {first_name},\n\nI follow {company}.\n\nBest regards,", fallbacks: {} });
    if (!r.ok) throw new Error("bad");
    return { ...r.template, savedAt: "" };
  })();

  async function seedBatch(): Promise<DraftBatch> {
    await saveNewList({
      name: "L",
      fileName: "l.csv",
      rejected: 0,
      contacts: [
        { email: "ann@acme.example", emailRaw: "ann@acme.example", warnings: [], info: [], row: 2, firstName: "Ann", company: "Acme", timeZone: "Europe/Berlin", timeZoneSource: "time_zone" },
        { email: "bo@beta.example", emailRaw: "bo@beta.example", warnings: [], info: [], row: 3, firstName: "Bo", company: "Beta" },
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
        route: { kind: "template" as const, reason: "no_website" as const },
      })),
      template,
      NOW,
    );
    await saveBatch(b, NOW);
    await setCurrentBatch(b.id);
    return b;
  }

  it("refuses without a sender, and with a blocking flag", async () => {
    const b = await seedBatch();
    expect(await approveAndQueue(b.id, SIG)).toMatchObject({ ok: false, error: { kind: "no_sender" } });
    await saveBatch({ ...b, drafts: b.drafts.map((d, i) => (i === 0 ? { ...d, subject: "Re: hi" } : d)) }, NOW);
    expect(await approveAndQueue(b.id, SIG)).toMatchObject({ ok: false, error: { kind: "blocked" } });
    expect((await loadBatch(b.id))!.approvedAt).toBeUndefined();
  });

  it("uses the opt-out line from Profile, on its own line after the signature (sender 1.7.0)", async () => {
    const b = await seedBatch();
    const MINE = "If now isn't a good time, just reply and I won't write again.";
    const { savePreferences } = await import("@/utils/profileStore");
    await savePreferences({ yourName: "Jane Doe", targetRoles: ["PM"], seniority: "senior", opportunityType: "both", locations: ["DE"], openToRelocation: false, remote: "any", availability: { kind: "now" }, signature: SIG, optOutLine: MINE });
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    const t = fakeTransport([{ ok: true, data: { added: 2, duplicates: [], rejected: [] } }]);
    expect(await approveAndQueue(b.id, SIG, [], NOW)).toMatchObject({ ok: true, added: 2 });
    const items = (t.calls[0]!.body as { payload: { items: Record<string, string>[] } }).payload.items;
    expect(items[0]).toMatchObject({ body: `Hi Ann,\n\nI follow Acme.\n\nBest regards,\n\nJane Doe\nhttps://jane.dev\n\n${MINE}`, optOutLine: MINE });
    expect(items[0]!.body).not.toContain(OPT_OUT_LINE);
  });

  it("sends no line when it's turned off (sender 1.12.0), and refuses early with an older sender", async () => {
    const b = await seedBatch();
    const { savePreferences } = await import("@/utils/profileStore");
    await savePreferences({ yourName: "Jane Doe", targetRoles: ["PM"], seniority: "senior", opportunityType: "both", locations: ["DE"], openToRelocation: false, remote: "any", availability: { kind: "now" }, signature: SIG, optOutLine: OPT_OUT_LINE, optOutOff: true });
    fakeTransport([{ ok: true, data: status({ version: "1.11.0" }) }]);
    await connectSender({ code: CODE });
    expect(await approveAndQueue(b.id, SIG, [], NOW)).toMatchObject({ ok: false, error: { kind: "blocked", message: expect.stringMatching(/Update your sender to 1\.12\.0/) } });
    fakeTransport([{ ok: true, data: status({ version: "1.12.0" }) }]);
    await connectSender({ code: CODE });
    const t = fakeTransport([{ ok: true, data: { added: 2, duplicates: [], rejected: [] } }]);
    expect(await approveAndQueue(b.id, SIG, [], NOW)).toMatchObject({ ok: true, added: 2 });
    const items = (t.calls[0]!.body as { payload: { items: Record<string, string>[] } }).payload.items;
    expect(items[0]).toMatchObject({ body: "Hi Ann,\n\nI follow Acme.\n\nBest regards,\n\nJane Doe\nhttps://jane.dev", optOutLine: OPT_OUT_OFF });
  });

  it("records approval, queues each email with signature, opt-out and time zone, and closes the batch", async () => {
    const b = await seedBatch();
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    const t = fakeTransport([{ ok: true, data: { added: 1, duplicates: [], rejected: [{ id: b.drafts[1]!.id, reason: "invalid_subject", message: "Bad subject" }] } }]);
    const r = await approveAndQueue(b.id, SIG, [], NOW);
    expect(r).toEqual({ ok: true, added: 1, duplicates: 0, rejected: [{ email: "bo@beta.example", message: "Bad subject" }] });
    const sent = t.calls[0]!.body as { action: string; payload: { batchId: string; approvedAt: string; items: Record<string, string>[] } };
    expect(sent.action).toBe("addToQueue");
    expect(sent.payload.batchId).toBe(b.id);
    expect(sent.payload.approvedAt).toBe(NOW.toISOString());
    expect(sent.payload.items[0]).toEqual({
      id: b.drafts[0]!.id,
      campaignId: b.campaignId,
      to: "ann@acme.example",
      subject: "Hello Acme",
      body: `Hi Ann,\n\nI follow Acme.\n\nBest regards,\n\nJane Doe\nhttps://jane.dev\n\n${OPT_OUT_LINE}`,
      optOutLine: OPT_OUT_LINE, // sender 1.7.0: the Profile line (the default here)
      recipientTimeZone: "Europe/Berlin",
      fromName: "Jane Doe", // sender 1.5.0: the signature's first line
    });
    expect(sent.payload.items[1]!.recipientTimeZone).toBeUndefined();
    const saved = (await loadBatch(b.id))!;
    expect(saved).toMatchObject({ approvedAt: NOW.toISOString(), queuedAt: NOW.toISOString() });
    expect(saved.drafts.map((d) => d.state)).toEqual(["queued", "drafted"]);
    expect(saved.drafts[1]!.note).toBe("Your sender refused this email: Bad subject");
    expect(await loadCurrentBatch()).toBeNull();
    expect(await queuedContactIds()).toEqual(new Set([b.drafts[0]!.contactId]));
  });

  it("keeps the approval when the sender can't be reached, and queueing again adds nothing twice", async () => {
    const b = await seedBatch();
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    fakeTransport([new TypeError("offline"), new TypeError("offline"), new TypeError("offline")], { probe: false });
    const r = await approveAndQueue(b.id, SIG, [], NOW);
    expect(r).toMatchObject({ ok: false, error: { kind: "offline" } });
    expect((await loadBatch(b.id))!).toMatchObject({ approvedAt: NOW.toISOString() });
    expect((await loadBatch(b.id))!.queuedAt).toBeUndefined();

    fakeTransport([{ ok: true, data: { added: 0, duplicates: b.drafts.map((d) => d.id), rejected: [] } }]);
    expect(await approveAndQueue(b.id, SIG, [], new Date("2026-12-07T11:00:00"))).toEqual({ ok: true, added: 0, duplicates: 2, rejected: [] });
    expect((await loadBatch(b.id))!.drafts.map((d) => d.state)).toEqual(["queued", "queued"]);
    expect((await loadBatch(b.id))!.approvedAt).toBe(NOW.toISOString());
  });
});

describe("approval in review (M9 U5)", () => {
  const d = { id: "1", listId: "L", contactId: "c", email: "a@x.example", fields: {}, company: { key: "x", name: "X", domain: null }, mode: "template" as const, state: "drafted" as const, subject: "Hello", text: "Hi Ann,\n\nBest,", edited: false };

  it("holds only for the exact email approved", async () => {
    const { approveDraft, editDraft, isApproved, skipDraft, includeAgain, unapproveDraft, switchToTemplate } = await import("@/utils/draftStore");
    const a = approveDraft(d);
    expect(isApproved(a)).toBe(true);
    expect(isApproved(editDraft(a, "Hello", "Hi Ann,\n\nBest,"))).toBe(true); // same text
    expect(isApproved(editDraft(a, "Hello there", a.text))).toBe(false);
    expect(isApproved(includeAgain(skipDraft(a), null))).toBe(false);
    expect(isApproved(unapproveDraft(a))).toBe(false);
    expect(isApproved(switchToTemplate({ ...a, mode: "ai" }, null))).toBe(false);
    expect(isApproved(approveDraft({ ...d, state: "pending" }))).toBe(false);
  });

  it("queues only approved emails; a Must fix elsewhere doesn't block them", async () => {
    const { approveMany, loadBatch: load } = await import("@/utils/draftStore");
    await saveNewList({
      name: "L",
      fileName: "l.csv",
      rejected: 0,
      contacts: [
        { email: "ann@acme.example", emailRaw: "ann@acme.example", warnings: [], info: [], row: 2, firstName: "Ann", company: "Acme" },
        { email: "bo@beta.example", emailRaw: "bo@beta.example", warnings: [], info: [], row: 3, firstName: "Bo", company: "Beta" },
      ],
    });
    const all = await loadAllContacts();
    const r0 = checkTemplate({ subject: "Hello {company}", body: "Hi {first_name},\n\nI follow {company}.\n\nBest regards,", fallbacks: {} });
    if (!r0.ok) throw new Error("bad");
    const b = newBatch(
      all.map(({ list, contact }) => ({
        listId: list.id,
        contactId: contact.id,
        email: contact.email,
        fields: { firstName: contact.firstName!, company: contact.company! },
        company: { key: contact.company!.toLowerCase(), name: contact.company!, domain: null },
        route: { kind: "template" as const, reason: "no_website" as const },
      })),
      { ...r0.template, savedAt: "" },
      NOW,
    );
    await saveBatch({ ...b, drafts: b.drafts.map((x, i) => (i === 1 ? { ...x, subject: "Re: hi" } : x)) }, NOW);
    await setCurrentBatch(b.id);
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    expect(await approveAndQueue(b.id, SIG, [], NOW, { onlyApproved: true })).toMatchObject({ ok: false, error: { kind: "nothing", message: "No approved emails to queue." } });
    await approveMany(b.id, [b.drafts[0]!.id], NOW);
    const t = fakeTransport([{ ok: true, data: { added: 1, duplicates: [], rejected: [] } }]);
    expect(await approveAndQueue(b.id, SIG, [], NOW, { onlyApproved: true })).toEqual({ ok: true, added: 1, duplicates: 0, rejected: [] });
    expect((t.calls[0]!.body as { payload: { items: { to: string }[] } }).payload.items.map((i) => i.to)).toEqual(["ann@acme.example"]);
    expect((await load(b.id))!.drafts.map((x) => x.state)).toEqual(["queued", "drafted"]);
  });
});
