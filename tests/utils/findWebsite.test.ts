import { describe, expect, it } from "vitest";
import { COUNTRY_DOMAINS } from "@/utils/countryDomains";
import {
  countryEnding,
  isCommonName,
  judgeCandidate,
  nameAsDomain,
  nameForms,
  notSearched,
  overallResult,
  websiteCandidates,
} from "@/utils/findWebsite";
import { countryOf } from "@/utils/timeZones";
import { COUNTRIES } from "@/utils/tzData";

describe("countryOf (never guessed)", () => {
  it.each([
    ["London, UK", "United Kingdom"],
    ["Berlin, Germany", "Germany"],
    ["Sydney, NSW", "Australia"],
    ["Austin, TX", "United States"],
    ["Singapore", "Singapore"],
    ["Atlanta, Georgia", "United States"],
    ["Tbilisi, Georgia", "Georgia"],
  ])("%s → %s", (text, country) => expect(countryOf(text)).toBe(country));

  it.each(["Berlin", "Georgia", "", "Somewhere nice", undefined])("%s → null", (text) => expect(countryOf(text)).toBeNull());

  it("every country ending is keyed by a real display name", () => {
    const names = new Set(COUNTRIES.map((c) => c.names[0]));
    for (const k of Object.keys(COUNTRY_DOMAINS)) expect(names.has(k), k).toBe(true);
  });
});

describe("candidates (§2)", () => {
  it("one word: .com .ai .io .co", () => expect(websiteCandidates("Tailscale Inc.")).toEqual(["tailscale.com", "tailscale.ai", "tailscale.io", "tailscale.co"]));

  it("adds the country ending", () => {
    expect(websiteCandidates("Tailscale", "co.uk")).toEqual(["tailscale.com", "tailscale.ai", "tailscale.io", "tailscale.co", "tailscale.co.uk"]);
    expect(websiteCandidates("Tailscale", "co")).toHaveLength(4);
  });

  it("several words: joined, then hyphenated; at most 8", () => {
    const c = websiteCandidates("Acme Robotics GmbH", "de");
    expect(c).toEqual(["acmerobotics.com", "acmerobotics.ai", "acmerobotics.io", "acmerobotics.co", "acmerobotics.de", "acme-robotics.com", "acme-robotics.ai", "acme-robotics.io"]);
  });

  it("a name written as a domain is tried as is, alone", () => {
    expect(nameAsDomain("Fly.io")).toBe("fly.io");
    expect(websiteCandidates("Fly.io")).toEqual(["fly.io"]);
    expect(websiteCandidates("Linear.app")).toEqual(["linear.app"]);
  });

  it("no candidates for short or non-Latin names, or social sites", () => {
    expect(nameForms("AB")).toEqual([]);
    expect(websiteCandidates("株式会社")).toEqual([]);
    expect(websiteCandidates("linkedin.com")).toEqual([]);
  });

  it("country ending from the first location that names a country", () => {
    expect(countryEnding([undefined, "Berlin", "Leeds, UK"])).toBe("co.uk");
    expect(countryEnding(["Austin, TX"])).toBeNull();
    expect(countryEnding(["Berlin"])).toBeNull();
  });
});

describe("common names (§4)", () => {
  it.each(["Linear", "Notion", "Bright Data", "Blue Ocean Labs"])("%s is common", (n) => expect(isCommonName(n)).toBe(true));
  it.each(["Tailscale", "37signals", "Fly.io", "Acme Robotics", "Plausible Analytics"])("%s is not", (n) => expect(isCommonName(n)).toBe(false));
});

describe("which companies are looked for", () => {
  const base = { key: "name:tailscale", domain: null, problem: "no_website" as const, name: "Tailscale" };
  it("a named company with no website", () => expect(notSearched(base)).toBeNull());
  it("a website from the list, or the user's No website", () => {
    expect(notSearched({ ...base, domain: "tailscale.com", problem: undefined })).toBe("has_website");
    expect(notSearched({ ...base, problem: "set_to_none" })).toBe("has_website");
  });
  it("no real name", () => {
    expect(notSearched({ ...base, key: "email:x@gmail.com", name: "x@gmail.com" })).toBe("no_name");
    expect(notSearched({ ...base, key: "name:freelance", name: "Freelance" })).toBe("no_name");
  });
  it("common names never (W8)", () => expect(notSearched({ ...base, key: "name:linear", name: "Linear" })).toBe("common"));
});

describe("judging a candidate (§3)", () => {
  const ok = (matched: string, matchedBy: "name" | "text" | "initials" = "name") => ({ ok: true as const, matchedBy, matched });
  it("exact: full name, domain built from it", () => {
    expect(judgeCandidate("Acme Robotics GmbH", "acmerobotics.com", ok("Acme Robotics"))).toBe("exact");
    expect(judgeCandidate("Acme Robotics", "acme-robotics.io", ok("ACME ROBOTICS Inc."))).toBe("exact");
    expect(judgeCandidate("Fly.io", "fly.io", ok("Fly.io"))).toBe("exact");
    expect(judgeCandidate("Fly.io", "fly.io", ok("Fly"))).toBe("exact");
  });
  it("uncertain: shorter form, initials, text only", () => {
    expect(judgeCandidate("Acme Robotics", "acmerobotics.com", ok("Acme"))).toBe("uncertain");
    expect(judgeCandidate("Acme Robotics", "acmerobotics.com", ok("AR", "initials"))).toBe("uncertain");
    expect(judgeCandidate("Acme Robotics", "acmerobotics.com", ok("Acme Robotics", "text"))).toBe("uncertain");
  });
  it("failed check", () => expect(judgeCandidate("Acme", "acme.com", { ok: false, reason: "parked" })).toBe("failed_check"));

  it("overall: exact only when it's the one that passed", () => {
    expect(overallResult(["exact", "failed_check", "unreachable"])).toBe("exact");
    expect(overallResult(["exact", "uncertain"])).toBe("several");
    expect(overallResult(["exact", "exact"])).toBe("several");
    expect(overallResult(["uncertain", "unreachable"])).toBe("uncertain");
    expect(overallResult(["failed_check", "unreachable"])).toBe("none");
    expect(overallResult([])).toBe("none");
  });
});
