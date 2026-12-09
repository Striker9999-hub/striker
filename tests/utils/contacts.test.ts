import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import type { ValidContact } from "@/utils/contactRules";
import {
  type Contact,
  type SheetInfo,
  StorageFullError,
  deleteList,
  KEPT_LIST_NAME,
  listCsvRows,
  oncePerAddress,
  onlyInList,
  renameList,
  listsByEmail,
  loadAllContacts,
  loadContacts,
  loadLists,
  loadRememberedMapping,
  mergeSheetResults,
  recipientTimeZone,
  rememberMapping,
  saveNewList,
  saveImport,
  saveFirstName,
  saveSheetCheck,
  inCampaign,
  setListInCampaign,
  setSelected,
  startCampaignWithList,
  withDefaultZone,
} from "@/utils/contacts";
import { deleteAllLocalData } from "@/utils/settings";

beforeEach(() => fakeBrowser.reset());

const NOW = new Date("2026-12-05T09:00:00Z");

function vc(email: string, row: number, extra: Partial<ValidContact> = {}): ValidContact & { row: number } {
  return { email, emailRaw: email, warnings: [], info: [], row, ...extra };
}

describe("saveNewList / loadContacts", () => {
  it("stores the list and its contacts, selected by default", async () => {
    const list = await saveNewList(
      { name: " Fintech CTOs ", fileName: "ctos.csv", contacts: [vc("a@acme.com", 2, { fullName: "Ann" }), vc("b@beta.io", 4, { warnings: ["no_name"] })], rejected: 1 },
      NOW,
    );
    expect(list).toMatchObject({
      name: "Fintech CTOs",
      fileName: "ctos.csv",
      importedAt: NOW.toISOString(),
      counts: { imported: 2, warned: 1, rejected: 1 },
      sheetCheck: { state: "never", checked: 0 },
    });
    expect(await loadLists()).toEqual([list]);
    const contacts = await loadContacts(list.id);
    expect(contacts.map((c) => [c.email, c.row, c.selected, c.fullName])).toEqual([
      ["a@acme.com", 2, true, "Ann"],
      ["b@beta.io", 4, true, undefined],
    ]);
    expect(new Set(contacts.map((c) => c.id)).size).toBe(2);
    // One key per list, plus the index.
    expect(Object.keys(await browser.storage.local.get(null)).sort()).toEqual(["contactLists", `contacts:${list.id}`]);
  });

  it("starts excluded and already-contacted people unselected (§5.1, D2)", async () => {
    const sheet = new Map<string, SheetInfo>([
      ["x@acme.com", { excluded: true }],
      ["s@acme.com", { prior: "sent", at: "2026-12-01T10:00:00Z" }],
      ["u@acme.com", { prior: "uncertain" }],
    ]);
    const list = await saveNewList(
      { name: "L", fileName: "l.csv", contacts: [vc("x@acme.com", 2), vc("s@acme.com", 3), vc("u@acme.com", 4), vc("ok@acme.com", 5)], rejected: 0, sheet, sheetCheck: { state: "done", checked: 4, at: NOW.toISOString() } },
      NOW,
    );
    const contacts = await loadContacts(list.id);
    expect(contacts.map((c) => [c.email, c.selected, c.sheet])).toEqual([
      ["x@acme.com", false, { excluded: true }],
      ["s@acme.com", false, { prior: "sent", at: "2026-12-01T10:00:00Z" }],
      ["u@acme.com", false, { prior: "uncertain" }],
      ["ok@acme.com", true, undefined],
    ]);
    expect(list.sheetCheck).toEqual({ state: "done", checked: 4, at: NOW.toISOString() });
  });

  it("leaves the previous data intact and explains when storage is full", async () => {
    const first = await saveNewList({ name: "A", fileName: "a.csv", contacts: [vc("a@acme.com", 2)], rejected: 0 }, NOW);
    const set = vi.spyOn(browser.storage.local, "set").mockRejectedValueOnce(new Error("QUOTA_BYTES quota exceeded"));
    await expect(saveNewList({ name: "B", fileName: "b.csv", contacts: [vc("b@acme.com", 2)], rejected: 0 }, NOW)).rejects.toBeInstanceOf(StorageFullError);
    set.mockRestore();
    expect(await loadLists()).toEqual([first]);
    expect(new StorageFullError().message).toMatch(/storage for Striker is full/);
  });

  it("drops malformed stored entries instead of crashing", async () => {
    await browser.storage.local.set({
      contactLists: [{ id: "l1", name: "L", importedAt: "2026-12-01T00:00:00Z", sheetCheck: { state: "bogus" } }, "junk", { id: 3 }],
      "contacts:l1": [
        { id: "c1", row: 2, email: "a@acme.com", selected: true, sheet: { excluded: true, prior: "maybe" } },
        { id: "c2", email: "no-row@acme.com" },
        null,
      ],
    });
    expect(await loadLists()).toEqual([
      { id: "l1", name: "L", fileName: "", importedAt: "2026-12-01T00:00:00Z", counts: { imported: 0, warned: 0, rejected: 0 }, sheetCheck: { state: "never", checked: 0 } },
    ]);
    // Excluded never comes back selected, even from a tampered store.
    expect(await loadContacts("l1")).toEqual([
      { id: "c1", row: 2, email: "a@acme.com", emailRaw: "a@acme.com", warnings: [], info: [], selected: false, sheet: { excluded: true } },
    ]);
  });
});

describe("stored format changes", () => {
  it("reads an old personal_domain warning as the neutral label, and keeps the original cell", async () => {
    await browser.storage.local.set({
      contactLists: [{ id: "l1", name: "L", importedAt: "2026-12-04T00:00:00Z" }],
      "contacts:l1": [
        { id: "c1", row: 2, email: "ann@gmail.com", emailRaw: "Ann@Gmail.com", warnings: ["personal_domain", "no_company"], selected: true },
        { id: "c2", row: 3, email: "bob@acme.com", emailRaw: "Bob@Acme.com", emailCell: "Bob <Bob@Acme.com>", warnings: [], info: ["address_extracted", "bogus"], selected: true },
      ],
    });
    expect((await loadContacts("l1")).map((c) => [c.emailRaw, c.warnings, c.info, c.emailCell])).toEqual([
      ["Ann@Gmail.com", ["no_company"], ["personal_address"], undefined],
      ["Bob@Acme.com", [], ["address_extracted"], "Bob <Bob@Acme.com>"],
    ]);
  });
});

describe("selection, deletion and delete-all", () => {
  it("selects and unselects, but never selects an excluded contact", async () => {
    const list = await saveNewList(
      { name: "L", fileName: "l.csv", contacts: [vc("a@acme.com", 2), vc("x@acme.com", 3)], rejected: 0, sheet: new Map([["x@acme.com", { excluded: true as const }]]) },
      NOW,
    );
    const ids = (await loadContacts(list.id)).map((c) => c.id);
    await setSelected(list.id, ids, false);
    expect((await loadContacts(list.id)).map((c) => c.selected)).toEqual([false, false]);
    await setSelected(list.id, ids, true);
    expect((await loadContacts(list.id)).map((c) => c.selected)).toEqual([true, false]);
  });

  it("starts a campaign with one list: that list in, the others left out with their ticks kept; own ticks kept, defaults when none", async () => {
    const sheet = new Map<string, SheetInfo>([
      ["x@acme.com", { excluded: true }],
      ["p@acme.com", { prior: "sent" }],
    ]);
    const a = await saveNewList({ name: "A", fileName: "a.csv", contacts: [vc("a@acme.com", 2), vc("b@acme.com", 3), vc("x@acme.com", 4), vc("p@acme.com", 5)], rejected: 0, sheet }, NOW);
    const other = await saveNewList({ name: "B", fileName: "b.csv", contacts: [vc("o@beta.io", 2)], rejected: 0 }, NOW);
    const sel = async (id: string) => (await loadContacts(id)).map((c) => c.selected);

    // Nothing ticked in A: the import defaults come back (not excluded, not already contacted).
    await setSelected(a.id, (await loadContacts(a.id)).map((c) => c.id), false);
    expect(await startCampaignWithList(a.id)).toBe(2);
    expect(await sel(a.id)).toEqual([true, true, false, false]);
    // B is left out, but its tick is kept for later.
    expect(await sel(other.id)).toEqual([true]);
    const lists = await loadLists();
    expect(lists.map((l) => [l.name, l.leftOut ?? false])).toEqual([["A", false], ["B", true]]);
    const picked = (await loadAllContacts()).filter(inCampaign).map((x) => x.contact.email);
    expect(picked).toEqual(["a@acme.com", "b@acme.com"]);

    // The user's own ticks in A stay, including an already contacted person they chose; excluded never.
    const [ca, cb, , cp] = await loadContacts(a.id);
    await setSelected(a.id, [cb!.id], false);
    await setSelected(a.id, [cp!.id], true);
    await setSelected(other.id, (await loadContacts(other.id)).map((c) => c.id), true);
    expect(await startCampaignWithList(a.id)).toBe(2);
    expect(await sel(a.id)).toEqual([true, false, false, true]);
    expect(ca).toBeTruthy();
    expect(await sel(other.id)).toEqual([true]);

    // Putting B back in brings its saved tick back.
    await setListInCampaign(other.id, true);
    expect((await loadAllContacts()).filter(inCampaign).map((x) => x.contact.email)).toEqual(["a@acme.com", "p@acme.com", "o@beta.io"]);
    await setListInCampaign(other.id, false);
    expect((await loadLists()).find((l) => l.id === other.id)?.leftOut).toBe(true);
  });

  it("deletes one list and, when asked, its contacts", async () => {
    const a = await saveNewList({ name: "A", fileName: "a.csv", contacts: [vc("a@acme.com", 2)], rejected: 0 }, NOW);
    const b = await saveNewList({ name: "B", fileName: "b.csv", contacts: [vc("b@acme.com", 2)], rejected: 0 }, NOW);
    await deleteList(a.id, { removeOnlyHere: true });
    expect((await loadLists()).map((l) => l.id)).toEqual([b.id]);
    expect(await loadContacts(a.id)).toEqual([]);
    expect(Object.keys(await browser.storage.local.get(null))).not.toContain(`contacts:${a.id}`);
  });

  it("is removed by delete-all (NFR14)", async () => {
    await saveNewList({ name: "A", fileName: "a.csv", contacts: [vc("a@acme.com", 2)], rejected: 0 }, NOW);
    await rememberMapping("email", { email: 0 }, ["Email"]);
    await deleteAllLocalData();
    expect(await browser.storage.local.get(null)).toEqual({});
  });
});

describe("mergeSheetResults", () => {
  const c = (email: string, over: Partial<Contact> = {}): Contact => ({ id: email, row: 2, email, emailRaw: email, warnings: [], info: [], selected: true, ...over });

  it("flags matches, clears addresses checked with nothing on record, and skips unchecked ones", () => {
    const contacts = [c("x@a.com"), c("s@a.com"), c("old@a.com", { sheet: { prior: "queued" }, selected: false }), c("later@a.com", { sheet: { excluded: true }, selected: false })];
    const checked = new Set(["x@a.com", "s@a.com", "old@a.com"]);
    const matches = new Map<string, SheetInfo>([
      ["x@a.com", { excluded: true }],
      ["s@a.com", { prior: "sent", at: "2026-12-01T10:00:00Z" }],
    ]);
    expect(mergeSheetResults(contacts, checked, matches).map((m) => [m.email, m.selected, m.sheet])).toEqual([
      ["x@a.com", false, { excluded: true }],
      ["s@a.com", false, { prior: "sent", at: "2026-12-01T10:00:00Z" }],
      ["old@a.com", false, undefined], // nothing on record now; selection stays as it was
      ["later@a.com", false, { excluded: true }], // not checked this time: untouched
    ]);
  });

  it("keeps the user's choice for a contact already flagged before", () => {
    const contacts = [c("s@a.com", { sheet: { prior: "sent" }, selected: true })];
    const out = mergeSheetResults(contacts, new Set(["s@a.com"]), new Map([["s@a.com", { prior: "sent" as const }]]));
    expect(out[0]!.selected).toBe(true);
  });

  it("always unselects an excluded contact", () => {
    const contacts = [c("s@a.com", { sheet: { prior: "sent" }, selected: true })];
    const out = mergeSheetResults(contacts, new Set(["s@a.com"]), new Map([["s@a.com", { excluded: true as const, prior: "sent" as const }]]));
    expect(out[0]).toMatchObject({ selected: false, sheet: { excluded: true, prior: "sent" } });
  });

  it("saves merged results with the list's check state", async () => {
    const list = await saveNewList({ name: "L", fileName: "l.csv", contacts: [vc("a@acme.com", 2), vc("b@acme.com", 3)], rejected: 0 }, NOW);
    const out = await saveSheetCheck(list.id, new Set(["a@acme.com"]), new Map([["a@acme.com", { prior: "queued" as const }]]), { state: "partial", checked: 1, at: NOW.toISOString() });
    expect(out!.list.sheetCheck).toEqual({ state: "partial", checked: 1, at: NOW.toISOString() });
    expect((await loadLists())[0]!.sheetCheck.state).toBe("partial");
    expect((await loadContacts(list.id)).map((x) => [x.email, x.selected])).toEqual([
      ["a@acme.com", false],
      ["b@acme.com", true],
    ]);
    expect(await saveSheetCheck("missing", new Set(), new Map(), { state: "done", checked: 0 })).toBeNull();
  });
});

describe("cross-list lookups and remembered mappings", () => {
  it("finds other lists holding an address", async () => {
    const a = await saveNewList({ name: "A", fileName: "a.csv", contacts: [vc("a@acme.com", 2), vc("b@acme.com", 3)], rejected: 0 }, NOW);
    const b = await saveNewList({ name: "B", fileName: "b.csv", contacts: [vc("a@acme.com", 2)], rejected: 0 }, NOW);
    const all = await loadAllContacts();
    expect(all).toHaveLength(3);
    const byEmail = listsByEmail(all);
    expect(byEmail.get("a@acme.com")!.map((l) => l.name)).toEqual(["A", "B"]);
    expect(listsByEmail(all, b.id).get("a@acme.com")!.map((l) => l.id)).toEqual([a.id]);
  });

  it("remembers a mapping per header signature", async () => {
    await rememberMapping("company|email", { email: 1, company: 0 }, ["Company", "Email"]);
    expect(await loadRememberedMapping("company|email", ["Company", "Email"])).toEqual({ email: 1, company: 0 });
    expect(await loadRememberedMapping("company|email", ["Email"])).toBeNull(); // no longer fits
    expect(await loadRememberedMapping("other", ["Email"])).toBeNull();
  });
});

describe("time zones (§3.2, §3.4)", () => {
  it("fills in the list default only where the contact has no zone of its own, and stores both", async () => {
    const list = await saveNewList(
      {
        name: "CEOs",
        fileName: "ceos.csv",
        contacts: [vc("a@acme.de", 2, { timeZone: "Europe/Berlin", timeZoneSource: "location", location: "Berlin" }), vc("b@acme.com", 3)],
        rejected: 0,
        defaultTimeZone: "America/New_York",
      },
      NOW,
    );
    expect(list.defaultTimeZone).toBe("America/New_York");
    expect((await loadLists())[0]!.defaultTimeZone).toBe("America/New_York");
    const contacts = await loadContacts(list.id);
    expect(contacts.map((c) => [c.email, c.timeZone, c.timeZoneSource])).toEqual([
      ["a@acme.de", "Europe/Berlin", "location"],
      ["b@acme.com", "America/New_York", "list_default"],
    ]);
    expect(contacts.map(recipientTimeZone)).toEqual(["Europe/Berlin", "America/New_York"]);
  });

  it("leaves contacts without a zone to the Sheet fallback when no default is chosen", async () => {
    const list = await saveNewList({ name: "L", fileName: "l.csv", contacts: [vc("b@acme.com", 2)], rejected: 0, defaultTimeZone: "Not/AZone" }, NOW);
    expect(list).not.toHaveProperty("defaultTimeZone");
    const [c] = await loadContacts(list.id);
    expect(c).not.toHaveProperty("timeZone");
    expect(recipientTimeZone(c!)).toBeUndefined();
    expect(withDefaultZone(c!, undefined)).toBe(c);
  });

  it("drops invalid stored zones instead of passing them to the sender", async () => {
    await browser.storage.local.set({
      contactLists: [{ id: "l1", name: "L", importedAt: "2026-12-05T00:00:00Z", defaultTimeZone: "Mars/Olympus" }],
      "contacts:l1": [
        { id: "c1", row: 2, email: "a@x.com", timeZone: "Mars/Olympus", timeZoneSource: "location", selected: true },
        { id: "c2", row: 3, email: "b@x.com", timeZone: "Europe/Paris", timeZoneSource: "bogus", selected: true },
        { id: "c3", row: 4, email: "c@x.com", timeZone: "europe/paris", timeZoneSource: "time_zone", timeZoneIssue: { reason: "several_zones", place: "Texas" }, selected: true },
      ],
    });
    expect((await loadLists())[0]).not.toHaveProperty("defaultTimeZone");
    expect((await loadContacts("l1")).map((c) => [c.timeZone, c.timeZoneSource, c.timeZoneIssue])).toEqual([
      [undefined, undefined, undefined],
      [undefined, undefined, undefined],
      ["Europe/Paris", "time_zone", { ok: false, reason: "several_zones", place: "Texas" }],
    ]);
  });
});

describe("saveImport (re-import, 10 Dec 2026)", () => {
  it("the new list gets every row; a stored contact is updated in its old list too, keeping its id, tick and Sheet result", async () => {
    const old = await saveNewList({ name: "October", fileName: "oct.csv", contacts: [vc("ann@callback.io", 2, { company: "luxoft" }), vc("bo@keep.io", 3)], rejected: 0 }, NOW);
    const [ann] = await loadContacts(old.id);
    await setSelected(old.id, [ann!.id], false);
    const r = await saveImport({ name: "December", fileName: "dec.csv", contacts: [vc("ann@callback.io", 2, { firstName: "Ann", company: "Callback" }), vc("new@zeta.io", 3)], rejected: 0 }, NOW);
    expect(r).toMatchObject({ added: 1, updated: 1 });
    const now = await loadContacts(r.list.id);
    expect(now.map((c) => c.email)).toEqual(["ann@callback.io", "new@zeta.io"]);
    expect(r.list.counts.imported).toBe(2);
    expect(now[0]).toMatchObject({ firstName: "Ann", company: "Callback", selected: false });
    const stillOld = await loadContacts(old.id);
    expect(stillOld.map((c) => c.email)).toEqual(["ann@callback.io", "bo@keep.io"]);
    expect(stillOld[0]).toMatchObject({ id: ann!.id, firstName: "Ann", company: "Callback", selected: false });
    expect(r.moved).toEqual([expect.objectContaining({ from: { listId: old.id, contactId: ann!.id }, to: { listId: old.id, contactId: ann!.id } })]);
  });

  it("never removes a list, even when every contact came again (a 4-row file makes a list of 4)", async () => {
    await saveNewList({ name: "October", fileName: "oct.csv", contacts: [vc("a@x.io", 2), vc("b@x.io", 3), vc("c@x.io", 4)], rejected: 0 }, NOW);
    const r = await saveImport({ name: "Test", fileName: "test.csv", contacts: [vc("a@x.io", 2), vc("b@x.io", 3), vc("c@x.io", 4), vc("d@x.io", 5)], rejected: 0 }, NOW);
    expect((await loadLists()).map((l) => [l.name, l.counts.imported])).toEqual([
      ["October", 3],
      ["Test", 4],
    ]);
    expect(await loadContacts(r.list.id)).toHaveLength(4);
  });

  it("a campaign picks each address once, even when it is in two ticked lists", async () => {
    await saveNewList({ name: "A", fileName: "a.csv", contacts: [vc("a@x.io", 2)], rejected: 0 }, NOW);
    await saveImport({ name: "B", fileName: "b.csv", contacts: [vc("a@x.io", 2), vc("b@x.io", 3)], rejected: 0 }, NOW);
    expect(oncePerAddress((await loadAllContacts()).filter(inCampaign)).map((x) => [x.list.name, x.contact.email])).toEqual([
      ["A", "a@x.io"],
      ["B", "b@x.io"],
    ]);
  });
});

describe("list actions", () => {
  it("rename, export and delete; delete keeps or removes contacts only in that list and never touches others", async () => {
    const a = await saveNewList({ name: "A", fileName: "a.csv", contacts: [vc("shared@x.io", 2), vc("only@x.io", 3, { firstName: "Only", company: "=cmd" })], rejected: 0 }, NOW);
    await saveNewList({ name: "B", fileName: "b.csv", contacts: [vc("shared@x.io", 2)], rejected: 0 }, NOW);
    expect((await renameList(a.id, "  Renamed   list "))!.name).toBe("Renamed list");
    expect(await renameList(a.id, "   ")).toBeNull();
    const rows = listCsvRows(await loadContacts(a.id));
    expect(rows[0]).toEqual(["Email", "First name", "Last name", "Company", "Job title", "Location", "Time zone"]);
    expect(rows[2]!.slice(0, 4)).toEqual(["only@x.io", "Only", "", "=cmd"]);
    expect(await onlyInList(a.id)).toBe(1);
    expect(await deleteList(a.id)).toEqual({ removed: 0, kept: 1 });
    expect((await loadLists()).map((l) => [l.name, l.counts.imported])).toEqual([
      ["B", 1],
      [KEPT_LIST_NAME, 1],
    ]);
    const c = await saveNewList({ name: "C", fileName: "c.csv", contacts: [vc("gone@x.io", 2)], rejected: 0 }, NOW);
    expect(await deleteList(c.id, { removeOnlyHere: true })).toEqual({ removed: 1, kept: 0 });
    expect((await loadAllContacts()).map((x) => x.contact.email).sort()).toEqual(["only@x.io", "shared@x.io"]);
  });
});

describe("saveFirstName", () => {
  it("saves a typed first name on the contact and drops the no-name warning", async () => {
    const l = await saveNewList({ name: "A", fileName: "a.csv", contacts: [vc("x@y.io", 2, { warnings: ["no_name"] })], rejected: 0 }, NOW);
    const [c] = await loadContacts(l.id);
    expect(await saveFirstName(l.id, c!.id, "  Maria ")).toBe(true);
    expect((await loadContacts(l.id))[0]).toMatchObject({ firstName: "Maria", warnings: [] });
    expect(await saveFirstName(l.id, c!.id, " ")).toBe(false);
  });
});
