import { beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { loadFirstEmailLinks, loadFirstEmailSignature, saveFirstEmailLinks } from "@/utils/profileStore";
import { newBatch, templateSubjects } from "@/utils/draftStore";

beforeEach(() => fakeBrowser.reset());

describe("Include links in first emails", () => {
  it("is on by default; off strips the signature's links for first emails", async () => {
    const prefs = { signature: "Jane Doe\nhttps://linkedin.com/in/jane" };
    expect(await loadFirstEmailLinks()).toBe(true);
    expect(await loadFirstEmailSignature(prefs)).toBe("Jane Doe\nhttps://linkedin.com/in/jane");
    await saveFirstEmailLinks(false);
    expect(await loadFirstEmailSignature(prefs)).toBe("Jane Doe");
  });
});

describe("subject rotation", () => {
  it("uses your subjects in turn so no two emails share one", () => {
    const template = { subject: "Backend work at {company}", subjects: ["A note for {company}", "{company} and streaming"], body: "Hi {first_name},\n\n{personal_line}\n\nBest regards,", fallbacks: {}, savedAt: "" };
    expect(templateSubjects(template)).toHaveLength(3);
    const contacts = ["Acme", "Beta", "Gamma", "Acme"].map((company, i) => ({
      listId: "l",
      contactId: `c${i}`,
      email: `p${i}@${company.toLowerCase()}.io`,
      fields: { firstName: `P${i}`, company },
      company: { key: company, name: company, domain: `${company.toLowerCase()}.io` },
      route: { kind: "template" as const, reason: "none" as const },
    }));
    const subjects = newBatch(contacts, template).drafts.map((d) => d.subject);
    expect(subjects).toEqual(["Backend work at Acme", "A note for Beta", "Gamma and streaming", "A note for Acme"]);
    expect(new Set(subjects).size).toBe(4);
  });
});
