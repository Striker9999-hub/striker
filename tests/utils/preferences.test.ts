import { describe, expect, it } from "vitest";
import {
  availabilityText,
  cleanLink,
  linksInText,
  restorePreferences,
  signatureProblems,
  splitList,
  optOutLineOf,
  toForm,
  validatePreferences,
  type PreferencesForm,
} from "@/utils/preferences";
import { DEFAULT_OPT_OUT_LINE, OPT_OUT_OFF } from "@/shared/optout";

const TODAY = new Date("2026-12-06T12:00:00Z");

const FORM: PreferencesForm = {
  yourName: "Jane Doe",
  targetRoles: "Product Manager\nProduct Owner, product manager",
  seniority: "senior",
  opportunityType: "both",
  locations: "Germany; EU",
  openToRelocation: true,
  remote: "hybrid",
  availabilityKind: "notice",
  availableFrom: "",
  noticeWeeks: "4",
  portfolioUrl: "jane.dev/work?utm_source=cv&tab=1",
  resumeUrl: "",
  signature: "Jane Doe\nProduct Manager · https://jane.dev\n",
  optOutLine: "  If the timing isn't right,  just let me know and I'll hold off for now. ",
  optOutOn: true,
};

describe("cleanLink", () => {
  it("adds https, removes tracking and keeps the rest", () => {
    expect(cleanLink("jane.dev/work?utm_source=cv&tab=1&fbclid=x")).toEqual({ ok: true, url: "https://jane.dev/work?tab=1", removedTracking: ["utm_source", "fbclid"] });
    expect(cleanLink("https://github.com/jane")).toEqual({ ok: true, url: "https://github.com/jane", removedTracking: [] });
    expect(cleanLink("https://jane.dev")).toEqual({ ok: true, url: "https://jane.dev", removedTracking: [] });
  });

  it.each([
    ["http://jane.dev", "Use an https:// link."],
    ["ftp://jane.dev", "Use an https:// link."],
    ["https://bit.ly/abc", /shorteners/],
    ["https://www.tinyurl.com/x", /shorteners/],
    ["https://user:pw@jane.dev", /user name or password/],
    ["localhost", "That isn't a valid link."],
    ["", "Enter a link."],
  ])("%j is refused", (input, message) => {
    const r = cleanLink(input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(message);
  });
});

describe("signature", () => {
  it("finds links in text, not email addresses", () => {
    expect(linksInText("Jane · jane@doe.com · https://jane.dev, linkedin.com/in/jane.")).toEqual(["https://jane.dev", "linkedin.com/in/jane"]);
  });

  it("needs your name, few lines, at most one https link, no shorteners", () => {
    expect(signatureProblems("Jane Doe\nhttps://jane.dev", "Jane Doe")).toEqual([]);
    expect(signatureProblems("José Núñez", "Jose Nunez")).toEqual([]);
    expect(signatureProblems("", "Jane")).toEqual(["Add a signature with your name."]);
    expect(signatureProblems("J. D.", "Jane Doe")).toEqual(["The signature must contain your name, so recipients know who is writing."]);
    expect(signatureProblems("Jane\nhttps://a.dev\nhttps://b.dev", "Jane")).toEqual(["Use at most 1 link in the signature (emails have at most 2)."]);
    expect(signatureProblems("Jane\nhttp://a.dev", "Jane")).toEqual(["Use https for http://a.dev."]);
    expect(signatureProblems("Jane\nbit.ly/x", "Jane")[0]).toMatch(/shorteners/);
    expect(signatureProblems("Jane\n1\n2\n3\n4\n5\n6", "Jane")).toEqual(["Keep the signature to 6 lines."]);
  });
});

describe("validatePreferences", () => {
  it("accepts a complete form, de-duplicating lists and noting removed tracking", () => {
    const r = validatePreferences(FORM, TODAY);
    expect(r).toEqual({
      ok: true,
      preferences: {
        yourName: "Jane Doe",
        targetRoles: ["Product Manager", "Product Owner"],
        seniority: "senior",
        opportunityType: "both",
        locations: ["Germany", "EU"],
        openToRelocation: true,
        remote: "hybrid",
        availability: { kind: "notice", weeks: 4 },
        portfolioUrl: "https://jane.dev/work?tab=1",
        signature: "Jane Doe\nProduct Manager · https://jane.dev",
        optOutLine: "If the timing isn't right, just let me know and I'll hold off for now.",
      },
      notes: ["Portfolio link: removed tracking (utm_source)."],
    });
  });

  it("reports each problem by field", () => {
    const r = validatePreferences(
      { ...FORM, yourName: " ", targetRoles: "a,b,c,d,e,f", seniority: "ceo", locations: "", availabilityKind: "from", availableFrom: "2026-12-01", resumeUrl: "https://bit.ly/x", signature: "Jane" },
      TODAY,
    );
    if (r.ok) throw new Error("should fail");
    expect(Object.keys(r.errors).sort()).toEqual(["availableFrom", "resumeUrl", "seniority", "targetRoles", "yourName"]);
    expect(validatePreferences({ ...FORM, availabilityKind: "notice", noticeWeeks: "30" }, TODAY)).toMatchObject({ ok: false, errors: { noticeWeeks: "Enter 1 to 26 weeks." } });
    expect(validatePreferences({ ...FORM, signature: "Someone else" }, TODAY)).toMatchObject({ ok: false, errors: { signature: expect.stringMatching(/your name/) } });
  });

  it("leaves what you're looking for optional: no roles, seniority or locations means not given", () => {
    const r = validatePreferences({ ...FORM, targetRoles: "", seniority: "", locations: "" }, TODAY);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.preferences.targetRoles).toEqual([]);
    expect(r.preferences.locations).toEqual([]);
    expect("seniority" in r.preferences).toBe(false);
    const saved = { ...r.preferences, savedAt: "2026-12-09T12:00:00.000Z" };
    expect(restorePreferences(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  });

  it("accepts a future start date and 'now'", () => {
    expect(validatePreferences({ ...FORM, availabilityKind: "from", availableFrom: "2027-01-15" }, TODAY)).toMatchObject({ ok: true, preferences: { availability: { kind: "from", date: "2027-01-15" } } });
    expect(validatePreferences({ ...FORM, availabilityKind: "now" }, TODAY)).toMatchObject({ ok: true, preferences: { availability: { kind: "now" } } });
  });
});

describe("the opt-out line switch (sender 1.12.0)", () => {
  it("is on by default; turned off it keeps the line for later and queues OPT_OUT_OFF", () => {
    expect(toForm(null).optOutOn).toBe(true);
    const on = validatePreferences(FORM, TODAY);
    if (!on.ok) throw new Error("bad");
    expect("optOutOff" in on.preferences).toBe(false);
    expect(optOutLineOf(on.preferences)).toBe("If the timing isn't right, just let me know and I'll hold off for now.");
    const off = validatePreferences({ ...FORM, optOutOn: false, optOutLine: "" }, TODAY);
    if (!off.ok) throw new Error(JSON.stringify(off.errors));
    expect(off.preferences).toMatchObject({ optOutOff: true, optOutLine: DEFAULT_OPT_OUT_LINE });
    expect(optOutLineOf(off.preferences)).toBe(OPT_OUT_OFF);
    const saved = { ...off.preferences, savedAt: "2026-12-09T12:00:00.000Z" };
    expect(restorePreferences(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
    expect(toForm(saved).optOutOn).toBe(false);
    expect(optOutLineOf(null)).toBe(DEFAULT_OPT_OUT_LINE);
  });

  it("still requires a usable line while it's on", () => {
    expect(validatePreferences({ ...FORM, optOutLine: " " }, TODAY)).toMatchObject({ ok: false, errors: { optOutLine: "Write an opt-out line." } });
  });
});

describe("storage round trip", () => {
  it("restores what was saved, and refuses broken data", () => {
    const r = validatePreferences(FORM, TODAY);
    if (!r.ok) throw new Error("bad");
    const saved = { ...r.preferences, savedAt: "2026-12-06T12:00:00.000Z" };
    expect(restorePreferences(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
    expect(restorePreferences({ ...saved, availability: { kind: "from", date: "2020-01-01" } })).toMatchObject({ availability: { kind: "from", date: "2020-01-01" } });
    expect(restorePreferences({ ...saved, signature: "nobody" })).toBeNull();
    expect(restorePreferences({ ...saved, targetRoles: "x" })).toBeNull();
    expect(restorePreferences(null)).toBeNull();
  });

  it("prefills a new form from the profile name", () => {
    expect(toForm(null, { yourName: "Jane Doe" })).toMatchObject({ yourName: "Jane Doe", signature: "Jane Doe", opportunityType: "both", remote: "any", availabilityKind: "now" });
  });

  it("helpers", () => {
    expect(splitList(" a ,\nA; b ")).toEqual(["a", "b"]);
    expect(availabilityText({ kind: "notice", weeks: 1 })).toBe("Notice period: 1 week");
    expect(availabilityText({ kind: "from", date: "2027-01-15" })).toBe("Available from 2027-01-15");
  });
});

describe("first emails without links (9 Dec 2026)", () => {
  it("removes every link from the signature and drops lines left with only a label", async () => {
    const { signatureWithoutLinks } = await import("@/utils/preferences");
    expect(signatureWithoutLinks("Jane Doe\nSenior Engineer\nLinkedIn: https://linkedin.com/in/jane\njane.dev | Berlin")).toBe("Jane Doe\nSenior Engineer\nBerlin");
    expect(signatureWithoutLinks("Jane Doe")).toBe("Jane Doe");
  });
});
