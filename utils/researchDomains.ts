/**
 * Companies to research (M5 design §2, R3, R10). Contacts are grouped by
 * company domain: the Company website column, else the work-email domain
 * (never a personal mailbox). Social and job-board sites are never a
 * company's website (FR12, R4). Pure: no storage, no network.
 */
import { emailDomain, isPersonalDomain, normalizeCompanyName, webHost } from "./contactRules";

/**
 * Two-part public suffixes, so "eu.acme.co.uk" groups as "acme.co.uk"
 * (R10: a short list instead of the full public suffix list).
 */
const TWO_PART_SUFFIXES: ReadonlySet<string> = new Set([
  "co.uk", "org.uk", "ac.uk", "gov.uk", "me.uk", "ltd.uk", "plc.uk", "net.uk",
  "com.au", "net.au", "org.au", "edu.au", "co.nz", "org.nz", "net.nz",
  "co.jp", "ne.jp", "or.jp", "ac.jp", "co.kr", "or.kr",
  "com.br", "net.br", "org.br", "com.mx", "com.ar", "com.co", "com.pe", "com.uy", "com.ve", "com.ec",
  "com.cn", "net.cn", "org.cn", "com.hk", "com.tw", "com.sg", "com.my", "com.ph", "com.vn", "co.id", "co.th",
  "co.in", "net.in", "org.in", "firm.in", "com.pk", "com.bd",
  "co.za", "com.ng", "com.eg", "co.ke", "com.gh",
  "com.tr", "co.il", "org.il", "com.sa", "com.qa", "ae.org",
  "com.pl", "com.ua", "com.ru", "com.es", "com.pt", "com.gr", "com.cy", "com.mt",
]);

/** Social and logged-in sites (FR12): never read, never asked for. */
const SOCIAL_SITES = [
  "linkedin.com", "lnkd.in", "facebook.com", "fb.com", "instagram.com", "x.com", "twitter.com", "t.co",
  "xing.com", "tiktok.com", "youtube.com", "youtu.be", "threads.net", "pinterest.com", "reddit.com",
  "bsky.app", "mastodon.social", "github.com", "gitlab.com", "medium.com", "substack.com",
  "linktr.ee", "bit.ly", "tinyurl.com", "google.com", "sites.google.com", "notion.site", "wixsite.com",
] as const;

/** Job boards hosting careers pages (R4: noted in M5, not read; backlog). */
export const JOB_BOARD_SITES = [
  "greenhouse.io", "lever.co", "workable.com", "ashbyhq.com", "smartrecruiters.com", "recruitee.com",
  "personio.de", "personio.com", "bamboohr.com", "myworkdayjobs.com", "workday.com", "jobvite.com",
  "teamtailor.com", "breezy.hr", "join.com", "indeed.com", "glassdoor.com", "wellfound.com", "angel.co",
  "crunchbase.com", "welcometothejungle.com", "otta.com", "stepstone.de",
] as const;

const SOCIAL: ReadonlySet<string> = new Set(SOCIAL_SITES);
const JOB_BOARDS: ReadonlySet<string> = new Set(JOB_BOARD_SITES);

/** "eu.www.acme.co.uk" → "acme.co.uk"; lower-cased, no trailing dot. */
export function registrableDomain(host: string): string {
  const h = host.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  const parts = h.split(".");
  if (parts.length <= 2) return h;
  const lastTwo = parts.slice(-2).join(".");
  return parts.slice(TWO_PART_SUFFIXES.has(lastTwo) ? -3 : -2).join(".");
}

/** True when `host` is `domain` or one of its subdomains. */
export function onDomain(host: string, domain: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  return h === domain || h.endsWith(`.${domain}`);
}

function inSet(set: ReadonlySet<string>, host: string): boolean {
  const d = registrableDomain(host);
  if (set.has(d)) return true;
  for (const s of set) if (onDomain(host, s)) return true;
  return false;
}

export const isSocialSite = (host: string): boolean => inSet(SOCIAL, host);
export const isJobBoard = (host: string): boolean => inSet(JOB_BOARDS, host);
/** Never a company's own website, never asked for (FR11, FR12). */
export const isBlockedSite = (host: string): boolean => isSocialSite(host) || isJobBoard(host);

export type DomainSource = "website" | "email" | "override";
export type NoDomainReason = "no_website" | "blocked_site";

export type CompanyDomain = { domain: string; source: Exclude<DomainSource, "override"> } | { domain: null; reason: NoDomainReason };

export interface DomainInput {
  email: string;
  company?: string;
  website?: string;
}

/** The domain to research for one contact (§2). */
export function companyDomainFor(c: DomainInput): CompanyDomain {
  const host = webHost(c.website);
  let blocked = false;
  if (host) {
    if (!isBlockedSite(host)) return { domain: registrableDomain(host), source: "website" };
    blocked = true;
  }
  const mail = emailDomain(c.email).toLowerCase();
  if (mail && !isPersonalDomain(mail) && !isBlockedSite(mail) && mail.includes(".")) return { domain: registrableDomain(mail), source: "email" };
  return { domain: null, reason: blocked ? "blocked_site" : "no_website" };
}

export interface ContactRef {
  listId: string;
  contactId: string;
  email: string;
  name: string;
  title?: string;
}

export interface ResearchCompany {
  /** Stable id: the original domain, or "name:<normalised company>" / "email:<address>" without one. */
  key: string;
  /** Domain researched (after any override), or null. */
  domain: string | null;
  /** Shown: the most common company name among its contacts, else the domain. */
  name: string;
  source: DomainSource | null;
  /** Why there's no domain (when domain is null). */
  problem?: NoDomainReason | "set_to_none";
  /** A contact's website and work email point at different domains (import's domain_mismatch). */
  mismatch: boolean;
  contacts: ContactRef[];
}

export interface GroupableContact extends DomainInput {
  listId: string;
  id: string;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  title?: string;
}

/** User choices per company key: a typed website's domain, or null for "No website". */
export type WebsiteOverrides = Readonly<Record<string, string | null>>;

export function contactName(c: Pick<GroupableContact, "firstName" | "lastName" | "fullName">): string {
  return (c.fullName?.trim() || [c.firstName, c.lastName].filter(Boolean).join(" ")).trim();
}

/** Groups contacts into companies, applying the user's website overrides. Keeps the input order (first contact). */
export function groupCompanies(contacts: readonly GroupableContact[], overrides: WebsiteOverrides = {}): ResearchCompany[] {
  const byKey = new Map<string, { found: CompanyDomain; members: GroupableContact[] }>();
  for (const c of contacts) {
    const found = companyDomainFor(c);
    const nameKey = normalizeCompanyName(c.company);
    const key = found.domain ?? (nameKey ? `name:${nameKey}` : `email:${c.email.toLowerCase()}`);
    const entry = byKey.get(key) ?? { found, members: [] };
    entry.members.push(c);
    byKey.set(key, entry);
  }
  const out: ResearchCompany[] = [];
  for (const [key, { found, members }] of byKey) {
    const counts = new Map<string, number>();
    for (const m of members) if (m.company?.trim()) counts.set(m.company.trim(), (counts.get(m.company.trim()) ?? 0) + 1);
    const topName = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
    const mismatch = members.some((m) => {
      const host = webHost(m.website);
      const mail = emailDomain(m.email).toLowerCase();
      return !!host && !isBlockedSite(host) && !isPersonalDomain(mail) && registrableDomain(host) !== registrableDomain(mail);
    });
    const company: ResearchCompany = {
      key,
      domain: found.domain,
      name: topName ?? found.domain ?? members[0]!.email,
      source: found.domain ? found.source : null,
      mismatch,
      contacts: members.map((m) => ({ listId: m.listId, contactId: m.id, email: m.email, name: contactName(m), ...(m.title ? { title: m.title } : {}) })),
    };
    if (found.domain === null) company.problem = found.reason;
    if (Object.hasOwn(overrides, key)) {
      const o = overrides[key];
      if (o === null || o === undefined) {
        company.domain = null;
        company.source = null;
        company.problem = "set_to_none";
      } else {
        company.domain = o;
        company.source = "override";
        delete company.problem;
      }
    }
    out.push(company);
  }
  // A typed website can point two groups at one domain; merge them.
  const merged = new Map<string, ResearchCompany>();
  for (const c of out) {
    const k = c.domain ?? c.key;
    const prev = merged.get(k);
    if (!prev) merged.set(k, c);
    else merged.set(k, { ...prev, mismatch: prev.mismatch || c.mismatch, contacts: [...prev.contacts, ...c.contacts] });
  }
  // CSV order: a company sits where its first contact is (contacts come in list, then row order).
  return [...merged.values()];
}

/**
 * A website the user types for a company → its domain, or an error
 * message. Social and job-board sites are refused (FR12).
 */
export function typedWebsiteDomain(raw: string): { ok: true; domain: string } | { ok: false; message: string } {
  const host = webHost(raw);
  if (!host) return { ok: false, message: "Enter a web address, such as acme.com." };
  if (isSocialSite(host)) return { ok: false, message: "Striker doesn't read social or profile sites. Enter the company's own website." };
  if (isJobBoard(host)) return { ok: false, message: "That's a job board, not the company's own website. Enter the company's website." };
  return { ok: true, domain: registrableDomain(host) };
}

export const NO_DOMAIN_MESSAGES: Record<NonNullable<ResearchCompany["problem"]>, string> = {
  no_website: "No company website: the list has no website and the email is a personal address.",
  blocked_site: "The website in the list is a social or job site, not the company's own.",
  set_to_none: "You chose “No website” for this company.",
};
