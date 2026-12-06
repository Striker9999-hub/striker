/**
 * Pages read for a company whose summary failed, kept so "try again"
 * doesn't fetch the site again. They live in chrome.storage.session: in
 * memory only, never written to disk, gone when Chrome closes. They're
 * deleted as soon as the company is summarised (or found to have nothing),
 * and ignored after PAGE_KEEP_HOURS. Saved only after the identity check
 * passed, so a reused copy needs no new check or site access.
 */
import type { PageKind } from "./siteReader";

export const PAGE_KEEP_HOURS = 24;
/** Per page; companyText sends far less than this. */
const PAGE_TEXT_LIMIT = 50_000;
const PAGE_LIMIT = 10;
const PAGE_KINDS: readonly PageKind[] = ["home", "about", "product", "careers", "blog"];

export interface KeptPages {
  domain: string;
  retrievedAt: string;
  /** How the identity check passed, as saved with the research. */
  identity: string;
  pages: { url: string; kind: PageKind; title: string; text: string; publishedAt?: string }[];
  careersElsewhere?: string;
}

const pagesKey = (key: string) => `researchPages:${key}`;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

function session() {
  return browser.storage.session;
}

function restore(raw: unknown): KeptPages | null {
  if (!isRecord(raw) || !Array.isArray(raw.pages)) return null;
  const domain = str(raw.domain, 253);
  const retrievedAt = str(raw.retrievedAt, 40);
  if (!domain || Number.isNaN(Date.parse(retrievedAt))) return null;
  const pages = raw.pages
    .filter(isRecord)
    .map((p) => ({
      url: str(p.url, 2000),
      kind: PAGE_KINDS.find((k) => k === p.kind) ?? ("home" as PageKind),
      title: str(p.title, 300),
      text: str(p.text, PAGE_TEXT_LIMIT),
      ...(typeof p.publishedAt === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.publishedAt) ? { publishedAt: p.publishedAt } : {}),
    }))
    .filter((p) => p.url.startsWith("https://"))
    .slice(0, PAGE_LIMIT);
  if (pages.length === 0) return null;
  const out: KeptPages = { domain, retrievedAt, identity: str(raw.identity, 200), pages };
  if (str(raw.careersElsewhere, 253)) out.careersElsewhere = str(raw.careersElsewhere, 253);
  return out;
}

const fresh = (k: KeptPages, domain: string, now: Date) => k.domain === domain && now.getTime() - Date.parse(k.retrievedAt) < PAGE_KEEP_HOURS * 3_600_000;

export async function keepPages(key: string, kept: KeptPages): Promise<void> {
  const value: KeptPages = { ...kept, pages: kept.pages.slice(0, PAGE_LIMIT).map((p) => ({ ...p, text: p.text.slice(0, PAGE_TEXT_LIMIT) })) };
  try {
    await session().set({ [pagesKey(key)]: value });
  } catch {
    // Session storage full or unavailable: the next run reads the site again.
  }
}

/** The kept pages for this company and domain, if still fresh. */
export async function keptPages(key: string, domain: string, now = new Date()): Promise<KeptPages | null> {
  try {
    const k = restore((await session().get(pagesKey(key)))[pagesKey(key)]);
    if (k && fresh(k, domain, now)) return k;
    if (k) await dropPages(key);
  } catch {
    // Unavailable: read the site again.
  }
  return null;
}

export async function dropPages(key: string): Promise<void> {
  try {
    await session().remove(pagesKey(key));
  } catch {
    // Already gone.
  }
}

/** Which of these companies have fresh kept pages (they need no site access). */
export async function companiesWithKeptPages(companies: readonly { key: string; domain: string | null }[], now = new Date()): Promise<Set<string>> {
  const out = new Set<string>();
  for (const c of companies) if (c.domain && (await keptPages(c.key, c.domain, now))) out.add(c.key);
  return out;
}
