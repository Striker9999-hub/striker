/**
 * Is this site really the contact's company? (FR13, NFR02, M5 design §5,
 * R6.) Checked locally, before anything is sent to Gemini. Also finds the
 * contact's name on the company's pages (FR10); names never go to Gemini.
 */
import { normalizeCompanyName } from "./contactRules";
import type { SiteRead } from "./siteReader";

export type HoldReason = "redirected" | "parked" | "empty" | "name_not_found";

export type IdentityResult =
  | { ok: true; matchedBy: "name" | "text" | "initials" | "confirmed"; matched: string }
  | { ok: false; reason: HoldReason; detail?: string };

export const HOLD_MESSAGES: Record<HoldReason, string> = {
  redirected: "The website sends visitors to a different domain.",
  parked: "The domain looks parked or for sale.",
  empty: "The homepage shows almost no text, so Striker couldn't check it's the right company.",
  name_not_found: "The company's name from your list isn't on the homepage.",
};

const tokens = (s: string) => normalizeCompanyName(s).split(" ").filter(Boolean);

/**
 * Compares the list's company name with a name from the homepage, ignoring
 * legal suffixes, case, accents, punctuation and spaces. A shorter form
 * counts: the homepage name may be the leading words of the list's name
 * ("Acme" for "Acme Robotics International"), with at least 3 letters. So
 * do initials ("IBM" for "International Business Machines").
 */
export function namesMatch(listName: string, candidate: string): "name" | "initials" | null {
  const a = tokens(listName);
  const b = tokens(candidate);
  if (a.length === 0 || b.length === 0) return null;
  if (a.join("") === b.join("")) return "name";
  const leading = (short: string[], long: string[]) => short.length <= long.length && short.every((w, i) => w === long[i]);
  if (leading(b, a) && b.join("").length >= 3) return "name";
  if (leading(a, b) && a.join("").length >= 3) return "name";
  if (b.length === 1 && a.length >= 2 && b[0]!.length >= 2 && b[0] === a.map((w) => w[0]).join("")) return "initials";
  return null;
}

const PARKED =
  /\b(?:this\s+domain\s+(?:name\s+)?(?:is|may\s+be)\s+(?:for\s+sale|parked|available)|domain\s+(?:is\s+)?for\s+sale|buy\s+this\s+domain|parked\s+(?:free|domain|by)|domain\s+parking|make\s+an\s+offer\s+on\s+this\s+domain)\b|\b(?:hugedomains|sedo\s+domain|dan\.com|afternic)\b/i;

/** The name to compare: the list's company, else the domain's first label. */
function listNameFor(companyName: string, domain: string): string {
  const name = companyName.trim();
  if (name && name.toLowerCase() !== domain) return name;
  return domain.split(".")[0] ?? domain;
}

export function checkIdentity(input: { companyName: string; domain: string; site: SiteRead }): IdentityResult {
  const { site, domain } = input;
  if (!site.ok) return site.kind === "off_site" ? { ok: false, reason: "redirected", ...(site.redirectedTo ? { detail: site.redirectedTo } : {}) } : { ok: false, reason: "empty" };
  const home = site.home;
  const listName = listNameFor(input.companyName, domain);
  if (PARKED.test(`${home.title}\n${home.text.slice(0, 3000)}`)) return { ok: false, reason: "parked" };
  let initials: string | null = null;
  for (const candidate of home.names) {
    const m = namesMatch(listName, candidate);
    if (m === "name") return { ok: true, matchedBy: "name", matched: candidate };
    if (m === "initials") initials ??= candidate;
  }
  const want = tokens(listName).join(" ");
  const top = ` ${tokens(home.text.slice(0, 2500)).join(" ")} `;
  if (want && top.includes(` ${want} `)) return { ok: true, matchedBy: "text", matched: listName };
  if (initials) return { ok: true, matchedBy: "initials", matched: initials };
  const totalText = site.pages.reduce((n, p) => n + p.text.length, 0);
  if (home.text.length < 200 && totalText < 400) return { ok: false, reason: "empty" };
  return { ok: false, reason: "name_not_found" };
}

export interface PersonMention {
  url: string;
  /** The sentence or line around the name, as written on the page. */
  quote: string;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Finds "First Last" on the fetched pages (both names needed: a first name
 * alone is too common). Returns up to 2 mentions, each the line around it,
 * at most 300 characters.
 */
export function findPerson(name: string, pages: readonly { url: string; text: string }[]): PersonMention[] {
  const parts = name.trim().split(/\s+/).filter((p) => p.replace(/[^\p{L}]/gu, "").length >= 2);
  if (parts.length < 2) return [];
  const re = new RegExp(`(?<![\\p{L}])${parts.map(escape).join("[\\s\\u00a0]+(?:[\\p{L}.]+[\\s\\u00a0]+)?")}(?![\\p{L}])`, "iu");
  const out: PersonMention[] = [];
  for (const p of pages) {
    for (const line of p.text.split("\n")) {
      const m = re.exec(line);
      if (!m) continue;
      let quote = line;
      if (quote.length > 300) {
        const start = Math.max(0, m.index - 140);
        quote = line.slice(start, start + 300).replace(/^\S*\s/, "").replace(/\s\S*$/, "");
      }
      out.push({ url: p.url, quote });
      if (out.length >= 2) return out;
      break;
    }
  }
  return out;
}
