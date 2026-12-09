import { describe, expect, it } from "vitest";
import { hasOptOutLine, OPT_OUT_LINE, OPT_OUT_OFF } from "@/shared/optout";
import { aiText, checkDraft, fillGreeting, finalBody, identicalBodies, NO_NAME_GREETING } from "@/utils/emailAssembly";

const SIG = "Jane Doe\nhttps://jane.dev";
const TEXT = "Hi Ann,\n\nI enjoyed your routing post.\n\nWould you have 15 minutes?\n\nBest regards,";
const codes = (over: Partial<Parameters<typeof checkDraft>[0]> = {}) =>
  checkDraft({ subject: "Your routing post", text: TEXT, signature: SIG, contact: { firstName: "Ann" }, ...over }).map((f) => `${f.severity}:${f.code}`);

describe("greeting (D7)", () => {
  it("fills the sample's pattern, or falls back to Hello,", () => {
    expect(fillGreeting("Dear {first_name},", { firstName: "Ann" })).toBe("Dear Ann,");
    expect(fillGreeting("Dear {first_name} {last_name},", { firstName: "Ann", lastName: "Lee" })).toBe("Dear Ann Lee,");
    expect(fillGreeting("Dear {first_name} {last_name},", { firstName: "Ann" })).toBe("Dear Ann,");
    expect(fillGreeting("Hi {first_name},", {})).toBe(NO_NAME_GREETING);
    expect(fillGreeting("Hello team,", { firstName: "Ann" })).toBe("Hello team,");
    expect(fillGreeting("", { firstName: "Ann" })).toBe("Hello,");
  });
});

describe("finalBody", () => {
  it("adds the signature after the closing and the opt-out line once", () => {
    const body = finalBody(aiText("Hi Ann,", "Middle.", "Best regards,"), SIG);
    expect(body).toBe(`Hi Ann,\n\nMiddle.\n\nBest regards,\n\nJane Doe\nhttps://jane.dev\n\n${OPT_OUT_LINE}`);
    expect(finalBody(body, "")).toBe(body);
    expect(hasOptOutLine(finalBody("x", ""))).toBe(true);
  });

  it("adds no line when the user turned it off (sender 1.12.0), and the check then passes", () => {
    expect(finalBody("Hi Ann,\n\nMiddle.", SIG, OPT_OUT_OFF)).toBe("Hi Ann,\n\nMiddle.\n\nJane Doe\nhttps://jane.dev");
    expect(codes({ optOutLine: OPT_OUT_OFF })).toEqual([]);
  });
});

describe("checkDraft (FR19, NFR06)", () => {
  it("passes a clean draft", () => {
    expect(codes()).toEqual([]);
  });

  it("blocks raw placeholders, too many links, shorteners, http links and unsafe lines", () => {
    expect(codes({ text: TEXT.replace("routing post", "{company} post") })).toContain("block:placeholder");
    expect(codes({ subject: "Hi [Name]" })).toContain("block:placeholder");
    expect(codes({ text: TEXT.replace("post.", "post https://a.dev and https://b.dev.") })).toContain("block:too_many_links");
    expect(codes({ signature: "Jane\nhttps://a.dev https://b.dev" })).toEqual(["block:signature_links"]);
    expect(codes({ text: TEXT.replace("post.", "post bit.ly/x1") })).toContain("block:shortener");
    expect(codes({ signature: "Jane\nhttp://jane.dev" })).toContain("block:http_link");
    expect(codes({ text: `${TEXT}\n=SUM(1)` })).toContain("block:unsafe_line");
    expect(codes({ text: "" })).toEqual(["block:empty"]);
    expect(codes({ subject: "Re: hello" })).toContain("block:fake_reply");
  });

  it("warns when the greeting doesn't use the contact's first name", () => {
    expect(codes({ contact: { firstName: "Bob" } })).toEqual(["warn:wrong_name"]);
    expect(codes({ contact: {} })).toEqual([]);
    expect(codes({ text: TEXT.replace("Hi Ann", "Hello"), contact: { firstName: "Ann" } })).toEqual(["warn:wrong_name"]);
  });

  it("flags bodies shared by many drafts, ignoring the greeting", () => {
    const same = (n: string) => `Hi ${n},\n\nSame text.\n\nBest,`;
    expect([...identicalBodies([same("A"), same("B"), same("C"), "Hi D,\n\nOther.\n\nBest,"])]).toEqual([0, 1, 2]);
    expect([...identicalBodies([same("A"), same("B"), "Hi C,\n\nX.", "Hi D,\n\nY."])]).toEqual([]);
  });
});
