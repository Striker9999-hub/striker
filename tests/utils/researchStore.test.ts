import { beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import type { Fact } from "@/utils/researchSummary";
import {
  addNote,
  clearOverride,
  confirmHeld,
  deleteResearch,
  isStale,
  loadIndex,
  loadOverrides,
  loadResearch,
  removeNote,
  restoreResearch,
  saveFailed,
  saveHeld,
  saveNothing,
  saveOutcome,
  setOverride,
  statusFor,
} from "@/utils/researchStore";

beforeEach(() => fakeBrowser.reset());

const fact = (over: Partial<Fact> = {}): Fact => ({ kind: "product", text: "Builds robots.", quote: "builds robots", url: "https://acme.com/", label: "confirmed", origin: "research", ...over });
const AT = "2026-12-06T12:00:00.000Z";
const outcome = (facts: Fact[]) => ({ key: "acme.com", domain: "acme.com", name: "Acme", facts, pages: [{ url: "https://acme.com/", kind: "home" as const, title: "Acme" }], researchedAt: AT });

describe("statusFor (§8)", () => {
  it.each([
    [[fact(), fact({ kind: "technology", text: "Uses Rust." })], "ready"],
    [[fact()], "thin"],
    [[fact({ label: "inferred" }), fact({ kind: "technology", label: "inferred" })], "thin"],
    [[fact({ kind: "opening" }), fact({ kind: "news" })], "thin"],
    [[fact({ label: "unknown" })], "none"],
    [[fact({ kind: "person", about: "ann@acme.com" })], "none"],
    [[], "none"],
    [[fact(), { kind: "product", text: "Met their CTO.", label: "confirmed", origin: "own" } as Fact], "ready"],
  ] as const)("%# → %s", (facts, status) => expect(statusFor(facts)).toBe(status));
});

describe("saving research", () => {
  it("saves a record and its index entry together", async () => {
    await saveOutcome(outcome([fact(), fact({ kind: "technology", text: "Uses Rust." }), fact({ kind: "opening", label: "unknown", text: "Hiring unknown.", quote: undefined, url: undefined })]));
    expect(await loadIndex()).toEqual({ "acme.com": { name: "Acme", status: "ready", researchedAt: AT, facts: 2 } });
    const rec = await loadResearch("acme.com");
    expect(rec).toMatchObject({ status: "ready", pages: [{ url: "https://acme.com/", kind: "home", title: "Acme" }] });
    expect(rec!.facts).toHaveLength(3);
  });

  it("never stores page text", async () => {
    await saveOutcome({ ...outcome([fact()]), pages: [{ url: "https://acme.com/", kind: "home", title: "Acme", text: "secret page text" } as never] });
    expect(JSON.stringify(await fakeBrowser.storage.local.get(null))).not.toContain("secret page text");
  });

  it("drops research facts without a source when loading", () => {
    const rec = restoreResearch({ key: "a.com", domain: "a.com", name: "A", status: "thin", facts: [fact({ url: undefined }), fact({ url: "http://a.com/" }), fact()], pages: [] });
    expect(rec!.facts).toHaveLength(1);
  });

  it("keeps own notes on refresh and caps facts at 25", async () => {
    await addNote({ key: "acme.com", domain: "acme.com", name: "Acme" }, "  Met their CTO at a meetup. ");
    await saveOutcome(outcome(Array.from({ length: 30 }, (_, i) => fact({ text: `Fact ${i}.` }))));
    const rec = await loadResearch("acme.com");
    expect(rec!.facts).toHaveLength(25);
    expect(rec!.facts[0]).toMatchObject({ origin: "own", text: "Met their CTO at a meetup." });
  });

  it("holds a company, keeping only own notes, and confirms it", async () => {
    await saveOutcome(outcome([fact(), fact({ kind: "technology", text: "Uses Rust." })]));
    await addNote({ key: "acme.com", domain: "acme.com", name: "Acme" }, "My note.");
    await saveHeld({ key: "acme.com", domain: "acme.com", name: "Acme", reason: "redirected", detail: "acme-holdings.com", researchedAt: AT });
    let rec = await loadResearch("acme.com");
    expect(rec).toMatchObject({ status: "held", hold: { reason: "redirected", detail: "acme-holdings.com" } });
    expect(rec!.facts.map((f) => f.origin)).toEqual(["own"]);
    await saveHeld({ key: "beta.io", domain: "beta.io", name: "Beta", reason: "parked", researchedAt: AT });
    expect(await confirmHeld(["acme.com", "beta.io", "missing.com"])).toBe(2);
    rec = await loadResearch("acme.com");
    expect(rec!.userConfirmed).toBe(true);
    expect((await loadIndex())["beta.io"]!.userConfirmed).toBe(true);
  });

  it("records why nothing was found, unless own notes make it usable", async () => {
    await saveNothing({ key: "c.com", domain: "c.com", name: "C", note: "Access not given." });
    expect(await loadResearch("c.com")).toMatchObject({ status: "none", note: "Access not given." });
    await addNote({ key: "c.com", domain: "c.com", name: "C" }, "They sell to hospitals.");
    expect((await loadResearch("c.com"))!.status).toBe("thin");
    expect((await loadResearch("c.com"))!.note).toBeUndefined();
  });

  it("records a failure apart from nothing found, keeping own notes and a confirmed site", async () => {
    await saveHeld({ key: "d.com", domain: "d.com", name: "D", reason: "parked", researchedAt: AT });
    await confirmHeld(["d.com"]);
    await addNote({ key: "d.com", domain: "d.com", name: "D" }, "They sell to hospitals.");
    await saveFailed({ key: "d.com", domain: "d.com", name: "D", note: "Couldn't summarise: Gemini didn't answer in time. Try again.", at: AT });
    const rec = (await loadResearch("d.com"))!;
    expect(rec).toMatchObject({ status: "failed", note: "Couldn't summarise: Gemini didn't answer in time. Try again.", userConfirmed: true, researchedAt: AT });
    expect(rec.facts.map((f) => f.text)).toEqual(["They sell to hospitals."]);
    expect((await loadIndex())["d.com"]!.status).toBe("failed");
    // A note doesn't hide the failure.
    await addNote({ key: "d.com", domain: "d.com", name: "D" }, "Second note.");
    expect((await loadResearch("d.com"))!).toMatchObject({ status: "failed", note: expect.stringContaining("Couldn't summarise") });
    expect(restoreResearch({ ...rec })!.status).toBe("failed");
  });

  it("removes a note and deletes a record", async () => {
    await addNote({ key: "c.com", domain: "c.com", name: "C" }, "One.");
    expect((await removeNote("c.com", "One."))!.facts).toEqual([]);
    await deleteResearch("c.com");
    expect(await loadResearch("c.com")).toBeNull();
    expect(await loadIndex()).toEqual({});
  });

  it("is stale after 30 days", () => {
    expect(isStale({ researchedAt: "2026-11-01T00:00:00Z" }, new Date(AT))).toBe(true);
    expect(isStale({ researchedAt: "2026-11-20T00:00:00Z" }, new Date(AT))).toBe(false);
    expect(isStale({}, new Date(AT))).toBe(false);
  });
});

describe("website overrides", () => {
  it("stores a typed domain or No website, and clears it", async () => {
    await setOverride("name:gamma", "gamma.de");
    await setOverride("beta.io", null);
    await fakeBrowser.storage.local.set({ researchOverrides: { ...(await loadOverrides()), bad: "not a domain" } });
    expect(await loadOverrides()).toEqual({ "name:gamma": "gamma.de", "beta.io": null });
    await clearOverride("beta.io");
    expect(await loadOverrides()).toEqual({ "name:gamma": "gamma.de" });
  });
});
