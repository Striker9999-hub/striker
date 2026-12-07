/**
 * Looking for websites (FR31, M5.1 design §3, §5, §6). Reads each
 * candidate's homepage with the site access already given (one prompt per
 * run, W9), runs the identity check, and stores the result per company.
 * No Gemini request. Only a clear exact match is offered; with "Use exact
 * matches without asking" on, it's saved as the company's website straight
 * away (W3). Everything else leaves the company without a website, so its
 * contacts get the template (W1).
 *
 *   websiteFinds   { [companyKey]: WebsiteFind }   (chrome.storage.local)
 */
import { storage } from "wxt/utils/storage";
import { countryEnding, FIND_RESULT_TEXT, judgeCandidate, overallResult, websiteCandidates, type CandidateOutcome, type FindResult } from "./findWebsite";
import { checkIdentity } from "./identity";
import type { ResearchCompany } from "./researchDomains";
import type { RunEvent } from "./researchRun";
import { setOverride, STALE_DAYS } from "./researchStore";
import { hasSiteAccess, removeSiteAccess } from "./siteAccess";
import { readSite } from "./siteReader";

const FINDS_KEY = "websiteFinds";

/** W3: off by default; exact matches only. */
export const useExactMatchesItem = storage.defineItem<boolean>("local:useExactWebsiteMatches", { fallback: false });

export async function loadUseExactMatches(): Promise<boolean> {
  return (await useExactMatchesItem.getValue()) === true;
}

export interface WebsiteFind {
  key: string;
  name: string;
  checkedAt: string;
  result: FindResult;
  candidates: { domain: string; outcome: CandidateOutcome }[];
  /** The exact match (result exact). */
  match?: { domain: string; matched: string; title: string };
  /** exact: saved as the website, by "Confirm all" or the setting. */
  used?: "confirmed" | "auto";
  /** exact: unticked on the found-websites list, so the template. */
  dismissed?: true;
}

const RESULTS: readonly FindResult[] = ["exact", "several", "uncertain", "common", "none"];
const OUTCOMES: readonly CandidateOutcome[] = ["exact", "uncertain", "failed_check", "unreachable"];
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const DOMAIN = /^([a-z0-9-]+\.)+[a-z]{2,}$/;

export function restoreFind(raw: unknown): WebsiteFind | null {
  if (!isRecord(raw) || !str(raw.key, 400) || !RESULTS.includes(raw.result as FindResult) || Number.isNaN(Date.parse(str(raw.checkedAt, 40)))) return null;
  const f: WebsiteFind = {
    key: str(raw.key, 400),
    name: str(raw.name, 200),
    checkedAt: str(raw.checkedAt, 40),
    result: raw.result as FindResult,
    candidates: (Array.isArray(raw.candidates) ? raw.candidates : [])
      .filter(isRecord)
      .filter((c) => DOMAIN.test(str(c.domain, 253)) && OUTCOMES.includes(c.outcome as CandidateOutcome))
      .map((c) => ({ domain: str(c.domain, 253), outcome: c.outcome as CandidateOutcome }))
      .slice(0, 8),
  };
  if (isRecord(raw.match) && DOMAIN.test(str(raw.match.domain, 253))) f.match = { domain: str(raw.match.domain, 253), matched: str(raw.match.matched, 200), title: str(raw.match.title, 300) };
  if (f.result === "exact" && !f.match) return null;
  if (raw.used === "confirmed" || raw.used === "auto") f.used = raw.used;
  if (raw.dismissed === true) f.dismissed = true;
  return f;
}

export async function loadFinds(): Promise<Record<string, WebsiteFind>> {
  const raw = (await browser.storage.local.get(FINDS_KEY))[FINDS_KEY];
  const out: Record<string, WebsiteFind> = {};
  if (!isRecord(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    const f = restoreFind(v);
    if (f && f.key === k) out[k] = f;
  }
  return out;
}

async function updateFinds(change: (all: Record<string, WebsiteFind>) => void): Promise<void> {
  const all = await loadFinds();
  change(all);
  await browser.storage.local.set({ [FINDS_KEY]: all });
}

export const saveFind = (f: WebsiteFind) => updateFinds((all) => void (all[f.key] = f));

/** "Find again": forgets the result so the next run looks again. */
export const forgetFind = (key: string) => updateFinds((all) => void delete all[key]);

/** Reused for 30 days, like research (§6). */
export function isFreshFind(f: Pick<WebsiteFind, "checkedAt">, now = new Date()): boolean {
  return now.getTime() - Date.parse(f.checkedAt) <= STALE_DAYS * 86_400_000;
}

/** Exact matches waiting on the found-websites list (W2). */
export function awaitingConfirmation(f: WebsiteFind | undefined): f is WebsiteFind & { match: NonNullable<WebsiteFind["match"]> } {
  return !!f && f.result === "exact" && !!f.match && !f.used && !f.dismissed;
}

/**
 * "Confirm all" (W2): ticked rows become the company's website; unticked
 * rows are dismissed, so their contacts get the template.
 */
export async function confirmFound(ticked: readonly string[], unticked: readonly string[]): Promise<{ key: string; domain: string }[]> {
  const all = await loadFinds();
  const used: { key: string; domain: string }[] = [];
  for (const key of ticked) {
    const f = all[key];
    if (!awaitingConfirmation(f)) continue;
    await setOverride(key, f.match.domain);
    all[key] = { ...f, used: "confirmed" };
    used.push({ key, domain: f.match.domain });
  }
  for (const key of unticked) {
    const f = all[key];
    if (awaitingConfirmation(f)) all[key] = { ...f, dismissed: true };
  }
  await browser.storage.local.set({ [FINDS_KEY]: all });
  return used;
}

/** A company to look for, with its contacts' locations (for the country ending). */
export interface FindTarget {
  company: Pick<ResearchCompany, "key" | "name">;
  locations: readonly (string | undefined)[];
}

export function targetDomains(t: FindTarget): string[] {
  return websiteCandidates(t.company.name, countryEnding(t.locations));
}

export interface FindRunResult {
  /** Exact matches for the found-websites list. */
  found: string[];
  /** Exact matches saved straight away (setting on); their site access is kept for research. */
  used: { key: string; domain: string }[];
  /** No match, several, uncertain: the template. */
  template: string[];
  /** Chrome access wasn't given for any candidate: nothing saved, tried again next run. */
  noAccess: string[];
  notDone: string[];
}

/**
 * Looks for each company's website. The caller has already asked for site
 * access to every candidate (from the click). Access is given back after
 * each company, except an exact match used straight away, which research
 * reads next.
 */
export async function findWebsites(
  targets: readonly FindTarget[],
  opts: { useExact: boolean; onEvent?: (e: RunEvent) => void; cancelled?: () => boolean; now?: () => Date },
): Promise<FindRunResult> {
  const now = opts.now ?? (() => new Date());
  const emit = (e: RunEvent) => opts.onEvent?.(e);
  const out: FindRunResult = { found: [], used: [], template: [], noAccess: [], notDone: [] };
  for (let i = 0; i < targets.length; i++) {
    const { company } = targets[i]!;
    if (opts.cancelled?.()) {
      for (const rest of targets.slice(i)) {
        out.notDone.push(rest.company.key);
        emit({ key: rest.company.key, stage: "not_done" });
      }
      break;
    }
    emit({ key: company.key, stage: "finding" });
    const domains = targetDomains(targets[i]!);
    const candidates: WebsiteFind["candidates"] = [];
    let match: WebsiteFind["match"];
    let accessed = 0;
    for (const domain of domains) {
      if (!(await hasSiteAccess(domain))) continue;
      accessed++;
      const read = await readSite(domain, undefined, now(), { homeOnly: true });
      if (!read.ok) {
        candidates.push({ domain, outcome: read.kind === "off_site" ? "failed_check" : "unreachable" });
        continue;
      }
      const id = checkIdentity({ companyName: company.name, domain, site: read });
      const outcome = judgeCandidate(company.name, domain, id);
      candidates.push({ domain, outcome });
      if (outcome === "exact" && id.ok) match = { domain, matched: id.matched, title: read.home.title.slice(0, 300) };
    }
    if (accessed === 0 && domains.length > 0) {
      out.noAccess.push(company.key);
      emit({ key: company.key, stage: "failed", message: "Chrome access to its possible websites wasn't given." });
      continue;
    }
    const result = overallResult(candidates.map((c) => c.outcome));
    const find: WebsiteFind = { key: company.key, name: company.name, checkedAt: now().toISOString(), result, candidates };
    const useNow = result === "exact" && match && opts.useExact;
    if (result === "exact" && match) find.match = match;
    if (useNow) find.used = "auto";
    await removeSiteAccess(useNow ? domains.filter((d) => d !== match!.domain) : domains);
    await saveFind(find);
    if (useNow) {
      await setOverride(company.key, match!.domain);
      out.used.push({ key: company.key, domain: match!.domain });
      emit({ key: company.key, stage: "found", message: `Using ${match!.domain}.` });
    } else if (result === "exact") {
      out.found.push(company.key);
      emit({ key: company.key, stage: "found", message: `${match!.domain}: confirm it in the list above.` });
    } else {
      out.template.push(company.key);
      emit({ key: company.key, stage: "template", message: FIND_RESULT_TEXT[result] });
    }
  }
  return out;
}
