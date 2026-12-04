import { describe, expect, it } from "vitest";
import { isValidEmail as senderIsValidEmail } from "@/shared/email";
import {
  type ContactInput,
  companyKeys,
  emailProblem,
  groupByCompany,
  normalizeCompanyName,
  normalizeWebAddress,
  rejectMessage,
  validateContact,
  validateRows,
  warningMessage,
} from "@/utils/contactRules";

const full: ContactInput = {
  email: "  Ann.Lee@Acme.com ",
  firstName: "Ann",
  lastName: "Lee",
  company: "Acme",
  title: "CTO",
  website: "acme.com",
  profileUrl: "linkedin.com/in/annlee",
};

function ok(input: ContactInput) {
  const v = validateContact(input);
  if (!v.ok) throw new Error(`rejected: ${v.reject.code}`);
  return v.contact;
}

describe("emailProblem: rejections (§4.1)", () => {
  it.each([
    ["", "no_email"],
    ["   ", "no_email"],
    [undefined, "no_email"],
    ["Bob <bob@x.com>", "display_name"],
    ["<bob@x.com>", "display_name"],
    ["mailto:bob@x.com", "display_name"],
    ["MAILTO:bob@x.com", "display_name"],
    ["a@x.com; b@y.com", "multiple_emails"],
    ["a@x.com, b@y.com", "multiple_emails"],
    ["a@x.com b@y.com", "multiple_emails"],
    ["bob@acme", "invalid_format"],
    ["bob acme.com", "invalid_format"],
    ["bob @acme.com", "invalid_format"],
    ["bob@acme.com;", "invalid_format"],
    ["noreply@acme.com", "noreply"],
    ["No-Reply@acme.com", "noreply"],
    ["donotreply+x@acme.com", "noreply"],
  ])("%j → %s", (value, code) => {
    expect(emailProblem(value)).toBe(code);
  });

  it("never repairs: a likely typo is accepted exactly as written", () => {
    expect(emailProblem("bob@gmial.com")).toBeNull();
    expect(ok({ email: "Bob.Smith@Gmial.com" })).toMatchObject({ email: "bob.smith@gmial.com", emailRaw: "Bob.Smith@Gmial.com" });
  });

  it("keeps dots and plus tags; only trims and lower-cases", () => {
    expect(ok({ email: " J.Doe+jobs@Example.ORG " })).toMatchObject({ email: "j.doe+jobs@example.org", emailRaw: "J.Doe+jobs@Example.ORG" });
  });

  it("uses exactly the sender's format rule", () => {
    for (const v of ["a@b.co", "a@b.c", "a.b@c-d.io", "a@@b.com", "a@b", "x".repeat(250) + "@b.com"]) {
      const accepted = emailProblem(v) === null || emailProblem(v) === "noreply";
      expect(accepted).toBe(senderIsValidEmail(v) && !v.includes("<") && (v.match(/@/g) ?? []).length === 1);
    }
  });
});

describe("validateContact: warnings (§4.2)", () => {
  it("accepts a complete row without warnings", () => {
    expect(ok(full)).toEqual({
      email: "ann.lee@acme.com",
      emailRaw: "Ann.Lee@Acme.com",
      firstName: "Ann",
      lastName: "Lee",
      company: "Acme",
      title: "CTO",
      website: "https://acme.com/",
      profileUrl: "https://linkedin.com/in/annlee",
      warnings: [],
    });
  });

  it("drops blank optional fields instead of storing empty strings", () => {
    const c = ok({ email: "a@acme.com", firstName: "  ", company: "Acme", title: "" });
    expect(c).not.toHaveProperty("firstName");
    expect(c).not.toHaveProperty("title");
  });

  it("flags a missing name and missing company/website", () => {
    expect(ok({ email: "a@acme.com" }).warnings).toEqual(["no_name", "no_company"]);
    expect(ok({ email: "a@acme.com", fullName: "Ann Lee", website: "acme.com" }).warnings).toEqual([]);
  });

  it("leaves out websites and profile links that aren't web addresses", () => {
    const c = ok({ ...full, website: "acme", profileUrl: "javascript:alert(1)" });
    expect(c).not.toHaveProperty("website");
    expect(c).not.toHaveProperty("profileUrl");
    expect(c.warnings).toEqual(["bad_website", "bad_profile_url"]);
  });

  it("flags shared mailboxes (D3), including plus tags", () => {
    for (const box of ["info", "jobs", "careers", "hello", "info+eu"]) {
      expect(ok({ ...full, email: `${box}@acme.com` }).warnings).toContain("shared_mailbox");
    }
    expect(ok(full).warnings).not.toContain("shared_mailbox");
  });

  it("flags personal mail domains and never reports a domain mismatch for them", () => {
    expect(ok({ ...full, email: "ann@gmail.com" }).warnings).toEqual(["personal_domain"]);
  });

  it("flags an email domain that doesn't match the website, allowing subdomains", () => {
    expect(ok({ ...full, email: "ann@other.com" }).warnings).toEqual(["domain_mismatch"]);
    expect(ok({ ...full, email: "ann@eu.acme.com" }).warnings).toEqual([]);
    expect(ok({ ...full, website: "https://www.acme.com/careers" }).warnings).toEqual([]);
    expect(ok({ ...full, website: "careers.acme.com" }).warnings).toEqual([]);
  });

  it("flags formula characters but keeps the text as written", () => {
    const c = ok({ ...full, company: "=HYPERLINK(\"x\")" });
    expect(c.company).toBe("=HYPERLINK(\"x\")");
    expect(c.warnings).toEqual(["formula_start"]);
  });
});

describe("normalizeWebAddress", () => {
  it.each([
    ["acme.com", "https://acme.com/"],
    ["www.acme.com/careers", "https://www.acme.com/careers"],
    ["http://Acme.com", "http://acme.com/"],
    ["https://acme.co.uk/about?x=1", "https://acme.co.uk/about?x=1"],
  ])("%s → %s", (raw, url) => expect(normalizeWebAddress(raw)).toBe(url));

  it.each(["acme", "ftp://acme.com", "javascript:alert(1)", "https://user:pw@acme.com", "acme .com", "localhost", "http://10.0.0.1", ""])(
    "rejects %j",
    (raw) => expect(normalizeWebAddress(raw)).toBeNull(),
  );
});

describe("validateRows", () => {
  it("rejects later duplicates (case-insensitive) as duplicates of the first row", () => {
    const out = validateRows([
      { row: 2, input: { email: "Ann@acme.com" } },
      { row: 3, input: { email: "bad" } },
      { row: 4, input: { email: " ann@ACME.com" } },
      { row: 5, input: { email: "ann@acme.com" } },
    ]);
    expect(out.map((r) => (r.verdict.ok ? "ok" : r.verdict.reject))).toEqual([
      "ok",
      { code: "invalid_format" },
      { code: "duplicate_in_file", firstRow: 2 },
      { code: "duplicate_in_file", firstRow: 2 },
    ]);
  });
});

describe("messages", () => {
  it("explains every rejection", () => {
    expect(rejectMessage({ code: "invalid_format" }, " bob@acme ")).toBe('"bob@acme" isn\'t a valid email format.');
    expect(rejectMessage({ code: "duplicate_in_file", firstRow: 12 })).toBe("Duplicate of row 12.");
    expect(rejectMessage({ code: "no_email" })).toBe("No email address.");
  });
  it("explains every warning", () => {
    for (const w of ["no_name", "no_company", "bad_website", "bad_profile_url", "shared_mailbox", "personal_domain", "domain_mismatch", "formula_start"] as const) {
      expect(warningMessage(w)).toMatch(/\.$/);
    }
  });
});

describe("company grouping (§5.3)", () => {
  it("normalises company names", () => {
    expect(normalizeCompanyName("Acme, Inc.")).toBe("acme");
    expect(normalizeCompanyName("ACME GmbH")).toBe("acme");
    expect(normalizeCompanyName("Café Ltd")).toBe("cafe");
    expect(normalizeCompanyName("Smith & Sons LLC")).toBe("smith and sons");
    expect(normalizeCompanyName("Inc.")).toBe("");
  });

  it("uses the website host, work email domain and company name as keys", () => {
    expect(companyKeys({ email: "a@acme.com", website: "https://www.acme.com/", company: "Acme Inc" })).toEqual(["d:acme.com", "n:acme"]);
    expect(companyKeys({ email: "a@gmail.com", company: "Freelance" })).toEqual([]);
    expect(companyKeys({ email: "a@acme.io", website: "https://acme.com/" })).toEqual(["d:acme.com", "d:acme.io"]);
  });

  it("groups contacts sharing any key and labels the group", () => {
    const groups = groupByCompany([
      { email: "a@acme.com" },
      { email: "b@gmail.com", company: "Acme, Inc." },
      { email: "c@beta.io" },
      { email: "d@other.org", company: "ACME", website: "acme.com" },
      { email: "e@gmail.com" },
      { email: "f@yahoo.com" },
    ]);
    expect(groups).toEqual([{ members: [0, 1, 3], label: "acme.com" }]);
  });

  it("never groups people by a personal mail domain or a non-company cell", () => {
    expect(groupByCompany([{ email: "a@gmail.com", company: "Self-employed" }, { email: "b@gmail.com", company: "self employed" }])).toEqual([]);
  });

  it("labels name-only groups by the company as written", () => {
    expect(groupByCompany([{ email: "a@gmail.com", company: "Beta Labs" }, { email: "b@outlook.com", company: "beta labs ltd" }])).toEqual([
      { members: [0, 1], label: "Beta Labs" },
    ]);
  });
});
