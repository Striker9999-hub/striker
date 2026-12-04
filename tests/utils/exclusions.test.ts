import { beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { connectSender } from "@/utils/connection";
import { loadContacts, saveNewList } from "@/utils/contacts";
import { addDoNotContact, exclusionValue } from "@/utils/exclusions";
import { CODE, fakeTransport } from "./fakeSender";

beforeEach(() => {
  fakeBrowser.reset();
  fakeTransport([]);
});

describe("exclusionValue", () => {
  it("accepts a full address or @domain, normalised like the sender", () => {
    expect(exclusionValue("  Bob@Acme.com ")).toBe("bob@acme.com");
    expect(exclusionValue(" @Acme.CO.uk")).toBe("@acme.co.uk");
    for (const bad of ["acme.com", "@acme", "bob@", "Bob <bob@acme.com>", ""]) expect(exclusionValue(bad)).toBeNull();
  });
});

describe("addDoNotContact", () => {
  const c = (email: string, row: number) => ({ email, emailRaw: email, warnings: [], info: [], row });

  it("refuses an invalid entry without any request", async () => {
    const t = fakeTransport([]);
    expect(await addDoNotContact("acme.com")).toMatchObject({ ok: false, error: { kind: "invalid_exclusion" } });
    expect(t.calls).toHaveLength(0);
  });

  it("needs a connected sender", async () => {
    expect(await addDoNotContact("bob@acme.com")).toEqual({ ok: false, notConnected: true });
  });

  it("adds it in the Sheet, then excludes matching contacts in every list", async () => {
    const a = await saveNewList({ name: "A", fileName: "a.csv", contacts: [c("ann@acme.com", 2), c("bob@beta.io", 3)], rejected: 0 });
    const b = await saveNewList({ name: "B", fileName: "b.csv", contacts: [c("cy@acme.com", 2)], rejected: 0 });
    await connectSender({ code: CODE });
    const t = fakeTransport([{ ok: true, data: { value: "@acme.com", skipped: 2 } }]);
    expect(await addDoNotContact(" @ACME.com ")).toEqual({ ok: true, data: { value: "@acme.com", skipped: 2, marked: 2 } });
    expect(t.calls.map((x) => [x.body!.action, x.body!.payload])).toEqual([["addExclusion", { value: "@acme.com" }]]);
    expect((await loadContacts(a.id)).map((x) => [x.email, x.selected, x.sheet])).toEqual([
      ["ann@acme.com", false, { excluded: true }],
      ["bob@beta.io", true, undefined],
    ]);
    expect((await loadContacts(b.id))[0]).toMatchObject({ selected: false, sheet: { excluded: true } });
  });

  it("changes nothing locally when the sender refuses", async () => {
    const a = await saveNewList({ name: "A", fileName: "a.csv", contacts: [c("ann@acme.com", 2)], rejected: 0 });
    await connectSender({ code: CODE });
    fakeTransport([{ ok: false, error: "invalid_exclusion" }]);
    expect(await addDoNotContact("ann@acme.com")).toMatchObject({ ok: false, error: { kind: "invalid_exclusion" } });
    expect((await loadContacts(a.id))[0]!.selected).toBe(true);
  });
});
