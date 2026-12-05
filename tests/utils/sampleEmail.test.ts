import { describe, expect, it } from "vitest";
import { analyzeSample, checkSample, restoreSample, SAMPLE_LIMITS, sampleWarnings } from "@/utils/sampleEmail";

const SAMPLE = `Hi Anna,

I read about Acme's move into logistics software and the new routing engine. I build route optimisation tools at Beta and cut planning time by half for our dispatch team.

I'd love to learn how your team approaches the same problem. Would you be open to a 15-minute chat next week?

Best,
Jane Doe
https://jane.dev`;

describe("analyzeSample", () => {
  it("finds greeting, closing, call to action, counts and links", () => {
    expect(analyzeSample(SAMPLE)).toEqual({
      greeting: "Hi Anna,",
      closing: "Best,",
      callToAction: "Would you be open to a 15-minute chat next week?",
      words: 51,
      paragraphs: 2,
      avgSentenceWords: 13,
      links: 1,
    });
  });

  it("works without greeting or closing and finds a call to action without a question", () => {
    const s = analyzeSample("I build data tools.\nHappy to send examples if useful. Let me know if a short call works.");
    expect(s).toMatchObject({ greeting: "", closing: "", callToAction: "Let me know if a short call works.", paragraphs: 1 });
  });

  it.each(["Dear Ms. Lee,", "Hello Team!", "Good morning Anna,", "Sehr geehrte Frau Lee,"])("greeting %j", (g) => {
    expect(analyzeSample(`${g}\nBody text here.`).greeting).toBe(g);
  });

  it.each(["Kind regards,", "Thanks again!", "Cheers", "Mit freundlichen Grüßen", "All the best,"])("closing %j", (c) => {
    expect(analyzeSample(`Hi,\nBody text here.\n${c}\nJane`).closing).toBe(c);
  });
});

describe("sampleWarnings", () => {
  it("is quiet for a good sample", () => {
    expect(sampleWarnings(SAMPLE)).toEqual([]);
  });

  it("warns about links, length, opt-out lines and placeholders", () => {
    const links = `${SAMPLE}\nhttps://a.com and www.b.com`;
    expect(sampleWarnings(links)).toEqual(["too_many_links"]);
    expect(sampleWarnings(`Hi,\n${"word ".repeat(SAMPLE_LIMITS.maxWords + 1)}`)).toEqual(["too_long"]);
    expect(sampleWarnings("Hi,\nShort one.")).toEqual(["too_short"]);
    expect(sampleWarnings(`${SAMPLE}\nIf you'd rather not hear from me, reply STOP to opt out.`)).toEqual(["has_opt_out"]);
    expect(sampleWarnings(SAMPLE.replace("Anna", "[Name]"))).toEqual(["placeholders"]);
    expect(sampleWarnings(SAMPLE.replace("Acme's", "{{company}}'s"))).toEqual(["placeholders"]);
  });
});

describe("checkSample / restoreSample", () => {
  it("requires text within the limit and a tone", () => {
    expect(checkSample({ text: " ", tone: "formal" })).toEqual({ ok: false, message: "Paste a sample email first." });
    expect(checkSample({ text: "x".repeat(SAMPLE_LIMITS.maxChars + 1), tone: "formal" })).toMatchObject({ ok: false });
    expect(checkSample({ text: SAMPLE })).toEqual({ ok: false, message: "Pick a tone." });
    expect(checkSample({ text: SAMPLE, greeting: " Hi  Anna, ", tone: "direct" })).toEqual({
      ok: true,
      sample: { text: SAMPLE, greeting: "Hi Anna,", closing: "", callToAction: "", tone: "direct" },
    });
  });

  it("restores valid stored samples only", () => {
    const stored = { text: SAMPLE, greeting: "Hi Anna,", closing: "Best,", callToAction: "Chat?", tone: "friendly", savedAt: "2026-12-06T10:00:00.000Z" };
    expect(restoreSample(stored)).toEqual(stored);
    expect(restoreSample({ ...stored, tone: "shouty" })).toBeNull();
    expect(restoreSample(null)).toBeNull();
    expect(restoreSample({ text: 3 })).toBeNull();
  });
});
