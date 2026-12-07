import { beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { deleteCampaign } from "@/utils/campaign";
import { connectSender } from "@/utils/connection";
import { applySheetResults, loadContacts, saveNewList } from "@/utils/contacts";
import { loadBatch, saveBatch } from "@/utils/draftStore";
import { CODE, fakeTransport } from "./fakeSender";

const contact = (email: string, row: number) => ({ email, emailRaw: email, warnings: [], info: [], row });
const batch = (id: string, campaignId = id) => ({ id, campaignId, createdAt: "", updatedAt: "", queuedAt: "2026-12-07", drafts: [] });

beforeEach(async () => {
  fakeBrowser.reset();
  fakeTransport([]);
  await connectSender({ code: CODE });
});

describe("deleteCampaign (sender 1.6.0)", () => {
  it("removes every local batch of the campaign, also when the Sheet had already lost it", async () => {
    await saveBatch(batch("c1"));
    await saveBatch(batch("b2", "c1"));
    await saveBatch(batch("c2"));
    fakeTransport([{ ok: false, error: "not_found" }]);
    expect(await deleteCampaign("c1", false)).toEqual({ ok: true, data: null });
    expect([await loadBatch("c1"), await loadBatch("b2")]).toEqual([null, null]);
    expect(await loadBatch("c2")).not.toBeNull();
  });

  it("keeps everything here when the sender refuses", async () => {
    await saveBatch(batch("c1"));
    fakeTransport([{ ok: false, error: "sending_now" }]);
    const r = await deleteCampaign("c1", true);
    expect(r).toMatchObject({ ok: false, error: { kind: "sending_now", message: expect.stringMatching(/being sent right now/) } });
    expect(await loadBatch("c1")).not.toBeNull();
  });

  it("applies the Sheet's answer to contacts in every list: flags, clears a forgotten one, keeps an exclusion", async () => {
    const a = await saveNewList({
      name: "A",
      fileName: "a.csv",
      contacts: [contact("ann@x.co", 2), contact("bob@x.co", 3), contact("cy@x.co", 4)],
      rejected: 0,
      sheet: new Map([
        ["bob@x.co", { prior: "sent" as const }],
        ["cy@x.co", { excluded: true as const, prior: "sent" as const }],
      ]),
    });
    const b = await saveNewList({ name: "B", fileName: "b.csv", contacts: [contact("ann@x.co", 2), contact("other@x.co", 3)], rejected: 0 });
    const changed = await applySheetResults(["ANN@x.co", "bob@x.co", "cy@x.co"], [
      { email: "ann@x.co", prior: "sent", at: "2026-12-07" },
      { email: "cy@x.co", excluded: true },
    ]);
    expect(changed).toBe(4);
    const view = async (id: string) => (await loadContacts(id)).map((c) => [c.email, c.sheet ?? null, c.selected]);
    expect(await view(a.id)).toEqual([
      ["ann@x.co", { prior: "sent", at: "2026-12-07" }, false],
      ["bob@x.co", null, false], // forgotten: no longer flagged; still unselected as the user left it
      ["cy@x.co", { excluded: true }, false],
    ]);
    expect(await view(b.id)).toEqual([
      ["ann@x.co", { prior: "sent", at: "2026-12-07" }, false],
      ["other@x.co", null, true],
    ]);
  });
});
