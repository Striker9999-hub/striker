import { describe, expect, it } from "vitest";
import type { EmailFlag } from "@/utils/emailAssembly";
import { placeFlags, removeSentence } from "@/utils/reviewPreview";

const flag = (over: Partial<EmailFlag>): EmailFlag => ({ code: "unsupported", severity: "block", message: "m", where: "body", ...over });

describe("warnings at the exact spot (UX redesign §5.3)", () => {
  const body = "Hi Ann,\n\nI saw Acme uses Kubernetes. I build streaming systems.\n\nBest,\nJane";
  it("puts a flag under the line with its term, subject flags apart, the rest on top", () => {
    const p = placeFlags(body, [flag({ term: "kubernetes" }), flag({ code: "too_long", severity: "warn", where: "subject" }), flag({ code: "too_many_links", severity: "warn" }), flag({ code: "wrong_name", severity: "warn" })]);
    expect(p.lines[2]!.flags.map((f) => f.term)).toEqual(["kubernetes"]);
    expect(p.lines[0]!.flags.map((f) => f.code)).toEqual(["wrong_name"]);
    expect(p.subject.map((f) => f.code)).toEqual(["too_long"]);
    expect(p.top.map((f) => f.code)).toEqual(["too_many_links"]);
  });
  it("finds placeholders and http links by their line", () => {
    const p = placeFlags("Hi {first_name},\nSee http://x.example", [flag({ code: "placeholder" }), flag({ code: "http_link" })]);
    expect(p.lines[0]!.flags.map((f) => f.code)).toEqual(["placeholder"]);
    expect(p.lines[1]!.flags.map((f) => f.code)).toEqual(["http_link"]);
  });
});

describe("Remove sentence", () => {
  it("removes only the sentence with the term", () => {
    expect(removeSentence("Hi Ann,\n\nI saw Acme uses Kubernetes. I build streaming systems.\n\nBest,", "kubernetes")).toBe("Hi Ann,\n\nI build streaming systems.\n\nBest,");
  });
  it("removes a line left empty, without leaving a double blank line", () => {
    expect(removeSentence("Hi Ann,\n\nI hope this finds you well.\n\nI build things.", "hope this finds")).toBe("Hi Ann,\n\nI build things.");
  });
  it("is null when the term isn't there", () => {
    expect(removeSentence("Hello", "nope")).toBeNull();
  });
});
