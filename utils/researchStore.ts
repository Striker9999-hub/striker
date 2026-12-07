/**
 * Saved company research (M5 design §7–§9, FR14, FR15, NFR04, NFR08).
 * chrome.storage.local only:
 *
 *   research:<key>      CompanyResearch (key = domain, or the company key without one)
 *   researchIndex       { [key]: IndexEntry }
 *   researchOverrides   { [companyKey]: domain | null }  (typed website / "No website")
 *
 * Kept: facts with quotes, URLs and dates, the list of pages read (URL,
 * kind, title, date), identity result. Not kept: page HTML or text, or
 * Gemini's raw reply. A record and its index entry are written in one set
 * call. Every loader re-validates. "Delete all data" clears all of it.
 */
import { openApp, ROUTES } from "./appNav";
import type { HoldReason } from "./identity";
import type { WebsiteOverrides } from "./researchDomains";
import type { DropReason, Fact, FactKind, FactLabel } from "./researchSummary";
import { FACT_LIMITS } from "./researchSummary";
import type { PageKind } from "./siteReader";

export const RESEARCH_PAGE = "/research.html";

/** Opens the campaign's Prepare step in the Striker app (M9: research is part of Prepare). */
export async function openResearchPage(): Promise<void> {
  await openApp(ROUTES.current("prepare"));
}

/**
 * ready / thin / none: the pages were read and summarised (none: nothing
 * usable on them). held: waiting for the user to check the site. failed:
 * something went wrong on the way (timeout, no answer, no access); the
 * company stays ticked so the next run tries again.
 */
export type ResearchStatus = "ready" | "thin" | "none" | "held" | "failed";

export const STATUS_LABELS: Record<ResearchStatus, string> = {
  ready: "Ready",
  thin: "Thin",
  none: "None",
  held: "Held",
  failed: "Failed — try again",
};

export const STALE_DAYS = 30;
export const MAX_PAGES = 10;
export const NOTE_LIMIT = 300;

export interface ReadPageInfo {
  url: string;
  kind: PageKind;
  title: string;
  publishedAt?: string;
}

export interface CompanyResearch {
  key: string;
  domain: string | null;
  name: string;
  status: ResearchStatus;
  /** Shown for none (why nothing was found) and failed (what went wrong). */
  note?: string;
  hold?: { reason: HoldReason; detail?: string };
  /** The user said the held site is right; research it on the next run. */
  userConfirmed?: true;
  /** How the identity check passed ("name: Acme Robotics"). */
  identity?: string;
  facts: Fact[];
  pages: ReadPageInfo[];
  dropped?: Partial<Record<DropReason, number>>;
  careersElsewhere?: string;
  /** When Striker last read the site (absent: never researched, e.g. only notes). */
  researchedAt?: string;
}

export interface IndexEntry {
  name: string;
  status: ResearchStatus;
  researchedAt?: string;
  facts: number;
  userConfirmed?: true;
}

const INDEX_KEY = "researchIndex";
const OVERRIDES_KEY = "researchOverrides";
const recordKey = (key: string) => `research:${key}`;

const KINDS: readonly FactKind[] = ["product", "technology", "engineering", "opening", "news", "person"];
const LABELS: readonly FactLabel[] = ["confirmed", "inferred", "unknown"];
const PAGE_KINDS: readonly PageKind[] = ["home", "about", "product", "careers", "blog"];
const STATUSES: readonly ResearchStatus[] = ["ready", "thin", "none", "held", "failed"];
const HOLDS: readonly HoldReason[] = ["redirected", "parked", "empty", "name_not_found"];

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 500) => (typeof v === "string" ? v.slice(0, max) : "");
const httpsUrl = (v: unknown) => {
  const s = str(v, 2000);
  try {
    return new URL(s).protocol === "https:" ? s : "";
  } catch {
    return "";
  }
};
const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");

/** Ready: 2+ confirmed facts about product, technology or engineering (own notes count). Thin: anything usable. */
export function statusFor(facts: readonly Fact[]): Exclude<ResearchStatus, "held" | "failed"> {
  const core = facts.filter((f) => f.label === "confirmed" && (f.origin === "own" || f.kind === "product" || f.kind === "technology" || f.kind === "engineering") && f.kind !== "person");
  if (core.length >= 2) return "ready";
  return facts.some((f) => f.label !== "unknown" && f.kind !== "person") ? "thin" : "none";
}

export function isStale(rec: Pick<CompanyResearch, "researchedAt">, now = new Date()): boolean {
  if (!rec.researchedAt) return false;
  return now.getTime() - Date.parse(rec.researchedAt) > STALE_DAYS * 86_400_000;
}

function restoreFact(raw: unknown): Fact | null {
  if (!isRecord(raw)) return null;
  const kind = KINDS.find((k) => k === raw.kind);
  const label = LABELS.find((l) => l === raw.label);
  const text = str(raw.text, FACT_LIMITS.text).trim();
  if (!kind || !label || !text) return null;
  const f: Fact = { kind, text, label, origin: raw.origin === "own" ? "own" : "research" };
  if (str(raw.quote, FACT_LIMITS.quote)) f.quote = str(raw.quote, FACT_LIMITS.quote);
  if (httpsUrl(raw.url)) f.url = httpsUrl(raw.url);
  if (day(raw.publishedAt)) f.publishedAt = day(raw.publishedAt);
  if (str(raw.retrievedAt, 40)) f.retrievedAt = str(raw.retrievedAt, 40);
  if (str(raw.reason, 200)) f.reason = str(raw.reason, 200);
  if (str(raw.about, 320)) f.about = str(raw.about, 320);
  // A research fact must keep its source (FR14); unknowns have none.
  if (f.origin === "research" && label !== "unknown" && (!f.url || !f.quote)) return null;
  return f;
}

/** Own notes first, then research facts, at most 25. */
function capFacts(facts: readonly Fact[]): Fact[] {
  const own = facts.filter((f) => f.origin === "own");
  const rest = facts.filter((f) => f.origin !== "own");
  return [...own, ...rest].slice(0, FACT_LIMITS.perCompany);
}

export function restoreResearch(raw: unknown): CompanyResearch | null {
  if (!isRecord(raw) || !str(raw.key, 400) || !STATUSES.includes(raw.status as ResearchStatus)) return null;
  const rec: CompanyResearch = {
    key: str(raw.key, 400),
    domain: str(raw.domain, 253) || null,
    name: str(raw.name, 200) || str(raw.key, 200),
    status: raw.status as ResearchStatus,
    facts: capFacts((Array.isArray(raw.facts) ? raw.facts : []).map(restoreFact).filter((f): f is Fact => f !== null)),
    pages: (Array.isArray(raw.pages) ? raw.pages : [])
      .filter(isRecord)
      .map((p) => ({ url: httpsUrl(p.url), kind: PAGE_KINDS.find((k) => k === p.kind) ?? "home", title: str(p.title, 300), ...(day(p.publishedAt) ? { publishedAt: day(p.publishedAt) } : {}) }))
      .filter((p) => p.url)
      .slice(0, MAX_PAGES),
  };
  if (str(raw.note, 300)) rec.note = str(raw.note, 300);
  if (isRecord(raw.hold) && HOLDS.includes(raw.hold.reason as HoldReason)) rec.hold = { reason: raw.hold.reason as HoldReason, ...(str(raw.hold.detail, 253) ? { detail: str(raw.hold.detail, 253) } : {}) };
  if (rec.status === "held" && !rec.hold) return null;
  if (raw.userConfirmed === true) rec.userConfirmed = true;
  if (str(raw.identity, 200)) rec.identity = str(raw.identity, 200);
  if (isRecord(raw.dropped)) {
    const d: Partial<Record<DropReason, number>> = {};
    for (const [k, v] of Object.entries(raw.dropped)) if (Number.isInteger(v) && (v as number) > 0) d[k as DropReason] = v as number;
    if (Object.keys(d).length) rec.dropped = d;
  }
  if (str(raw.careersElsewhere, 253)) rec.careersElsewhere = str(raw.careersElsewhere, 253);
  if (str(raw.researchedAt, 40) && !Number.isNaN(Date.parse(str(raw.researchedAt, 40)))) rec.researchedAt = str(raw.researchedAt, 40);
  return rec;
}

function indexEntry(rec: CompanyResearch): IndexEntry {
  const e: IndexEntry = { name: rec.name, status: rec.status, facts: rec.facts.filter((f) => f.label !== "unknown").length };
  if (rec.researchedAt) e.researchedAt = rec.researchedAt;
  if (rec.userConfirmed) e.userConfirmed = true;
  return e;
}

export async function loadIndex(): Promise<Record<string, IndexEntry>> {
  const raw = (await browser.storage.local.get(INDEX_KEY))[INDEX_KEY];
  if (!isRecord(raw)) return {};
  const out: Record<string, IndexEntry> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!isRecord(v) || !STATUSES.includes(v.status as ResearchStatus)) continue;
    out[k] = { name: str(v.name, 200), status: v.status as ResearchStatus, facts: Number.isInteger(v.facts) ? (v.facts as number) : 0 };
    if (str(v.researchedAt, 40)) out[k].researchedAt = str(v.researchedAt, 40);
    if (v.userConfirmed === true) out[k].userConfirmed = true;
  }
  return out;
}

export async function loadResearch(key: string): Promise<CompanyResearch | null> {
  return restoreResearch((await browser.storage.local.get(recordKey(key)))[recordKey(key)]);
}

/** Saves a record and its index entry in one write (NFR08). */
export async function saveResearch(rec: CompanyResearch): Promise<CompanyResearch> {
  const clean = restoreResearch(rec);
  if (!clean) throw new Error("Invalid research record");
  const index = await loadIndex();
  index[clean.key] = indexEntry(clean);
  await browser.storage.local.set({ [recordKey(clean.key)]: clean, [INDEX_KEY]: index });
  return clean;
}

export async function deleteResearch(key: string): Promise<void> {
  const index = await loadIndex();
  delete index[key];
  await browser.storage.local.remove(recordKey(key));
  await browser.storage.local.set({ [INDEX_KEY]: index });
}

export interface ResearchOutcome {
  key: string;
  domain: string | null;
  name: string;
  /** Facts from this run (research facts, unknowns, person mentions). */
  facts: Fact[];
  pages: ReadPageInfo[];
  dropped?: Partial<Record<DropReason, number>>;
  careersElsewhere?: string;
  identity?: string;
  researchedAt: string;
  /** When nothing usable was found, why. */
  note?: string;
}

/** A finished research run. Own notes from before are kept (§7). */
export async function saveOutcome(o: ResearchOutcome): Promise<CompanyResearch> {
  const prev = await loadResearch(o.key);
  const own = prev?.facts.filter((f) => f.origin === "own") ?? [];
  const facts = capFacts([...own, ...o.facts]);
  const rec: CompanyResearch = { key: o.key, domain: o.domain, name: o.name, status: statusFor(facts), facts, pages: o.pages.slice(0, MAX_PAGES), researchedAt: o.researchedAt };
  if (o.dropped && Object.keys(o.dropped).length) rec.dropped = o.dropped;
  if (o.careersElsewhere) rec.careersElsewhere = o.careersElsewhere;
  if (o.identity) rec.identity = o.identity;
  if (o.note && rec.status === "none") rec.note = o.note;
  return saveResearch(rec);
}

/** The identity check failed: hold the company (§5). Earlier facts are not used while held. */
export async function saveHeld(input: { key: string; domain: string | null; name: string; reason: HoldReason; detail?: string; researchedAt: string }): Promise<CompanyResearch> {
  const prev = await loadResearch(input.key);
  const rec: CompanyResearch = {
    key: input.key,
    domain: input.domain,
    name: input.name,
    status: "held",
    hold: { reason: input.reason, ...(input.detail ? { detail: input.detail } : {}) },
    facts: prev?.facts.filter((f) => f.origin === "own") ?? [],
    pages: [],
    researchedAt: input.researchedAt,
  };
  return saveResearch(rec);
}

/** The pages truly had nothing usable (robots.txt, not a web page, …): status none, own notes kept. */
export async function saveNothing(input: { key: string; domain: string | null; name: string; note: string; researchedAt?: string }): Promise<CompanyResearch> {
  const prev = await loadResearch(input.key);
  const own = prev?.facts.filter((f) => f.origin === "own") ?? [];
  const rec: CompanyResearch = { key: input.key, domain: input.domain, name: input.name, status: statusFor(own), facts: own, pages: [] };
  if (rec.status === "none") rec.note = input.note;
  if (input.researchedAt) rec.researchedAt = input.researchedAt;
  return saveResearch(rec);
}

/**
 * Research went wrong on the way (timeout, Gemini error, site unreachable,
 * no access): status failed with what happened. Own notes and the user's
 * confirmation of a held site are kept; the company is ticked again.
 */
export async function saveFailed(input: { key: string; domain: string | null; name: string; note: string; at: string }): Promise<CompanyResearch> {
  const prev = await loadResearch(input.key);
  const own = prev?.facts.filter((f) => f.origin === "own") ?? [];
  const rec: CompanyResearch = { key: input.key, domain: input.domain, name: input.name, status: "failed", note: input.note.slice(0, 300), facts: own, pages: [], researchedAt: input.at };
  if (prev?.userConfirmed && prev.domain === input.domain) rec.userConfirmed = true;
  return saveResearch(rec);
}

/** "This is the right site" / "Confirm all checked" (R6): researched on the next run. */
export async function confirmHeld(keys: readonly string[]): Promise<number> {
  let n = 0;
  for (const key of keys) {
    const rec = await loadResearch(key);
    if (!rec || rec.status !== "held") continue;
    await saveResearch({ ...rec, userConfirmed: true });
    n++;
  }
  return n;
}

/** A note the user types about a company; labelled "your note", kept on refresh. */
export async function addNote(company: { key: string; domain: string | null; name: string }, text: string, now = new Date()): Promise<CompanyResearch> {
  const t = text.replace(/\s+/g, " ").trim().slice(0, NOTE_LIMIT);
  if (!t) throw new Error("Empty note");
  const prev = await loadResearch(company.key);
  const note: Fact = { kind: "product", text: t, label: "confirmed", origin: "own", retrievedAt: now.toISOString() };
  const base: CompanyResearch = prev ?? { key: company.key, domain: company.domain, name: company.name, status: "none", facts: [], pages: [] };
  const facts = capFacts([...base.facts.filter((f) => f.origin === "own"), note, ...base.facts.filter((f) => f.origin !== "own")]);
  const keep = base.status === "held" || base.status === "failed";
  const rec: CompanyResearch = { ...base, facts, status: keep ? base.status : statusFor(facts) };
  if (!keep) delete rec.note;
  return saveResearch(rec);
}

export async function removeNote(key: string, text: string): Promise<CompanyResearch | null> {
  const prev = await loadResearch(key);
  if (!prev) return null;
  const i = prev.facts.findIndex((f) => f.origin === "own" && f.text === text);
  if (i < 0) return prev;
  const facts = prev.facts.filter((_, j) => j !== i);
  return saveResearch({ ...prev, facts, status: prev.status === "held" || prev.status === "failed" ? prev.status : statusFor(facts) });
}

export async function loadOverrides(): Promise<WebsiteOverrides> {
  const raw = (await browser.storage.local.get(OVERRIDES_KEY))[OVERRIDES_KEY];
  if (!isRecord(raw)) return {};
  const out: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(raw)) if (v === null || (typeof v === "string" && /^([a-z0-9-]+\.)+[a-z]{2,}$/.test(v))) out[k] = v;
  return out;
}

/** A typed website's domain, or null for "No website". The old research for that key is cleared. */
export async function setOverride(companyKey: string, domain: string | null): Promise<void> {
  const all = { ...(await loadOverrides()), [companyKey]: domain };
  await browser.storage.local.set({ [OVERRIDES_KEY]: all });
}

export async function clearOverride(companyKey: string): Promise<void> {
  const all: Record<string, string | null> = { ...(await loadOverrides()) };
  delete all[companyKey];
  await browser.storage.local.set({ [OVERRIDES_KEY]: all });
}

/** Storage keys and prefixes this module owns, for docs and tests. */
export const RESEARCH_STORAGE_KEYS = [INDEX_KEY, OVERRIDES_KEY, "research:<key>"] as const;
