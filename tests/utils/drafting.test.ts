import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import type { Draft } from "@/utils/draftStore";
import {
  aiFlags,
  checkLine,
  checkAiSubject,
  cleanMiddle,
  draftContacts,
  draftPersonalLines,
  draftPrompt,
  draftTransport,
  profileItems,
  unsupportedTerms,
  type DraftContext,
} from "@/utils/drafting";
import { loadUsage, saveBudget } from "@/utils/geminiUsage";
import type { Preferences } from "@/utils/preferences";
import type { Profile } from "@/utils/profile";
import type { CompanyResearch } from "@/utils/researchStore";
import type { SampleEmail } from "@/utils/sampleEmail";
import { geminiReply, restoreGemini, TIMEOUT, useFakeGemini } from "../helpers/fakeGemini";

const NOW = new Date("2026-12-06T12:00:00Z");
const KEY = "AIzaTestKey";
const original = { ...draftTransport };

const PROFILE: Profile = {
  name: "Jane Doe",
  headline: "Backend engineer",
  skills: [
    { name: "Python", origin: "own" },
    { name: "Kafka", origin: "own" },
  ],
  experience: [{ title: "Senior Engineer", company: "Luxoft", start: "2021", end: "2024", origin: "own", highlights: [{ text: "Built a RAG platform serving 40 teams", origin: "own" }] }],
  projects: [],
  achievements: [],
  education: [],
};
const PREFS: Preferences = {
  yourName: "Jane Doe",
  targetRoles: ["Backend Engineer"],
  seniority: "senior",
  opportunityType: "speculative",
  locations: ["Berlin"],
  openToRelocation: false,
  remote: "hybrid",
  availability: { kind: "now" },
  portfolioUrl: "https://jane.dev",
  signature: "Jane Doe\nhttps://jane.dev",
  optOutLine: "If the timing isn't right, just let me know and I'll hold off for now.",
  savedAt: "",
};
const SAMPLE: SampleEmail = { text: "Hi Rahul, … secret sample facts about Contoso …", greeting: "Hi {first_name},", closing: "Best regards,", callToAction: "Would you be open to a short chat?", tone: "friendly", exampleSubject: "Your routing talk", savedAt: "" };
const rec = (key: string, facts: CompanyResearch["facts"]): CompanyResearch => ({ key, domain: key, name: key, status: "ready", facts, pages: [], researchedAt: NOW.toISOString() });
const RECORDS = {
  "acme.example": rec("acme.example", [
    { kind: "product", text: "Builds warehouse robots.", quote: "Acme builds warehouse robots.", url: "https://acme.example/", label: "confirmed", origin: "research" },
    { kind: "technology", text: "Streams telemetry through Kafka.", quote: "We stream telemetry through Kafka.", url: "https://acme.example/eng", label: "confirmed", origin: "research" },
    { kind: "person", text: "Ann Lee is mentioned on About.", quote: "Ann Lee leads engineering.", url: "https://acme.example/about", label: "confirmed", origin: "research", about: "ann@acme.example" },
    { kind: "opening", text: "Hiring status unknown: no careers page was found.", label: "unknown", origin: "research" },
  ]),
  "beta.example": rec("beta.example", [{ kind: "opening", text: "Hiring a backend engineer.", quote: "We're hiring a backend engineer.", url: "https://beta.example/jobs", label: "confirmed", origin: "research", publishedAt: "2026-11-30" }]),
};
const CTX: DraftContext = { about: { role: "Senior Engineer", years: 3, achievements: ["Built a RAG platform serving 40 teams on Kafka at Luxoft"] }, prefs: PREFS, sample: { ...SAMPLE, words: 80, paragraphs: 3, avgSentenceWords: 14 }, records: RECORDS, now: NOW };

let n = 0;
const draft = (company: string, over: Partial<Draft> = {}): Draft => ({
  id: `d${++n}`,
  listId: "L",
  contactId: `c${n}`,
  email: `ann${n}@${company}`,
  fields: { firstName: "Ann", lastName: "Lee", company: company.split(".")[0], title: "Engineering Manager" },
  company: { key: company, name: company === "acme.example" ? "Acme" : "Beta", domain: company },
  mode: "ai",
  state: "pending",
  subject: "",
  text: "",
  edited: false,
  ...over,
});
const entry = (id: string, over: object = {}) => ({
  contact_id: id,
  subject: "Kafka telemetry at Acme",
  body: "I noticed you stream telemetry through Kafka. At Luxoft I built a RAG platform serving 40 teams on Kafka.\n\nWould you be open to a short chat?",
  connections: [{ fact_id: "C1f2", profile_ids: ["a1"], why: "Kafka at scale" }],
  relevance: "Leads engineering.",
  location_fit: "unknown",
  unknowns: ["hiring status"],
  ...over,
});

beforeEach(() => {
  fakeBrowser.reset();
  n = 0;
  draftTransport.lastAt = 0;
  draftTransport.sleep = async () => undefined;
  // Usage is counted per Pacific day: keep requests on NOW's day, whatever the real date.
  draftTransport.now = () => NOW;
});
afterEach(() => {
  Object.assign(draftTransport, original);
  restoreGemini();
});

describe("what Gemini gets (§3, D5, D6, R5)", () => {
  it("sends profile ids, facts with ids and labels, the sample's shape and job titles, never names, emails or the sample text", () => {
    const d1 = draft("acme.example");
    const { prompt, facts, items } = draftPrompt([d1], CTX);
    expect(items.map((i) => i.id)).toEqual(["r", "y", "a1"]);
    expect(prompt).toContain("[a1] Achievement: Built a RAG platform serving 40 teams on Kafka at Luxoft");
    expect(prompt).toContain("[C1f2] (technology, confirmed) Streams telemetry through Kafka.");
    expect(prompt).toContain("(opening, unknown) Hiring status unknown");
    expect(prompt).toContain(`${d1.id} at C1; job title: Engineering Manager`);
    expect(prompt).toContain('Call to action in this style: "Would you be open to a short chat?"');
    expect(prompt).toContain("about 80 words");
    expect(prompt).toContain("Paragraphs: 3, separated by a blank line.");
    for (const secret of ["Ann", "Lee", "ann1@", "Rahul", "Contoso", "secret sample"]) expect(prompt).not.toContain(secret);
    // Person mentions name contacts: never sent.
    expect(facts.get("acme.example")!.map((f) => f.kind)).toEqual(["product", "technology", "opening"]);
  });

  it("marks a fresh confirmed opening so a hiring mention is allowed", () => {
    expect(draftPrompt([draft("beta.example")], CTX).prompt).toContain("(opening, confirmed opening, 2026-11-30) Hiring a backend engineer.");
  });
});

describe("checks on AI drafts (§4, D12)", () => {
  const facts = draftPrompt([draft("acme.example")], CTX).facts.get("acme.example")!;
  const ai = { facts, profile: profileItems(PROFILE), connections: [{ factId: "C1f2", profileIds: ["s2"], why: "" }], accepted: [] as string[], allowed: ["Jane Doe", "Acme", "Engineering Manager", "Berlin"], allowedLinks: ["https://jane.dev"] };
  const codes = (text: string, over: Partial<typeof ai> = {}, subject = "Kafka at Acme") => aiFlags({ subject, text: `Hi Ann,\n\n${text}`, ai: { ...ai, ...over } }).map((f) => `${f.code}${f.term ? `:${f.term}` : ""}`);

  it("finds terms and numbers the evidence doesn't have, ignoring sentence starts", () => {
    expect(unsupportedTerms("Your Kafka work. Would AGPL help? I built it at Luxoft for 400 teams.", "Kafka\nLuxoft\n40 teams")).toEqual(["AGPL", "400"]);
    expect(unsupportedTerms("I'm in Berlin on Monday.", "Berlin")).toEqual([]);
  });

  it("blocks unsupported terms until each is accepted", () => {
    expect(codes("I scaled Kubernetes at Luxoft with Kafka.")).toEqual(["unsupported:Kubernetes"]);
    expect(codes("I scaled Kubernetes at Luxoft with Kafka.", { accepted: ["kubernetes"] })).toEqual([]);
    expect(aiFlags({ subject: "x", text: "Hi Ann,\n\nI like Kubernetes.", ai })[0]).toMatchObject({ severity: "block", term: "Kubernetes" });
  });

  it("blocks hiring claims without a fresh confirmed opening, and links that aren't the user's", () => {
    expect(codes("I saw you're hiring backend engineers who know Kafka.")).toEqual(["hiring_claim"]);
    const beta = draftPrompt([draft("beta.example")], CTX).facts.get("beta.example")!;
    expect(codes("I saw you're hiring a backend engineer.", { facts: beta, connections: [{ factId: "C1f1", profileIds: ["s1"], why: "" }] })).toEqual([]);
    expect(codes("See https://evil.example/x and https://jane.dev")).toEqual(["foreign_link"]);
  });

  it("warns about no valid connection, inferred facts and stale research", () => {
    expect(codes("Kafka is great.", { connections: [{ factId: "nope", profileIds: ["s2"], why: "" }] })).toEqual(["no_connection"]);
    const inferred = facts.map((f) => (f.id === "C1f2" ? { ...f, label: "inferred" as const, reason: "from one job ad" } : f));
    expect(codes("Kafka is great.", { facts: inferred })).toEqual(["inferred_fact"]);
    expect(aiFlags({ subject: "Kafka", text: "Hi,\n\nKafka.", staleSince: "2026-10-01T00:00:00Z", ai }).map((f) => f.code)).toEqual(["stale_research"]);
  });

  it("removes greetings, sign-offs, signatures and the opt-out line Gemini adds anyway", () => {
    expect(cleanMiddle("Hi Ann,\n\nMiddle text.\n\nBest regards,\nJane Doe", PREFS)).toBe("Middle text.");
  });
});

describe("draftContacts (§8, D10, D11)", () => {
  it("drafts up to 5 contacts per request, sorted by company, and assembles the email", async () => {
    const ds = [draft("beta.example"), ...Array.from({ length: 5 }, () => draft("acme.example"))];
    const g = useFakeGemini([geminiReply({ drafts: ds.slice(1).map((d) => entry(d.id)) }), geminiReply({ drafts: [entry(ds[0]!.id, { connections: [{ fact_id: "C1f1", profile_ids: ["a1"], why: "" }], subject: "Backend work at Beta", body: "I'd love to help Beta.\n\nWould you be open to a short chat?" })] })]);
    const results: Draft[] = [];
    const out = await draftContacts(KEY, ds, CTX, { onResult: (_, o) => void (o.ok && results.push(o.draft)) });
    expect(out).toMatchObject({ remaining: [], requests: { batch: 2 } });
    expect(g.prompts).toHaveLength(2);
    expect(g.prompts[0]!.match(/ at C1; job title/g)).toHaveLength(5);
    const first = results.find((d) => d.company.key === "acme.example")!;
    expect(first.text).toBe("Hi Ann,\n\nI noticed you stream telemetry through Kafka. At Luxoft I built a RAG platform serving 40 teams on Kafka.\n\nWould you be open to a short chat?\n\nBest regards,");
    expect(first.state).toBe("drafted");
    expect(first.ai!.flags).toEqual([]);
    expect(first.ai!.model).toBe("gemini-9.1-flash");
    expect((await loadUsage(NOW)).byKind.drafting).toBe(2);
  });

  it("falls back to flash-lite after a timeout: halves for a batch, once for a single contact", async () => {
    const ds = [draft("acme.example"), draft("acme.example")];
    const g = useFakeGemini([TIMEOUT, geminiReply({ drafts: [entry(ds[0]!.id)] }), geminiReply({ drafts: [entry(ds[1]!.id)] })], { lite: true });
    const done: string[] = [];
    const out = await draftContacts(KEY, ds, CTX, { onResult: (id, o) => void (o.ok && done.push(id)) });
    expect(done).toEqual([ds[0]!.id, ds[1]!.id]);
    expect(g.models).toEqual(["gemini-9.1-flash", "gemini-9.1-flash-lite", "gemini-9.1-flash-lite"]);
    expect(out.requests).toEqual({ batch: 1, split: 2 });
  });

  it("retries a single contact once on flash-lite after a timeout, then reports it failed", async () => {
    const g = useFakeGemini([TIMEOUT, TIMEOUT], { lite: true });
    const fails: string[] = [];
    await draftContacts(KEY, [draft("acme.example")], CTX, { onResult: (_, o) => void (!o.ok && fails.push(o.kind)) });
    expect(g.models).toEqual(["gemini-9.1-flash", "gemini-9.1-flash-lite"]);
    expect(fails).toEqual(["timeout"]);
  });

  it("stops at the budget and reports a contact Gemini left out", async () => {
    await saveBudget(1);
    const ds = Array.from({ length: 6 }, () => draft("acme.example"));
    useFakeGemini([geminiReply({ drafts: ds.slice(1, 5).map((d) => entry(d.id)) })]);
    const outcomes: [string, boolean][] = [];
    const out = await draftContacts(KEY, ds, CTX, { onResult: (id, o) => void outcomes.push([id, o.ok]) });
    expect(out).toMatchObject({ stopped: "budget", remaining: [ds[5]!.id] });
    expect(outcomes.filter(([, ok]) => !ok).map(([id]) => id)).toEqual([ds[0]!.id]);
  });
});

describe("personal lines (D9)", () => {
  it("drafts a line per template contact from one fact and one About you item, and rewrites a failed line once", async () => {
    const ds = [draft("acme.example", { mode: "template" }), draft("acme.example", { mode: "template" }), draft("acme.example", { mode: "template" })];
    const g = useFakeGemini([
      geminiReply({
        lines: [
          { contact_id: ds[0]!.id, line: "Your warehouse robots are exactly the kind of system I like to work on.", fact_id: "C1f1", profile_id: "none" },
          { contact_id: ds[1]!.id, line: "Your Kubernetes platform is impressive.", fact_id: "C1f1", profile_id: "none" },
          { contact_id: ds[2]!.id, line: "Your robots matter to me because I have 10 years of robotics work.", fact_id: "C1f1", profile_id: "y" },
        ],
      }),
      geminiReply({
        lines: [
          { contact_id: ds[0]!.id, line: "Your telemetry runs on Kafka, and I built a RAG platform on Kafka at Luxoft.", fact_id: "C1f2", profile_id: "a1" },
          { contact_id: ds[1]!.id, line: "Your telemetry runs on Kafka; I built a RAG platform serving 40 teams on Kafka at Luxoft.", fact_id: "C1f2", profile_id: "a1" },
          { contact_id: ds[2]!.id, line: "Your robots matter to me because I spent 10 years on them.", fact_id: "C1f1", profile_id: "y" },
        ],
      }),
    ]);
    const out: [string, string][] = [];
    const about: (string | undefined)[] = [];
    await draftPersonalLines(KEY, ds, CTX, {
      onResult: (id, o) => {
        out.push([id, o.ok ? o.line : o.message]);
        if (o.ok) about.push(o.aboutText);
      },
    });
    expect(out).toEqual([
      [ds[0]!.id, "Your telemetry runs on Kafka, and I built a RAG platform on Kafka at Luxoft."],
      [ds[1]!.id, "Your telemetry runs on Kafka; I built a RAG platform serving 40 teams on Kafka at Luxoft."],
      [ds[2]!.id, "Dropped after one rewrite: It mentioned 10, which neither the fact nor About you says."],
    ]);
    expect(about).toEqual(["Achievement: Built a RAG platform serving 40 teams on Kafka at Luxoft", "Achievement: Built a RAG platform serving 40 teams on Kafka at Luxoft"]);
    // The line writer gets About you, the style and the banned phrases; the rewrite says what failed.
    expect(g.systems[0]).toContain("links exactly one checked company fact to exactly one fact about the sender");
    expect(g.systems[0]).toContain("'reach out'");
    expect(g.prompts[0]).toContain("[a1] Achievement: Built a RAG platform serving 40 teams on Kafka at Luxoft");
    expect(g.prompts[1]).toMatch(/REWRITE: these lines failed the check/);
    expect(g.prompts[1]).toContain("It mentioned Kubernetes");
    // A line about the company alone doesn't link to you (draft quality fixes).
    expect(g.prompts[1]).toContain("It didn't link the company fact to anything about you.");
  });

  it("tells the line writer to link to you and gives it the sentences around the line", async () => {
    const ds = [draft("acme.example", { mode: "template" })];
    const g = useFakeGemini([geminiReply({ lines: [{ contact_id: ds[0]!.id, line: "Your telemetry runs on Kafka; I built a RAG platform on Kafka at Luxoft.", fact_id: "C1f2", profile_id: "a1" }] })]);
    await draftPersonalLines(KEY, ds, CTX, { onResult: () => {}, around: new Map([[ds[0]!.id, { before: "I'm a backend engineer.", after: "I've attached nothing." }]]) });
    expect(g.systems[0]).toContain("A line about the company alone is not allowed.");
    expect(g.systems[0]).toContain("continue naturally from the sentence before it");
    expect(g.prompts[0]).toContain(`AROUND THE LINE (contact id: the sentence before | the sentence after)\n${ds[0]!.id}: before: "I'm a backend engineer." | after: "I've attached nothing."`);
  });

  it("keeps a checked AI subject per contact, even when the line is dropped, and refuses a bad one", async () => {
    const ds = [draft("acme.example", { mode: "template" }), draft("acme.example", { mode: "template" })];
    useFakeGemini([
      geminiReply({
        lines: [
          { contact_id: ds[0]!.id, line: "Your telemetry runs through Kafka; I built a RAG platform serving 40 teams on Kafka.", fact_id: "C1f2", profile_id: "a1", subject: "Kafka telemetry and streaming work" },
          { contact_id: ds[1]!.id, line: "Your Kubernetes platform is great.", fact_id: "C1f1", profile_id: "none", subject: "Quick question about Kafka!" },
        ],
      }),
      geminiReply({ lines: [{ contact_id: ds[1]!.id, line: "Your Kubernetes platform is great.", fact_id: "C1f1", profile_id: "none", subject: "Your warehouse robots and telemetry" }] }),
    ]);
    const out: [boolean, string | undefined][] = [];
    await draftPersonalLines(KEY, ds, CTX, { onResult: (_id, o) => void out.push([o.ok, o.subject]) });
    expect(out).toEqual([
      [true, "Kafka telemetry and streaming work"],
      [false, "Your warehouse robots and telemetry"],
    ]);
  });

  it("checks AI subjects: 3–7 words, sentence case, honest, no tricks", () => {
    const fact = { id: "C1f2", kind: "technology" as const, text: "Streams telemetry through Kafka.", label: "confirmed" as const, origin: "research" as const };
    expect(checkAiSubject("Kafka telemetry at Acme", fact, "Acme")).toBeNull();
    expect(checkAiSubject("Kafka", fact, "Acme")).toMatch(/3 to 7 words/);
    expect(checkAiSubject("Re: Kafka telemetry at Acme", fact, "Acme")).toMatch(/reply or forward/);
    expect(checkAiSubject("Quick question about your Kafka", fact, "Acme")).toMatch(/quick question/);
    expect(checkAiSubject("Kafka telemetry at Acme!", fact, "Acme")).toMatch(/exclamation/);
    expect(checkAiSubject("Kafka telemetry at Acme 🚀", fact, "Acme")).toMatch(/emoji/);
    expect(checkAiSubject("URGENT Kafka telemetry at Acme", fact, "Acme")).toMatch(/capitals|clickbait/);
    expect(checkAiSubject("Last chance on Kafka telemetry", fact, "Acme")).toMatch(/clickbait/);
    expect(checkAiSubject("Kafka Telemetry Platform Streams Engineering Work", fact, "Acme")).toMatch(/sentence case/);
    expect(checkAiSubject("Kafka telemetry at Acme and Google", fact, "Acme")).toMatch(/Google/);
    expect(checkAiSubject("Leveraging Kafka telemetry at Acme", fact, "Acme")).toMatch(/banned phrase/);
  });

  it("checks claims about the sender against About you only", () => {
    const fact = { id: "C1f2", kind: "technology" as const, text: "Streams telemetry through Kafka.", label: "confirmed" as const, origin: "research" as const };
    const items = [
      { id: "r", text: "Role: Senior Engineer" },
      { id: "y", text: "Years of experience: 3" },
      { id: "a1", text: "Achievement: Built a RAG platform serving 40 teams on Kafka at Luxoft" },
    ];
    expect(checkLine("Your telemetry runs on Kafka; I built a RAG platform on Kafka for 40 teams.", fact, "Acme", items, "a1")).toBeNull();
    expect(checkLine("Your telemetry runs on Kafka; I have 3 years as a Senior Engineer.", fact, "Acme", items, "y")).toBeNull();
    expect(checkLine("Your telemetry runs on Kafka, and I have 8 years of it.", fact, "Acme", items, "y")).toMatch(/8/);
    expect(checkLine("Your telemetry runs on Kafka; I've led a Kafka team at Google.", fact, "Acme", items, "a1")).toMatch(/Google/);
    expect(checkLine("Your telemetry runs on Kafka; I have deep experience with streaming databases.", fact, "Acme", items, "a1")).toMatch(/About you doesn't say/);
    expect(checkLine("Your telemetry runs on Kafka; I came across it last week.", fact, "Acme", items, "none")).toMatch(/banned phrase/);
    expect(checkLine("I've been following your Kafka telemetry work.", fact, "Acme", items, "none")).toMatch(/familiarity/);
    expect(checkLine("Your telemetry runs on Kafka; I built it.", fact, "Acme", items, "a9")).toMatch(/isn't in About you/);
    expect(checkLine(`Your telemetry runs on Kafka ${"and more ".repeat(20)}.`, fact, "Acme", items, "none")).toMatch(/longer than 35 words/);
    // Draft quality fixes: the line must link the fact to you.
    expect(checkLine("Your telemetry runs on Kafka.", fact, "Acme", items, "none")).toBe("It didn't link the company fact to anything about you.");
    expect(checkLine("Your telemetry runs on Kafka.", fact, "Acme", items)).toBe("It didn't link the company fact to anything about you.");
    expect(checkLine("Your telemetry runs on Kafka, like the RAG platform at Luxoft.", fact, "Acme", items, "a1")).toMatch(/no “I” or “my”/);
  });

  it("refuses a hiring claim without a confirmed opening", () => {
    const fact = { id: "x", kind: "product" as const, text: "Builds robots.", label: "confirmed" as const, origin: "research" as const };
    expect(checkLine("I saw you're hiring robot engineers.", fact, "Acme")).toBe("It implied the company is hiring.");
    expect(checkLine("Fine.", undefined, "Acme")).toMatch(/didn't name/);
  });
});
