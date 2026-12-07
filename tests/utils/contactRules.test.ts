import { describe, expect, it } from "vitest";
import { isValidEmail as senderIsValidEmail } from "@/shared/email";
import {
  type ContactInput,
  companyKeys,
  emailProblem,
  infoMessage,
  locationNote,
  readEmailCell,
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
    ["a@x.com; b@y.com", "multiple_emails"],
    ["Ann <a@x.com>, Bob <b@y.com>", "multiple_emails"],
    ["mailto:a@x.com,b@y.com", "multiple_emails"],
    ["a@x.com, b@y.com", "multiple_emails"],
    ["a@x.com b@y.com", "multiple_emails"],
    ["bob@acme", "invalid_format"],
    ["bob acme.com", "invalid_format"],
    ["bob @acme.com", "invalid_format"],
    ["bob@acme.com;", "invalid_format"],
    ["Bob <bob@acme>", "invalid_format"],
    ["Bob <bob@acme.com", "invalid_format"],
    ["mailto:", "invalid_format"],
    ["noreply@acme.com", "noreply"],
    ["No-Reply@acme.com", "noreply"],
    ["donotreply+x@acme.com", "noreply"],
    ["Acme <noreply@acme.com>", "noreply"],
    ["mailto:no-reply@acme.com", "noreply"],
  ])("%j → %s", (value, code) => {
    expect(emailProblem(value)).toBe(code);
  });

  it("never repairs: a likely typo is accepted exactly as written", () => {
    expect(emailProblem("bob@gmial.com")).toBeNull();
    expect(ok({ email: "Bob.Smith@Gmial.com" })).toMatchObject({ email: "bob.smith@gmial.com", emailRaw: "Bob.Smith@Gmial.com" });
  });

  it("keeps the address as written (only trimmed) and compares it lower-cased", () => {
    expect(ok({ email: " J.Doe+jobs@Example.ORG " })).toMatchObject({ email: "j.doe+jobs@example.org", emailRaw: "J.Doe+jobs@Example.ORG" });
    // Invisible characters copying can add at either end count as spaces.
    expect(ok({ email: "\u200Bann@acme.com\uFEFF\u00A0" })).toMatchObject({ emailRaw: "ann@acme.com" });
  });

  it("uses exactly the sender's format rule for plain addresses", () => {
    for (const v of ["a@b.co", "a@b.c", "a.b@c-d.io", "a@@b.com", "a@b", "x".repeat(250) + "@b.com", "a b@c.com"]) {
      expect(emailProblem(v) === null).toBe(senderIsValidEmail(v));
    }
  });
});

describe("readEmailCell: name and mailto forms", () => {
  it.each([
    ["Bob Smith <Bob@Acme.com>", "Bob@Acme.com", "Bob Smith"],
    ['"Smith, Bob" <bob@acme.com>', "bob@acme.com", "Smith, Bob"],
    ["Bob<bob@acme.com>", "bob@acme.com", "Bob"],
    ["< bob@acme.com >", "bob@acme.com", undefined],
    ["<bob@acme.com>", "bob@acme.com", undefined],
    ["mailto:Bob@Acme.com", "Bob@Acme.com", undefined],
    ["MAILTO:bob@acme.com?subject=Hi", "bob@acme.com", undefined],
  ])("%j → %s", (cell, address, displayName) => {
    expect(readEmailCell(cell)).toEqual(displayName ? { ok: true, address, extracted: true, displayName } : { ok: true, address, extracted: true });
  });

  it("imports the exact address with a note showing the original text", () => {
    const c = ok({ email: " Bob Smith <Bob@Acme.com> ", company: "Acme" });
    expect(c).toMatchObject({ email: "bob@acme.com", emailRaw: "Bob@Acme.com", emailCell: "Bob Smith <Bob@Acme.com>", info: ["address_extracted"] });
    expect(infoMessage("address_extracted", c)).toBe('Address taken from "Bob Smith <Bob@Acme.com>".');
    expect(ok({ email: "bob@acme.com" })).not.toHaveProperty("emailCell");
  });

  it("uses the name from the cell only when every name column is empty", () => {
    expect(ok({ email: "Bob Smith <bob@acme.com>" })).toMatchObject({ fullName: "Bob Smith", warnings: ["no_company"] });
    expect(ok({ email: "Bob Smith <bob@acme.com>", firstName: "Robert" })).toMatchObject({ firstName: "Robert" });
    expect(ok({ email: "Bob Smith <bob@acme.com>", firstName: "Robert" })).not.toHaveProperty("fullName");
    expect(ok({ email: "Bob Smith <bob@acme.com>", fullName: " " })).toMatchObject({ fullName: "Bob Smith" });
    expect(ok({ email: "<bob@acme.com>" }).warnings).toContain("no_name");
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
      info: [],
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

  it("labels personal addresses neutrally, never as a warning or a domain mismatch", () => {
    const c = ok({ ...full, email: "ann@gmail.com" });
    expect(c.warnings).toEqual([]);
    expect(c.info).toEqual(["personal_address"]);
    expect(infoMessage("personal_address", c)).toBe("Personal address.");
  });

  it("never flags a domain mismatch for a personal address with a Website column", () => {
    for (const email of ["ann@gmail.com", "ann@Outlook.com", "ann@hotmail.co.uk", "ann@icloud.com", "ann@proton.me", "ann@yahoo.com"]) {
      const c = ok({ ...full, email, website: "https://www.acme.com/" });
      expect(c.warnings).not.toContain("domain_mismatch");
      expect(c.info).toContain("personal_address");
      expect(c.website).toBeTruthy();
    }
    // A work address on another domain still warns.
    expect(ok({ ...full, email: "ann@other.com", website: "https://www.acme.com/" }).warnings).toEqual(["domain_mismatch"]);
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

describe("validateRows: duplicates across forms", () => {
  it("compares the address case-insensitively, whatever form it was written in", () => {
    const out = validateRows([
      { row: 2, input: { email: "Ann Lee <Ann@Acme.com>" } },
      { row: 3, input: { email: "mailto:ann@ACME.com" } },
      { row: 4, input: { email: " ann@acme.com " } },
    ]);
    expect(out.map((r) => (r.verdict.ok ? r.verdict.contact.emailRaw : r.verdict.reject))).toEqual([
      "Ann@Acme.com",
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
    for (const w of ["no_name", "no_company", "bad_website", "bad_profile_url", "shared_mailbox", "domain_mismatch", "formula_start"] as const) {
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

describe("validateContact: time zones (§3.1)", () => {
  it("stores the zone from the location, with its source", () => {
    expect(ok({ email: "a@acme.de", fullName: "Ann", location: "Berlin, Germany", company: "Acme" })).toMatchObject({
      location: "Berlin, Germany",
      timeZone: "Europe/Berlin",
      timeZoneSource: "location",
      warnings: [],
    });
  });

  it("joins City, State and Country, and lets a valid Time zone column win", () => {
    expect(ok({ email: "a@acme.com", city: "Austin", region: "TX", country: "USA", company: "Acme" })).toMatchObject({
      location: "Austin, TX, USA",
      timeZone: "America/Chicago",
      timeZoneSource: "location",
    });
    expect(ok({ email: "a@acme.com", city: "Austin", region: "TX", timeZone: "America/Denver", company: "Acme" })).toMatchObject({
      timeZone: "America/Denver",
      timeZoneSource: "time_zone",
    });
  });

  it("warns, with the reason, when the location doesn't settle a zone", () => {
    const c = ok({ email: "a@acme.com", fullName: "Ann", location: "Texas", company: "Acme" });
    expect(c).not.toHaveProperty("timeZone");
    expect(c.warnings).toEqual(["location_unclear"]);
    expect(locationNote(c)).toBe('"Texas" spans more than one time zone; add a city to pin it down. The list default applies.');
  });

  it("a multi-zone country alone gets its main zone, marked as such, with no warning (FR03)", () => {
    expect(ok({ email: "a@acme.es", fullName: "Ann", country: "Spain", company: "Acme" })).toMatchObject({
      location: "Spain",
      timeZone: "Europe/Madrid",
      timeZoneSource: "country_main",
      warnings: [],
    });
    // A region that spans zones is still not a guess.
    expect(ok({ email: "a@acme.com", fullName: "Ann", region: "Texas", country: "USA", company: "Acme" }).warnings).toEqual(["location_unclear"]);
  });

  it("has no zone and no warning without location columns", () => {
    const c = ok({ email: "a@acme.com", fullName: "Ann", company: "Acme" });
    expect(c).not.toHaveProperty("timeZone");
    expect(c).not.toHaveProperty("location");
    expect(c.warnings).toEqual([]);
  });

  it("flags formula characters in a location", () => {
    expect(ok({ email: "a@acme.com", company: "Acme", location: "=Berlin" }).warnings).toContain("formula_start");
  });
});
