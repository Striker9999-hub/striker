import { describe, expect, it } from "vitest";
import { checkSample } from "@/utils/sampleEmail";
import { checkTemplate, fillTemplate, placeholdersIn, restoreTemplate } from "@/utils/template";

const BODY = ["Hi {first_name},", "", "I follow {company}'s work and would like to talk.", "{personal_line}", "", "Would you have 15 minutes next week?", "", "Best regards,"].join("\n");
const ok = (input: Parameters<typeof checkTemplate>[0]) => {
  const r = checkTemplate(input);
  if (!r.ok) throw new Error(r.errors.join(" | "));
  return r;
};

describe("placeholders", () => {
  it("finds the five fields and anything it can't fill", () => {
    expect(placeholdersIn("Hi {first_name} at {company}, {personal_line}")).toEqual({ fields: ["first_name", "company", "personal_line"], unknown: [] });
    expect(placeholdersIn("Hi {name}, {{company}}, [Name], <<COMPANY>>").unknown).toEqual(["{name}", "{{company}}", "[Name]", "<<COMPANY>>"]);
  });
});

describe("checkTemplate (FR30)", () => {
  it("accepts a template from greeting to closing, skipping contacts without a field by default", () => {
    const r = ok({ subject: "A {job_title} at {company}?", body: BODY });
    expect(r.warnings).toEqual([]);
    expect(r.template.fallbacks).toEqual({ first_name: { mode: "skip" }, company: { mode: "skip" }, job_title: { mode: "skip" } });
  });

  it("refuses unknown or foreign placeholders, which would be sent raw", () => {
    const r = checkTemplate({ subject: "Hi {name}", body: "Dear [Name],\n\nBest," });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors.join(" ")).toMatch(/\{name\} isn't a placeholder.*\[Name\] isn't a placeholder/);
  });

  it("refuses an own opt-out line, too many links, unsafe lines and a fake Re:", () => {
    const errs = (subject: string, body: string) => {
      const r = checkTemplate({ subject, body });
      return r.ok ? [] : r.errors;
    };
    expect(errs("Hi", "Hi {first_name},\n\nReply STOP to unsubscribe.\n\nBest,").join()).toMatch(/opt-out/);
    expect(errs("Hi", "Hi,\n\nhttps://a.dev https://b.dev https://c.dev\n\nBest,").join()).toMatch(/3 links/);
    expect(errs("Hi", "Hi,\n=SUM(A1)\nBest,").join()).toMatch(/can't start with '='/);
    expect(errs("Re: {company}", BODY).join()).toMatch(/Subject: Don't start with “Re:”/);
    expect(errs("Hi", BODY.replace("Best regards,", "")).length).toBe(0);
    expect(errs("{personal_line}", BODY).join()).toMatch(/can't go in the subject/);
  });

  it("warns, without blocking, about a missing greeting or closing and an inline personal line", () => {
    const r = ok({ subject: "Hi", body: "I follow {company}. {personal_line} Talk soon?\n\nAnyway" });
    expect(r.warnings.join(" ")).toMatch(/greeting.*closing.*own line/);
    expect(r.warnings).toContain("No closing line: your email ends with “Anyway”, so it goes out without a sign-off before your signature. Add a closing such as “Best regards,” or “Thanks,” as the last line.");
  });

  it("checks fallback texts", () => {
    const bad = checkTemplate({ subject: "Hi", body: BODY, fallbacks: { first_name: { mode: "text", text: "" } } });
    expect(!bad.ok && bad.errors.join()).toMatch(/no first name/);
    const brace = checkTemplate({ subject: "Hi", body: BODY, fallbacks: { first_name: { mode: "text", text: "{there}" } } });
    expect(brace.ok).toBe(false);
    expect(ok({ subject: "Hi", body: BODY, fallbacks: { first_name: { mode: "text", text: " there " } } }).template.fallbacks.first_name).toEqual({ mode: "text", text: "there" });
  });

  it("warns about subject length and spam words using example values", () => {
    const r = ok({ subject: "FREE idea for {company} and its {job_title} team, with a much longer tail", body: BODY });
    expect(r.warnings.join(" ")).toMatch(/Subject: .*characters.*Subject: Words in capitals.*Subject: Words spam filters/);
  });
});

describe("fillTemplate", () => {
  const t = ok({ subject: "A {job_title} at {company}?", body: BODY, fallbacks: { first_name: { mode: "text", text: "there" }, job_title: { mode: "text", text: "engineer" } } }).template;

  it("fills fields and leaves out an empty personal line with its line", () => {
    const r = fillTemplate(t, { firstName: "Ann", company: "Acme", title: "CTO" });
    expect(r).toEqual({
      ok: true,
      subject: "A CTO at Acme?",
      body: "Hi Ann,\n\nI follow Acme's work and would like to talk.\n\nWould you have 15 minutes next week?\n\nBest regards,",
      fallbacksUsed: [],
    });
  });

  it("uses a personal line when given", () => {
    const r = fillTemplate(t, { firstName: "Ann", company: "Acme", title: "CTO" }, "Your post on routing was great.");
    expect(r.ok && r.body).toContain("talk.\nYour post on routing was great.\n");
  });

  it("uses fallbacks, or skips a contact without a field set to skip", () => {
    expect(fillTemplate(t, { company: "Acme" })).toMatchObject({ ok: true, subject: "A engineer at Acme?", fallbacksUsed: ["first_name", "job_title"] });
    expect(fillTemplate(t, { firstName: "Ann", title: "CTO" })).toEqual({ ok: false, missing: "company" });
  });

  it("never leaves a raw placeholder", () => {
    const r = fillTemplate(t, { firstName: "Ann", company: "Acme", title: "CTO" });
    expect(r.ok && /\{\w+\}/.test(r.subject + r.body)).toBe(false);
  });
});

describe("restoreTemplate and the example subject", () => {
  it("restores a valid template and drops an invalid one", () => {
    expect(restoreTemplate({ subject: "Hi", body: BODY, fallbacks: { first_name: { mode: "text", text: "there" }, bogus: { mode: "skip" } }, savedAt: "x" })).toMatchObject({ fallbacks: { first_name: { mode: "text", text: "there" } } });
    expect(restoreTemplate({ subject: "Hi {name}", body: BODY })).toBeNull();
    expect(restoreTemplate("junk")).toBeNull();
  });

  it("keeps an optional example subject on the sample, refusing a fake Re:", () => {
    const text = "Hi Rahul,\n\nI enjoyed your talk on routing and would love to hear more about the team. Would you have 15 minutes next week?\n\nBest regards,";
    const r = checkSample({ text, tone: "friendly", exampleSubject: "  Your routing talk  " });
    expect(r.ok && r.sample.exampleSubject).toBe("Your routing talk");
    expect(checkSample({ text, tone: "friendly" }).ok && "exampleSubject" in (checkSample({ text, tone: "friendly" }) as { sample: object }).sample).toBe(false);
    expect(checkSample({ text, tone: "friendly", exampleSubject: "Re: routing" })).toMatchObject({ ok: false, message: expect.stringContaining("Example subject") });
  });
});
