import { describe, expect, it } from "vitest";
import {
  companyDomainFor,
  groupCompanies,
  isBlockedSite,
  isJobBoard,
  isSocialSite,
  onDomain,
  registrableDomain,
  typedWebsiteDomain,
  type GroupableContact,
} from "@/utils/researchDomains";

const c = (over: Partial<GroupableContact> & { email: string }): GroupableContact => ({ listId: "L1", id: over.email, ...over });

describe("registrableDomain", () => {
  it.each([
    ["acme.com", "acme.com"],
    ["www.acme.com", "acme.com"],
    ["eu.careers.acme.com", "acme.com"],
    ["shop.acme.co.uk", "acme.co.uk"],
    ["acme.co.uk", "acme.co.uk"],
    ["ACME.com.au.", "acme.com.au"],
    ["acme.io", "acme.io"],
  ])("%s → %s", (host, d) => expect(registrableDomain(host)).toBe(d));

  it("onDomain matches the domain and its subdomains only", () => {
    expect(onDomain("blog.acme.com", "acme.com")).toBe(true);
    expect(onDomain("acme.com", "acme.com")).toBe(true);
    expect(onDomain("notacme.com", "acme.com")).toBe(false);
  });
});

describe("blocked sites", () => {
  it.each(["linkedin.com", "www.linkedin.com", "de.linkedin.com", "x.com", "github.com"])("%s is social", (h) => expect(isSocialSite(h)).toBe(true));
  it.each(["boards.greenhouse.io", "jobs.lever.co", "acme.recruitee.com"])("%s is a job board", (h) => expect(isJobBoard(h)).toBe(true));
  it("company sites are not blocked", () => {
    expect(isBlockedSite("acme.com")).toBe(false);
    expect(isBlockedSite("box.com")).toBe(false);
  });
});

describe("companyDomainFor", () => {
  it("prefers the website column", () => expect(companyDomainFor({ email: "a@mail.acme.com", website: "https://www.acme-robotics.com/about" })).toEqual({ domain: "acme-robotics.com", source: "website" }));
  it("falls back to the work email domain", () => expect(companyDomainFor({ email: "a@eu.acme.com" })).toEqual({ domain: "acme.com", source: "email" }));
  it("never uses a personal mailbox", () => expect(companyDomainFor({ email: "a@gmail.com" })).toEqual({ domain: null, reason: "no_website" }));
  it("skips a LinkedIn 'website' and uses the email domain", () =>
    expect(companyDomainFor({ email: "a@acme.com", website: "linkedin.com/company/acme" })).toEqual({ domain: "acme.com", source: "email" }));
  it("reports a blocked site when nothing else is left", () =>
    expect(companyDomainFor({ email: "a@gmail.com", website: "https://boards.greenhouse.io/acme" })).toEqual({ domain: null, reason: "blocked_site" }));
});

describe("groupCompanies", () => {
  const contacts = [
    c({ email: "ann@acme.com", company: "Acme", firstName: "Ann", lastName: "Lee", title: "CTO" }),
    c({ email: "bob@acme.com", company: "Acme Inc.", fullName: "Bob Ray" }),
    c({ email: "cy@beta.io", company: "Beta", website: "beta.io" }),
    c({ email: "di@gmail.com", company: "Gamma GmbH" }),
    c({ email: "ed@hotmail.com", company: "Gamma" }),
    c({ email: "fi@yahoo.com" }),
    c({ email: "gus@delta.com", company: "Delta", website: "deltagroup.com" }),
  ];

  it("groups by domain, then by company name, then alone, in CSV order (first contact)", () => {
    const g = groupCompanies(contacts);
    expect(g.map((x) => [x.key, x.domain, x.contacts.length])).toEqual([
      ["acme.com", "acme.com", 2],
      ["beta.io", "beta.io", 1],
      ["name:gamma", null, 2],
      ["email:fi@yahoo.com", null, 1],
      ["deltagroup.com", "deltagroup.com", 1],
    ]);
    const acme = g[0]!;
    expect(acme.name).toBe("Acme");
    expect(acme.source).toBe("email");
    expect(acme.contacts[0]).toEqual({ listId: "L1", contactId: "ann@acme.com", email: "ann@acme.com", name: "Ann Lee", title: "CTO" });
    expect(g[2]!.problem).toBe("no_website");
  });

  it("flags a website / email mismatch", () => {
    const g = groupCompanies(contacts);
    expect(g.find((x) => x.key === "deltagroup.com")!.mismatch).toBe(true);
    expect(g.find((x) => x.key === "beta.io")!.mismatch).toBe(false);
  });

  it("uses the website for a personal email, with no mismatch", () => {
    const g = groupCompanies([
      { listId: "L", id: "1", email: "ann@gmail.com", company: "Acme", website: "https://www.acme.com/jobs" },
      { listId: "L", id: "2", email: "bo@Outlook.com", company: "Acme", website: "acme.com" },
    ]);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ key: "acme.com", domain: "acme.com", source: "website", mismatch: false });
  });

  it("applies overrides: a typed website, or No website", () => {
    const g = groupCompanies(contacts, { "name:gamma": "gamma.de", "beta.io": null });
    const gamma = g.find((x) => x.key === "name:gamma")!;
    expect(gamma).toMatchObject({ domain: "gamma.de", source: "override" });
    expect(gamma.problem).toBeUndefined();
    expect(g.find((x) => x.key === "beta.io")).toMatchObject({ domain: null, problem: "set_to_none" });
  });

  it("merges two groups an override points at the same domain", () => {
    const g = groupCompanies(contacts, { "name:gamma": "acme.com" });
    expect(g.find((x) => x.domain === "acme.com")!.contacts).toHaveLength(4);
  });
});

describe("typedWebsiteDomain", () => {
  it("accepts a bare or full address", () => {
    expect(typedWebsiteDomain("www.acme.co.uk/en")).toEqual({ ok: true, domain: "acme.co.uk" });
    expect(typedWebsiteDomain("https://shop.acme.com")).toEqual({ ok: true, domain: "acme.com" });
  });
  it("refuses social sites, job boards and non-addresses", () => {
    expect(typedWebsiteDomain("linkedin.com/company/acme").ok).toBe(false);
    expect(typedWebsiteDomain("jobs.lever.co/acme").ok).toBe(false);
    expect(typedWebsiteDomain("not a site").ok).toBe(false);
  });
});
