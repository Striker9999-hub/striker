import { describe, expect, it } from "vitest";
import { checkIdentity, findPerson, namesMatch } from "@/utils/identity";
import type { ParsedPage, SiteRead } from "@/utils/siteReader";

const home = (over: Partial<ParsedPage>): ParsedPage => ({ url: "https://acme.example/", title: "", names: [], text: "", links: [], ...over });
const site = (h: ParsedPage, extraText = ""): SiteRead => ({
  ok: true,
  domain: "acme.example",
  home: h,
  pages: [{ url: h.url, kind: "home", title: h.title, text: h.text }, ...(extraText ? [{ url: "https://acme.example/about", kind: "about" as const, title: "", text: extraText }] : [])],
  skipped: [],
  retrievedAt: "2026-12-06T12:00:00.000Z",
});
const LONG = "We build warehouse robots for mid-sized logistics companies across Europe. ".repeat(4);

describe("namesMatch (R6)", () => {
  it.each([
    ["Acme Robotics, Inc.", "ACME ROBOTICS"],
    ["Acme Robotics GmbH", "Acme-Robotics"],
    ["Acme Robotics Pty Ltd", "AcmeRobotics"],
    ["Acme Robotics International Corp.", "Acme"],
    ["Acme Co.", "acme"],
    ["Société Générale", "Societe Generale"],
    ["Acme Robotics", "Acme Robotics Platform"],
  ])("%j matches %j", (a, b) => expect(namesMatch(a, b)).toBe("name"));

  it("accepts initials", () => expect(namesMatch("International Business Machines", "IBM")).toBe("initials"));

  it.each([
    ["Acme Robotics", "Robotics"],
    ["Acme Robotics", "Beta"],
    ["Ab Analytics", "Ab"],
    ["Acme", "Inc."],
  ])("%j does not match %j", (a, b) => expect(namesMatch(a, b)).toBeNull());
});

describe("checkIdentity", () => {
  const ok = (names: string[], text = LONG) => checkIdentity({ companyName: "Acme Robotics GmbH", domain: "acme.example", site: site(home({ names, text })) });

  it("passes on a homepage name, including a shorter form", () => {
    expect(ok(["Acme Robotics"])).toEqual({ ok: true, matchedBy: "name", matched: "Acme Robotics" });
    expect(ok(["Home", "Acme"])).toMatchObject({ ok: true, matched: "Acme" });
  });

  it("passes when the full name is near the top of the text", () => {
    expect(ok(["Welcome"], `Welcome to Acme Robotics. ${LONG}`)).toMatchObject({ ok: true, matchedBy: "text" });
  });

  it("holds when the name isn't there", () => expect(ok(["Beta Logistics"])).toEqual({ ok: false, reason: "name_not_found" }));

  it("holds parked domains", () => {
    expect(ok(["Acme Robotics"], "This domain is for sale! Make an offer.")).toEqual({ ok: false, reason: "parked" });
  });

  it("holds near-empty homepages it can't check, but passes a thin one that names the company", () => {
    expect(ok(["Loading"], "Loading…")).toEqual({ ok: false, reason: "empty" });
    expect(ok(["Acme Robotics"], "Loading…")).toMatchObject({ ok: true });
  });

  it("holds a cross-domain redirect, naming where it went", () => {
    const r = checkIdentity({ companyName: "Acme", domain: "acme.example", site: { ok: false, domain: "acme.example", kind: "off_site", redirectedTo: "acme-holdings.example", retrievedAt: "" } });
    expect(r).toEqual({ ok: false, reason: "redirected", detail: "acme-holdings.example" });
  });

  it("uses the domain's first label when the list has no company name", () => {
    expect(checkIdentity({ companyName: "acme.example", domain: "acme.example", site: site(home({ names: ["ACME"], text: LONG })) })).toMatchObject({ ok: true });
  });
});

describe("findPerson", () => {
  const pages = [
    { url: "https://acme.example/", text: "Robots for warehouses." },
    { url: "https://acme.example/team", text: "Our team\nAnn Lee — CTO, leads the routing group.\nBob Ray, Sales" },
    { url: "https://acme.example/blog/1", text: "A post by Ann B. Lee about route planning in Rust." },
  ];

  it("finds first and last name, with an optional middle initial", () => {
    expect(findPerson("Ann Lee", pages)).toEqual([
      { url: "https://acme.example/team", quote: "Ann Lee — CTO, leads the routing group." },
      { url: "https://acme.example/blog/1", quote: "A post by Ann B. Lee about route planning in Rust." },
    ]);
  });

  it("needs both names and whole words", () => {
    expect(findPerson("Ann", pages)).toEqual([]);
    expect(findPerson("Ann Le", pages)).toEqual([]);
  });

  it("trims long lines around the name", () => {
    const text = `${"word ".repeat(100)}Ann Lee joined us.${" more".repeat(100)}`;
    const [m] = findPerson("Ann Lee", [{ url: "u", text }]);
    expect(m!.quote.length).toBeLessThanOrEqual(300);
    expect(m!.quote).toContain("Ann Lee joined us.");
  });
});
