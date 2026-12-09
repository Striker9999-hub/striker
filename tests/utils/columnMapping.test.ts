import { describe, expect, it } from "vitest";
import {
  applyMapping,
  detectMapping,
  fieldForColumn,
  headerSignature,
  normalizeHeader,
  restoreMapping,
  rememberable,
  withRequired,
  setField,
  roleOf,
  setRole,
} from "@/utils/columnMapping";
import { readyEmailOf } from "@/utils/contactRules";

describe("normalizeHeader", () => {
  it("ignores case, spaces, underscores, dashes and punctuation", () => {
    expect(normalizeHeader(" E-Mail ")).toBe("email");
    expect(normalizeHeader("First_Name")).toBe("firstname");
    expect(normalizeHeader("LinkedIn URL")).toBe("linkedinurl");
    expect(normalizeHeader("Company (name):")).toBe("companyname");
  });
});

describe("detectMapping", () => {
  it("maps the usual export headers", () => {
    const headers = ["First Name", "Last Name", "Email", "Company", "Job Title", "Website", "LinkedIn URL", "Notes"];
    expect(detectMapping(headers, [])).toEqual({
      mapping: { firstName: 0, lastName: 1, email: 2, company: 3, title: 4, website: 5, profileUrl: 6 },
      emailFromValues: false,
      confident: true,
    });
  });

  it("maps Name to Full name and leaves unknown columns ignored", () => {
    const { mapping } = detectMapping(["Name", "E-mail address", "Organisation", "Phone"], []);
    expect(mapping).toEqual({ fullName: 0, email: 1, company: 2 });
    expect(fieldForColumn(mapping, 3)).toBeNull();
  });

  it("prefers the better synonym, then the leftmost column", () => {
    expect(detectMapping(["Work Email", "Email"], []).mapping).toEqual({ email: 1 });
    expect(detectMapping(["Email", "email"], []).mapping).toEqual({ email: 0 });
    expect(detectMapping(["Domain", "Website"], []).mapping).toEqual({ website: 1 });
  });

  it("matches headers that contain a telling word", () => {
    expect(detectMapping(["Contact Email Address", "Person Linkedin Url", "Company Website Link"], []).mapping).toEqual({
      email: 0,
      profileUrl: 1,
      website: 2,
    });
  });

  it("suggests Email from the values when no header says so", () => {
    const rows = [
      ["Ann", "ann@acme.com"],
      ["Bob", "bob@beta.io"],
      ["Cy", ""],
      ["Di", "di@gamma.org"],
      ["Ed", "ed@delta.net"],
      ["Flo", "not given"],
    ];
    expect(detectMapping(["Who", "Reach at"], rows)).toEqual({ mapping: { email: 1 }, emailFromValues: true, confident: true });
  });

  it("needs at least 80 % addresses to suggest a column", () => {
    const rows = [["ann@acme.com"], ["bob@beta.io"], ["x"], ["y"]];
    expect(detectMapping(["Col"], rows)).toEqual({ mapping: {}, emailFromValues: false, confident: false });
  });

  it("lets the values override a header guess", () => {
    const rows = [["ann@acme.com", "Acme"], ["bob@beta.io", "Beta"]];
    expect(detectMapping(["Contact", "Company"], rows).mapping).toEqual({ email: 0, company: 1 });
  });
});

describe("setField", () => {
  it("keeps the mapping one-to-one", () => {
    let m = setField({}, "email", 0);
    m = setField(m, "fullName", 1);
    expect(setField(m, "company", 1)).toEqual({ email: 0, company: 1 });
    expect(setField(m, "email", 2)).toEqual({ email: 2, fullName: 1 });
    expect(setField(m, "fullName", null)).toEqual({ email: 0 });
  });
});

describe("remembered mappings", () => {
  it("signs a header set regardless of order and spelling", () => {
    expect(headerSignature(["Email", "First Name"])).toBe(headerSignature(["first_name", "EMAIL"]));
    expect(headerSignature(["Email"])).not.toBe(headerSignature(["Email", "Name"]));
  });

  it("restores only a mapping that fits the headers and has Email", () => {
    const headers = ["a", "b", "c"];
    expect(restoreMapping({ email: "c", company: "a" }, headers)).toEqual({ email: 2, company: 0 });
    expect(restoreMapping({ email: "d" }, headers)).toBeNull();
    expect(restoreMapping({ company: "a" }, headers)).toBeNull();
    expect(restoreMapping("x", headers)).toBeNull();
    expect(restoreMapping({ email: "a", company: "a" }, headers)).toBeNull(); // collapses to company only
  });

  it("ignores mappings saved as column numbers (they broke when columns moved)", () => {
    expect(restoreMapping({ email: 2, company: 0 }, ["a", "b", "c"])).toBeNull();
  });

  it("maps by header name, so the same columns in another order still match", () => {
    const first = ["Email", "Company", "First Name"];
    const saved = rememberable({ email: 0, company: 1, firstName: 2 }, first);
    expect(restoreMapping(saved, ["First Name", "Email", "Company"])).toEqual({ firstName: 0, email: 1, company: 2 });
  });

  it("adds a required field the remembered mapping lacks when its column is free", () => {
    // An old choice ignored "First Name": detection brings it back.
    expect(withRequired({ email: 0 }, { email: 0, firstName: 2 })).toEqual({ email: 0, firstName: 2 });
    // The column already feeds another field: left as chosen.
    expect(withRequired({ email: 0, company: 2 }, { email: 0, firstName: 2 })).toEqual({ email: 0, company: 2 });
  });
});

describe("re-import headers (9 Dec 2026)", () => {
  it("maps Company site to Company website and a long First Name header to First name", () => {
    expect(detectMapping(["Email", "Company site", "Contact First Name"], []).mapping).toEqual({ email: 0, website: 1, firstName: 2 });
    expect(detectMapping(["Email", "First Name", "Company", "Company site"], []).mapping).toEqual({ email: 0, firstName: 1, company: 2, website: 3 });
  });
});

describe("applyMapping", () => {
  it("reads only mapped cells", () => {
    expect(applyMapping({ email: 2, fullName: 0 }, ["Ann Lee", "secret note", "ann@acme.com"])).toEqual({
      email: "ann@acme.com",
      fullName: "Ann Lee",
    });
    expect(applyMapping({ email: 5 }, ["x"])).toEqual({ email: "" });
  });
});

describe("detectMapping: location and time zone columns", () => {
  it("maps Location, City, State, Country and Time Zone, but not company locations", () => {
    const headers = ["Email", "City", "State", "Country", "Time Zone", "Company City", "Company Country", "Location"];
    expect(detectMapping(headers, []).mapping).toEqual({ email: 0, city: 1, region: 2, country: 3, timeZone: 4, location: 7 });
  });
  it("accepts province and person-prefixed headers", () => {
    expect(detectMapping(["Email", "Province", "Person Country", "TZ"], []).mapping).toEqual({ email: 0, region: 1, country: 2, timeZone: 3 });
  });
});

describe("flexible files (11 Dec 2026)", () => {
  it("knows other names for Subject, Body and Email, in any order", () => {
    expect(detectMapping(["Topic", "Mail text", "Recipient"], []).mapping).toEqual({ subject: 0, body: 1, email: 2 });
    expect(detectMapping(["Message", "E-mail address", "Content"], []).mapping).toMatchObject({ email: 1, body: 0, bodyMore: [2] });
    expect(detectMapping(["Content", "Email"], []).mapping).toEqual({ body: 0, email: 1 });
  });

  it("reads Title as the subject only in a file with bodies", () => {
    expect(detectMapping(["Email", "Title", "Body"], []).mapping).toEqual({ email: 0, subject: 1, body: 2 });
    expect(detectMapping(["Email", "Title", "Body", "Position"], []).mapping).toEqual({ email: 0, subject: 1, body: 2, title: 3 });
    expect(detectMapping(["Email", "Title"], []).mapping).toEqual({ email: 0, title: 1 });
  });

  it("joins a body split across columns in order, with blank lines", () => {
    const headers = ["Email", "Subject", "Paragraph 1", "Paragraph 2", "Paragraph 3"];
    const m = detectMapping(headers, []).mapping;
    expect(m).toEqual({ email: 0, subject: 1, body: 2, bodyMore: [3, 4] });
    expect(applyMapping(m, ["a@b.example", "Hi", "Hi Ann,", " I liked it. ", "Best,"], headers).body).toBe("Hi Ann,\n\nI liked it.\n\nBest,");
  });

  it("splits a body that starts with a Subject line", () => {
    expect(readyEmailOf({ body: "Subject: Your robots\nHi Ann,\n\nBest," })).toEqual({ ready: { subject: "Your robots", body: "Hi Ann,\n\nBest," } });
    expect(readyEmailOf({ subject: "Mine", body: "subject:  Other\n\nHi" })).toEqual({ ready: { subject: "Mine", body: "Hi" } });
  });

  it("keeps extra columns as contact info, or ignores them", () => {
    let m = detectMapping(["Email", "Phone", "Notes"], []).mapping;
    m = setRole(m, 1, "keep");
    expect(roleOf(m, 1)).toBe("keep");
    expect(roleOf(m, 2)).toBeNull();
    expect(applyMapping(m, ["a@b.example", "555", "x"], ["Email", "Phone", "Notes"]).extra).toEqual([["Phone", "555"]]);
    // A column has one role: making it a field drops "keep".
    m = setRole(m, 1, "company");
    expect(m).toEqual({ email: 0, company: 1 });
    // Remembered by header name.
    const saved = rememberable(setRole(m, 2, "keep"), ["Email", "Phone", "Notes"]);
    expect(restoreMapping(saved, ["Notes", "Email", "Phone"])).toEqual({ email: 1, company: 2, keep: [0] });
  });

  it("isn't confident with long text it can't place or half an email", () => {
    const long = "Hi Ann,\n\nI saw your launch and wanted to ask whether you are hiring engineers this spring.";
    expect(detectMapping(["Email", "Blurb"], [["a@b.example", long]]).confident).toBe(false);
    expect(detectMapping(["Email", "Subject"], [["a@b.example", "Hi"]]).confident).toBe(false);
    expect(detectMapping(["Email", "Body"], [["a@b.example", "Subject: Hi\nHello"]]).confident).toBe(true);
    expect(detectMapping(["Email", "Body"], [["a@b.example", "Hello"]]).confident).toBe(false);
    expect(detectMapping(["Email", "Subject", "Body"], [["a@b.example", "Hi", long]]).confident).toBe(true);
  });
});
