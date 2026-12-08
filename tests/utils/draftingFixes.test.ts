import { describe, expect, it } from "vitest";
import { DRAFT_SYSTEM, LINE_SYSTEM, aiFlags, checkLine, draftPrompt, fillerPhrases, shapeParagraphs, targetParagraphs } from "@/utils/drafting";
import { checkDraft } from "@/utils/emailAssembly";
import { linksInText } from "@/utils/preferences";

const AI = { facts: [], profile: [], connections: [], accepted: [] };

describe("company names that look like domains (M6 run, 7 Dec 2026)", () => {
  it("aren't links when they are the contact's company or website, written bare", () => {
    expect(linksInText("I read that Fly.io raised funding.", ["Fly.io", "fly.io"])).toEqual([]);
    expect(linksInText("Linear.app ships agents.", ["Linear", "linear.app"])).toEqual([]);
    expect(linksInText("See https://fly.io/blog and www.fly.io and fly.io/docs.", ["Fly.io"])).toEqual(["https://fly.io/blog", "www.fly.io", "fly.io/docs"]);
    expect(linksInText("Fly.io and other.io", [])).toEqual(["Fly.io", "other.io"]);
  });

  it("no longer block an AI draft or count toward the link limit", () => {
    const text = "Hi Ann,\n\nI read that Fly.io raised funding for AI agents.\n\nBest regards,";
    expect(aiFlags({ subject: "s", text, ai: AI, companyNames: ["Fly.io", "fly.io"] }).map((f) => f.code)).not.toContain("foreign_link");
    expect(aiFlags({ subject: "s", text, ai: AI }).map((f) => f.code)).toContain("foreign_link");
    const two = `${text} https://jane.dev https://jane.dev/cv`;
    expect(checkDraft({ subject: "s", text: two, signature: "", contact: { firstName: "Ann", company: "Fly.io" } }).map((f) => f.code)).not.toContain("too_many_links");
  });
});

describe("paragraphs follow the sample (D5)", () => {
  it("asks for the sample's paragraph count, with a blank line between", () => {
    expect(targetParagraphs({ paragraphs: 3 })).toBe(3);
    expect(targetParagraphs({})).toBe(3);
    expect(targetParagraphs({ paragraphs: 9 })).toBe(5);
    expect(DRAFT_SYSTEM).toMatch(/never one long paragraph/);
  });

  it("splits one long block at sentence ends, with the ask on its own, never changing words", () => {
    const one = "I'm a backend engineer at Luxoft. I read that Fly.io raised funding for AI agents. At Dataminr I built streaming pipelines. That work maps to running agents close to users. Would you be open to a short chat?";
    const out = shapeParagraphs(one, 3);
    expect(out.split("\n\n")).toEqual([
      "I'm a backend engineer at Luxoft. I read that Fly.io raised funding for AI agents.",
      "At Dataminr I built streaming pipelines. That work maps to running agents close to users.",
      "Would you be open to a short chat?",
    ]);
    expect(out.replace(/\n\n/g, " ")).toBe(one);
    expect(shapeParagraphs("First.\nSecond.\nThird?", 3)).toBe("First.\n\nSecond.\n\nThird?");
    expect(shapeParagraphs("Already.\n\nSplit?", 3)).toBe("Already.\n\nSplit?");
    expect(shapeParagraphs("One block. Two sentences?", 1)).toBe("One block. Two sentences?");
  });
});

describe("no claimed familiarity (NFR03)", () => {
  it("tells Gemini, and flags it in review", () => {
    expect(DRAFT_SYSTEM).toMatch(/Never claim familiarity/);
    for (const t of ["I have been following how your team ships.", "I've long admired Linear.", "I'm a big fan of your work.", "I’ve been closely watching Fly.io."]) {
      const text = `Hi Ann,\n\n${t.replace("’", "'")}\n\nBest regards,`;
      expect(aiFlags({ subject: "s", text, ai: AI }).map((f) => f.code), t).toContain("familiarity");
    }
    expect(aiFlags({ subject: "s", text: "Hi Ann,\n\nI read that your team ships weekly.\n\nBest,", ai: AI }).map((f) => f.code)).not.toContain("familiarity");
  });
});

describe("no generic filler in the Writer's line or email (8 Dec 2026)", () => {
  const FACT = { id: "f1", kind: "product" as const, text: "GitLab offers an intelligent orchestration platform for teams.", quote: "an intelligent orchestration platform for teams", url: "https://gitlab.com/", label: "confirmed" as const, origin: "research" as const };

  it("finds the phrases from the bench lines and their variants", () => {
    for (const [t, label] of [
      ["I'm excited by GitLab's platform.", "I'm excited"],
      ["I’m so excited to contribute.", "I'm excited"],
      ["I am thrilled about it.", "I'm excited"],
      ["which aligns with my passion for building tools", "my passion for"],
      ["I'm passionate about open source.", "passionate about"],
      ["This aligns with my values.", "aligns with my…"],
      ["It really resonates with me.", "aligns with my…"],
      ["Your mission truly inspired me.", "truly inspired"],
      ["It would be a perfect fit.", "perfect fit"],
      ["I love what your team builds.", "love what you do"],
      ["…agentic commerce experiences, which matches my engineering focus.", "matches my…"],
      ["This fits my background in cloud infrastructure.", "matches my…"],
    ] as const) expect(fillerPhrases(t), t).toContain(label);
  });

  it("leaves plain, specific sentences alone", () => {
    for (const t of [
      "Your page says GitLab ships a monthly release; I run monthly releases for a 12-person team.",
      "I read that Hugging Face hosts models, datasets and applications in one place.",
      "The values in your config file are typed.",
      "Our team is passionately debated.",
    ]) expect(fillerPhrases(t), t).toEqual([]);
  });

  it("fails a personal line that uses filler, even when every name is backed by the fact", () => {
    const line = "I'm excited by GitLab's intelligent orchestration platform for teams, which aligns with my passion for building collaborative engineering solutions.";
    expect(checkLine(line, FACT, "GitLab")).toMatch(/generic filler \(“I'm excited”, “excited to\/about”, “my passion for”/);
    expect(checkLine("Your site describes GitLab's intelligent orchestration platform for teams, the kind of tooling I build.", FACT, "GitLab")).toBeNull();
  });

  it("tells the Writer, and flags filler in a full AI email for review", () => {
    expect(LINE_SYSTEM).toMatch(/No generic filler/);
    expect(LINE_SYSTEM).toMatch(/only those real profile facts/);
    expect(DRAFT_SYSTEM).toMatch(/No generic filler/);
    const flags = aiFlags({ subject: "s", text: "Hi Ann,\n\nI'm passionate about developer tools.\n\nBest,", ai: AI });
    expect(flags.find((f) => f.code === "filler")).toMatchObject({ severity: "warn", message: expect.stringContaining("passionate about") });
    expect(aiFlags({ subject: "s", text: "Hi Ann,\n\nI read that your team ships weekly.\n\nBest,", ai: AI }).map((f) => f.code)).not.toContain("filler");
  });
});
