import { describe, expect, it } from "vitest";
import { selfClaims } from "@/utils/drafting";
import { batchFlags, blockedDrafts, toSend } from "@/utils/draftChecks";
import { acceptTerm, editDraft, includeAgain, researchLater, skipDraft, switchToTemplate, type Draft, type DraftBatch } from "@/utils/draftStore";
import { checkTemplate } from "@/utils/template";

const TEMPLATE = (() => {
  const r = checkTemplate({ subject: "Hello {company}", body: "Hi {first_name},\n\nI follow {company}.\n\nBest,", fallbacks: { first_name: { mode: "text", text: "there" } } });
  if (!r.ok) throw new Error("bad");
  return { ...r.template, savedAt: "" };
})();
let n = 0;
const d = (over: Partial<Draft> = {}): Draft => ({
  id: `d${++n}`,
  listId: "L",
  contactId: `c${n}`,
  email: `x${n}@acme.example`,
  fields: { firstName: `Name${n}`, company: "Acme" },
  company: { key: "acme.example", name: "Acme", domain: "acme.example" },
  mode: "template",
  templateReason: "thin",
  state: "drafted",
  subject: `Subject ${n}`,
  text: `Hi Name${n},\n\nBody ${n}.\n\nBest,`,
  edited: false,
  ...over,
});
const batch = (drafts: Draft[]): DraftBatch => ({ id: "b", campaignId: "b", createdAt: "", updatedAt: "", drafts });

describe("batchFlags", () => {
  it("checks only drafts that would be queued, blocking first", () => {
    const drafts = [d(), d({ subject: "Re: hi", text: "Hi there,\n\nBody.\n\nBest," }), d({ state: "skipped", subject: "" })];
    const flags = batchFlags(batch(drafts), "Jane Doe");
    expect(toSend(batch(drafts)).map((x) => x.id)).toEqual([drafts[0]!.id, drafts[1]!.id]);
    expect(flags.get(drafts[1]!.id)!.map((f) => `${f.severity}:${f.code}`)).toEqual(["block:fake_reply", "warn:wrong_name"]);
    expect(flags.has(drafts[2]!.id)).toBe(false);
    expect(blockedDrafts(flags)).toEqual([drafts[1]!.id]);
  });

  it("warns about identical subjects and bodies across the batch", () => {
    const drafts = Array.from({ length: 4 }, (_, i) => d({ subject: "Same subject", text: `Hi Name${n + i + 1},\n\nSame body.\n\nBest,` }));
    drafts.forEach((x, i) => (x.fields = { firstName: `Name${n - 3 + i}` }));
    const flags = batchFlags(batch(drafts), "Jane");
    expect(flags.get(drafts[0]!.id)!.map((f) => f.code)).toEqual(expect.arrayContaining(["identical"]));
    expect(flags.get(drafts[0]!.id)!.filter((f) => f.code === "identical").map((f) => f.where)).toEqual(["subject", "body"]);
  });
});

describe("review actions", () => {
  it("edits, accepts terms, skips, includes again, switches and leaves for later", () => {
    const ai = d({ mode: "ai", templateReason: undefined, ai: { connections: [], match: { relevance: "", location: "", unknowns: [] }, facts: [], profile: [], flags: [], accepted: [], model: "m" } });
    expect(editDraft(ai, "  New  subject ", "Hi,\r\nX")).toMatchObject({ subject: "New subject", text: "Hi,\nX", edited: true });
    expect(acceptTerm(acceptTerm(ai, "Kafka"), "Kafka").ai!.accepted).toEqual(["Kafka"]);
    const skipped = skipDraft(ai);
    expect(skipped).toMatchObject({ state: "skipped", note: "Skipped by you." });
    expect(includeAgain(skipped, TEMPLATE)).toMatchObject({ state: "drafted" });
    expect(includeAgain({ ...skipped, text: "" }, TEMPLATE).state).toBe("pending");
    const t = switchToTemplate(ai, TEMPLATE);
    expect(t).toMatchObject({ mode: "template", templateReason: "chosen", state: "drafted", subject: "Hello Acme" });
    expect(t.ai).toBeUndefined();
    expect(researchLater(d())).toMatchObject({ state: "research_later" });
    expect(includeAgain(researchLater(d({ fields: {} })), TEMPLATE)).toMatchObject({ state: "skipped", note: expect.stringContaining("No company") });
  });
});

describe("claims about you in the AI personal line (8 Dec 2026, until the Writer gets the profile)", () => {
  it("finds the claims from the bench lines and their variants", () => {
    for (const [t, label] of [
      ["…the frameworks I use daily.", "the frameworks I use"],
      ["I use PyTorch every day.", "I use"],
      ["I've worked with Kafka at scale.", "I work with"],
      ["…which fits my background in cloud infrastructure.", "my background in"],
      ["My experience with Rails makes this relevant.", "my background in"],
      ["I have years of experience shipping APIs.", "I have experience"],
      ["I built a similar pipeline in my current role.", "I built"],
    ] as const) expect(selfClaims(t), t).toContain(label);
    for (const t of ["Your page states GitLab is the intelligent orchestration platform for DevSecOps.", "I read that Hugging Face hosts models and datasets.", "Your users can build agentic commerce experiences."])
      expect(selfClaims(t), t).toEqual([]);
  });

  it("flags a template draft whose AI line makes one, for review (a warning, not a block)", () => {
    const line = "Your site hosts state-of-the-art AI models for PyTorch, the frameworks I use daily.";
    const claimy = d({ personalLine: line, text: `Hi Ann,\n\n${line}\n\nBest,` });
    const plain = d({ personalLine: "I read that Acme ships robots.", text: "Hi Ann,\n\nI read that Acme ships robots.\n\nBest," });
    const flags = batchFlags(batch([claimy, plain]), "Jane");
    expect(flags.get(claimy.id)!.find((f) => f.code === "self_claim")).toMatchObject({ severity: "warn", message: expect.stringContaining("“the frameworks I use”") });
    expect(flags.get(plain.id)!.map((f) => f.code)).not.toContain("self_claim");
    expect(blockedDrafts(flags)).toEqual([]);
  });

  it("stops flagging once you edit the draft", () => {
    const line = "I use Kafka too.";
    const edited = editDraft(d({ personalLine: line, text: `Hi Ann,\n\n${line}\n\nBest,` }), "Subject", `Hi Ann,\n\n${line}\n\nBest,`);
    expect(batchFlags(batch([edited]), "Jane").get(edited.id)!.map((f) => f.code)).not.toContain("self_claim");
  });
});
