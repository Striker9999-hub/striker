import { describe, expect, it } from "vitest";
import { OPT_OUT_LINE, OPT_OUT_OFF, hasOptOutLine, optOutLineProblem, optOutSatisfied, withOptOutLine } from "@/shared/optout";

describe("hasOptOutLine", () => {
  it("finds the line anywhere, ignoring whitespace differences", () => {
    expect(hasOptOutLine(`Hi Ana,\n\nBody.\n\n${OPT_OUT_LINE}\n\nBest,\nMe`)).toBe(true);
    expect(hasOptOutLine(`Hi\r\n  ${OPT_OUT_LINE.replace(/ /g, "   ")}  \r\nBye`)).toBe(true);
  });
  it("requires the whole line, not a fragment or a merged line", () => {
    expect(hasOptOutLine(`Hi. ${OPT_OUT_LINE}`)).toBe(false);
    expect(hasOptOutLine(OPT_OUT_LINE.slice(0, -1))).toBe(false);
    expect(hasOptOutLine("")).toBe(false);
    expect(hasOptOutLine(undefined)).toBe(false);
  });
});

describe("withOptOutLine", () => {
  it("appends once", () => {
    const once = withOptOutLine("Hello\n\n");
    expect(once).toBe(`Hello\n\n${OPT_OUT_LINE}`);
    expect(withOptOutLine(once)).toBe(once);
    expect(withOptOutLine("")).toBe(OPT_OUT_LINE);
  });
});

describe("the user's own line (sender 1.7.0)", () => {
  const MINE = "If now isn't a good time, just reply and I won't write again.";
  it("is accepted next to the built-in lines, whitespace-insensitive", async () => {
    const { hasOptOutLine, isOptOutLine, LEGACY_OPT_OUT_LINES, DEFAULT_OPT_OUT_LINE } = await import("@/shared/optout");
    expect(hasOptOutLine(`Hi\n\n${MINE}`)).toBe(false);
    expect(hasOptOutLine(`Hi\n\n  ${MINE.replace(/ /g, "  ")} `, MINE)).toBe(true);
    for (const l of [DEFAULT_OPT_OUT_LINE, ...LEGACY_OPT_OUT_LINES]) expect(isOptOutLine(l, MINE)).toBe(true);
    // An empty or unusable custom line never makes an ordinary line count.
    expect(isOptOutLine("", "")).toBe(false);
    expect(isOptOutLine("Best,", "  ")).toBe(false);
    expect(isOptOutLine("12345", "12345")).toBe(false);
  });

  it("can't be empty, several lines, too long or without words", async () => {
    const { optOutLineProblem, cleanOptOutLine } = await import("@/shared/optout");
    expect(optOutLineProblem(MINE)).toBeNull();
    expect(optOutLineProblem("   ")).toMatch(/Write an opt-out line/);
    expect(optOutLineProblem(undefined)).toMatch(/Write an opt-out line/);
    expect(optOutLineProblem("Line one\nline two")).toMatch(/one line/);
    expect(optOutLineProblem("x".repeat(201))).toMatch(/under 200/);
    expect(optOutLineProblem("!!! ???")).toMatch(/in words/);
    expect(cleanOptOutLine("  Reply   stop  ")).toBe("Reply stop");
    expect(cleanOptOutLine("")).toBe("");
  });

  it("warns, gently, when it doesn't seem to say a reply stops further emails", async () => {
    const { optOutLineWarning, DEFAULT_OPT_OUT_LINE, LEGACY_OPT_OUT_LINES } = await import("@/shared/optout");
    for (const l of [DEFAULT_OPT_OUT_LINE, ...LEGACY_OPT_OUT_LINES, MINE, "Just tell me to stop and I will."]) expect(optOutLineWarning(l)).toBeNull();
    expect(optOutLineWarning("Have a great week!")).toMatch(/may not tell the reader/);
    expect(optOutLineWarning("Let me know what you think.")).toMatch(/may not tell the reader/);
    expect(optOutLineWarning("")).toBeNull(); // the hard rule speaks instead
  });

  it("withOptOutLine appends the custom line, else the default", async () => {
    const { withOptOutLine, DEFAULT_OPT_OUT_LINE } = await import("@/shared/optout");
    expect(withOptOutLine("Hi", MINE)).toBe(`Hi\n\n${MINE}`);
    expect(withOptOutLine("Hi", "")).toBe(`Hi\n\n${DEFAULT_OPT_OUT_LINE}`);
  });
});

describe("the line turned off (sender 1.12.0)", () => {
  it("OPT_OUT_OFF waives the check and can never be a real line", () => {
    expect(optOutSatisfied("Hi,\n\nNo line here.", OPT_OUT_OFF)).toBe(true);
    expect(optOutSatisfied("Hi,\n\nNo line here.", "")).toBe(false);
    expect(optOutSatisfied(`Hi,\n\n${OPT_OUT_LINE}`)).toBe(true);
    expect(optOutLineProblem(OPT_OUT_OFF)).not.toBeNull();
    expect(hasOptOutLine("Hi,\n-", OPT_OUT_OFF)).toBe(false);
  });
});
