import { describe, expect, it } from "vitest";
import { DRAFT_SYSTEM, aiFlags, draftPrompt, shapeParagraphs, targetParagraphs } from "@/utils/drafting";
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
