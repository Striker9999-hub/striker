/** Draft quality fixes (9 Dec 2026): city-like companies, signature capitals, email order, the sentences around the personal line. */
import { describe, expect, it } from "vitest";
import { validateContact, warningMessage } from "@/utils/contactRules";
import { checkDraft } from "@/utils/emailAssembly";
import { flowFlags } from "@/utils/emailFlow";
import { fixAllCaps } from "@/utils/nameCase";
import { restorePreferences, toForm, validatePreferences } from "@/utils/preferences";
import { signatureFor } from "@/utils/draftStore";
import { checkTemplate, lineSurroundings } from "@/utils/template";
import { looksLikePlace } from "@/utils/timeZones";

describe("company looks like a city", () => {
  it("knows places and leaves company names alone", () => {
    for (const p of ["London", "Berlin, Germany", "texas", "New York", "Germany", "São Paulo"]) expect(looksLikePlace(p), p).toBe(true);
    for (const c of ["Acme Robotics", "London Stock Exchange", "Berlin Labs", "GitLab", "", undefined]) expect(looksLikePlace(c), String(c)).toBe(false);
  });

  it("warns at import and in Review", () => {
    const v = validateContact({ email: "ann@acme.example", firstName: "Ann", company: "London" });
    expect(v.ok && v.contact.warnings).toContain("company_place");
    expect(warningMessage("company_place")).toMatch(/looks like a city/);
    const ok = validateContact({ email: "ann@acme.example", firstName: "Ann", company: "Acme" });
    expect(ok.ok && ok.contact.warnings).not.toContain("company_place");

    const flags = checkDraft({ subject: "Kafka telemetry at your team", text: "Hi Ann,\n\nI build data platforms.\n\nBest,", signature: "Ann Lee", contact: { firstName: "Ann", company: "Paris" } });
    const f = flags.find((x) => x.code === "company_place");
    expect(f?.severity).toBe("warn");
    expect(f?.message).toContain("“Paris” looks like a city, not a company");
  });
});

describe("signature capitals", () => {
  it("turns ALL CAPS lines into normal case, keeping emails, links and abbreviations", () => {
    expect(fixAllCaps("LARRY QUIJARDO HONRADA")).toBe("Larry Quijardo Honrada");
    expect(fixAllCaps("LARRY HONRADA\nSENIOR QA ENGINEER | AI TESTING\nLARRY@EXAMPLE.COM\nhttps://www.linkedin.com/in/LARRY")).toBe(
      "Larry Honrada\nSenior QA Engineer | AI Testing\nLARRY@EXAMPLE.COM\nhttps://www.linkedin.com/in/LARRY",
    );
    expect(fixAllCaps("MARY O'BRIEN-SMITH")).toBe("Mary O'Brien-Smith");
    // Lines with lower case, and abbreviation-only lines, are left alone.
    expect(fixAllCaps("Larry Honrada, QA\nAWS QA")).toBe("Larry Honrada, QA\nAWS QA");
  });

  it("fixes the name and signature on save and on load; the saved signature beats the resume", () => {
    const form = { ...toForm(null), yourName: "LARRY QUIJARDO HONRADA", signature: "LARRY QUIJARDO HONRADA\nQA ENGINEER", availabilityKind: "now" as const };
    const r = validatePreferences(form);
    expect(r.ok && r.preferences.yourName).toBe("Larry Quijardo Honrada");
    expect(r.ok && r.preferences.signature).toBe("Larry Quijardo Honrada\nQA Engineer");
    expect(r.ok && r.notes).toContain("Changed capitals to normal case in your name and signature.");
    // Stored before the fix: restored in normal case.
    const stored = { ...(r.ok ? r.preferences : {}), yourName: "LARRY QUIJARDO HONRADA", signature: "LARRY QUIJARDO HONRADA", savedAt: "x" };
    expect(restorePreferences(stored)?.signature).toBe("Larry Quijardo Honrada");
    // The resume's name is only the first default, and never wins over a saved signature.
    expect(toForm(null, { yourName: "LARRY HONRADA" }).signature).toBe("Larry Honrada");
    const saved = r.ok ? { ...r.preferences, signature: "Larry H.\nTester", savedAt: "x" } : null;
    expect(toForm(saved, { yourName: "SOMEONE ELSE" }).signature).toBe("Larry H.\nTester");
    expect(signatureFor({}, "LARRY HONRADA")).toBe("Larry Honrada");
    expect(signatureFor({ ready: { subject: "s", body: "b", ownSignature: true } }, "LARRY HONRADA")).toBe("");
  });
});

describe("email order", () => {
  const LINE = "Your team ships monthly, and I ran monthly releases for 12 people.";
  it("accepts greeting → who you are → line → proof → ask → closing", () => {
    const text = `Hi Ann,\n\nI'm a release engineer. ${LINE}\n\nLast year I cut release time by half.\n\nWould you be open to a short call next week?\n\nThanks for your time.\n\nBest regards,`;
    expect(flowFlags(text, LINE)).toEqual([]);
  });

  it("warns when the ask isn't last or the line sits after the ask", () => {
    const text = `Hi Ann,\n\nI'm a release engineer.\n\nWould you be open to a short call?\n\n${LINE}\n\nBest,`;
    const flags = flowFlags(text, LINE);
    expect(flags.map((f) => f.code)).toEqual(["flow_ask", "flow_line"]);
    expect(flags[0]!.message).toContain("The ask isn't last: “Your team ships monthly");
    expect(flags.every((f) => f.severity === "warn")).toBe(true);
    // No ask at all: nothing to say.
    expect(flowFlags("Hi Ann,\n\nI'm a release engineer.\n\nBest,", LINE)).toEqual([]);
  });

  it("checks where {personal_line} sits in a template", () => {
    const right = checkTemplate({ subject: "Release work at {company}", body: "Hi {first_name},\n\nI'm a release engineer.\n{personal_line}\n\nCould we talk for 15 minutes?\n\nBest," });
    expect(right.warnings).toEqual([]);
    const first = checkTemplate({ subject: "Release work at {company}", body: "Hi {first_name},\n\n{personal_line}\n\nI'm a release engineer.\n\nCould we talk for 15 minutes?\n\nBest," });
    expect(first.warnings).toContain("Start with a sentence about who you are before {personal_line}, so the personal line follows on from it.");
    const late = checkTemplate({ subject: "Release work at {company}", body: "Hi {first_name},\n\nI'm a release engineer.\n\nCould we talk for 15 minutes?\n\n{personal_line}\n\nBest," });
    expect(late.warnings).toContain("{personal_line} comes after your ask. Move it before the ask, after the sentence about who you are.");
    expect(late.warnings.some((w) => w.startsWith("Your ask isn't last"))).toBe(true);
  });

  it("gives the sentences around the line for each contact", () => {
    const t = { subject: "s", body: "Hi {first_name},\n\nI test robots for a living. Mostly arms.\n{personal_line}\nCould we talk at {company}?\n\nBest,", fallbacks: {} };
    expect(lineSurroundings(t, { firstName: "Ann", company: "Acme" })).toEqual({ before: "Mostly arms.", after: "Could we talk at Acme?" });
    expect(lineSurroundings({ ...t, body: "Hi,\n\nNo line here." }, {})).toBeNull();
  });
});
