/**
 * Find a company's website from its name (FR31, M5.1 design §2–§4). Pure:
 * which companies to look for, the candidate domains, and how a checked
 * candidate is judged. Reading and storage are in websiteFinder.ts.
 *
 * Only a clear exact match is ever offered; no match, several matches, an
 * uncertain match or a common name means the template (W1).
 */
import { COMMON_WORDS } from "./commonWords";
import { isNotACompany, normalizeCompanyName } from "./contactRules";
import { COUNTRY_DOMAINS } from "./countryDomains";
import type { IdentityResult } from "./identity";
import { isBlockedSite, registrableDomain, type ResearchCompany } from "./researchDomains";
import { countryOf } from "./timeZones";

export const MAX_CANDIDATES = 8;
export const BASE_ENDINGS = ["com", "ai", "io", "co"] as const;

/** exact: offered (W2/W3). several, uncertain, common, none: the template, no question (W1). */
export type FindResult = "exact" | "several" | "uncertain" | "common" | "none";

/** One candidate after reading and checking it. */
export type CandidateOutcome = "exact" | "uncertain" | "failed_check" | "unreachable";

export const FIND_RESULT_TEXT: Record<FindResult, string> = {
  exact: "Website found",
  several: "Several possible websites · template",
  uncertain: "Uncertain match · template",
  common: "Common name · template",
  none: "No website found · template",
};

const tokens = (name: string) => normalizeCompanyName(name).split(" ").filter(Boolean);

/** "Fly.io" or "linear.app" written as the company name: that domain. */
export function nameAsDomain(name: string): string | null {
  const t = name.trim().toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/.test(t)) return null;
  return registrableDomain(t);
}

/** "acmerobotics" and, for several words, "acme-robotics"; [] when too short or not Latin letters and digits. */
export function nameForms(name: string): string[] {
  const t = tokens(name);
  const joined = t.join("");
  if (!/^[a-z0-9]+$/.test(joined) || joined.length < 3 || joined.length > 63) return [];
  return t.length > 1 ? [joined, t.join("-")] : [joined];
}

/** Every word is an ordinary word ("Linear", "Bright Data"). A name written as a domain never is. */
export function isCommonName(name: string): boolean {
  if (nameAsDomain(name)) return false;
  const t = tokens(name);
  return t.length > 0 && t.every((w) => COMMON_WORDS.has(w));
}

/** The country ending from the first contact location that names a country (never from a time zone). */
export function countryEnding(locations: readonly (string | undefined)[]): string | null {
  for (const l of locations) {
    const country = countryOf(l);
    if (country) return COUNTRY_DOMAINS[country] ?? null;
  }
  return null;
}

/** At most 8 domains to try, in order; social and job-board sites never. */
export function websiteCandidates(name: string, countryEnd: string | null = null): string[] {
  const asDomain = nameAsDomain(name);
  if (asDomain) return isBlockedSite(asDomain) ? [] : [asDomain];
  const endings: string[] = [...BASE_ENDINGS];
  if (countryEnd && !endings.includes(countryEnd)) endings.push(countryEnd);
  const out: string[] = [];
  for (const form of nameForms(name)) for (const end of endings) out.push(`${form}.${end}`);
  return [...new Set(out)].filter((d) => !isBlockedSite(d)).slice(0, MAX_CANDIDATES);
}

/** Why a company isn't looked for, or null when it is. */
export type NotSearched = "has_website" | "no_name" | "common";

/**
 * Only companies with no website from the list (no Website column, only
 * personal addresses), not set to "No website" by the user, with a real
 * company name. Common names are never looked for (W8).
 */
export function notSearched(c: Pick<ResearchCompany, "key" | "domain" | "problem" | "name">): NotSearched | null {
  if (c.domain || (c.problem !== "no_website" && c.problem !== "blocked_site")) return "has_website";
  if (!c.key.startsWith("name:") || isNotACompany(c.name) || websiteCandidates(c.name).length === 0) return "no_name";
  if (isCommonName(c.name)) return "common";
  return null;
}

/**
 * One checked candidate (§3). Exact: the identity check passed on the full
 * name (not a shorter form, initials or a mention in the text), and the
 * domain is built from that name.
 */
export function judgeCandidate(name: string, domain: string, identity: IdentityResult): Exclude<CandidateOutcome, "unreachable"> {
  if (!identity.ok) return "failed_check";
  if (identity.matchedBy !== "name") return "uncertain";
  const asDomain = nameAsDomain(name);
  const matched = tokens(identity.matched).join("");
  if (asDomain) {
    const label = asDomain.split(".")[0]!;
    return domain === asDomain && (matched === tokens(asDomain).join("") || matched === label) ? "exact" : "uncertain";
  }
  const label = registrableDomain(domain).split(".")[0]!;
  return nameForms(name).includes(label) && matched === tokens(name).join("") ? "exact" : "uncertain";
}

/** The company's result: exact only when it's the one candidate that passed. */
export function overallResult(outcomes: readonly CandidateOutcome[]): FindResult {
  const passed = outcomes.filter((o) => o === "exact" || o === "uncertain");
  if (passed.length === 0) return "none";
  if (passed.length > 1) return "several";
  return passed[0] === "exact" ? "exact" : "uncertain";
}
