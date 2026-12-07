/**
 * One research run (M5 design §3–§8). For each company, in order:
 * site access → read the site → identity check → name search → (batched)
 * Gemini summary → save. Each company is saved as soon as it's done
 * (NFR08); site access is given back as soon as its pages are read (R2).
 * Page text lives only in memory until its summary is checked; if the
 * summary fails, the pages are kept in session memory (researchPages.ts)
 * so trying again doesn't read the site again.
 */
import { checkIdentity, findPerson, HOLD_MESSAGES } from "./identity";
import type { ResearchCompany } from "./researchDomains";
import { dropPages, keepPages, keptPages, type KeptPages } from "./researchPages";
import { loadResearch, saveFailed, saveHeld, saveNothing, saveOutcome, type ReadPageInfo } from "./researchStore";
import { summariseCompanies, unknownFacts, type Fact, type RequestCounts, type RequestTiming, type StopReason, type SummaryInput } from "./researchSummary";
import { hasSiteAccess, removeSiteAccess } from "./siteAccess";
import { companyText, FETCH_MESSAGES, isPassingFailure, readSite } from "./siteReader";
import { RESEARCH_PER_REQUEST } from "./geminiUsage";

/** finding / found / template: looking for a company's website (M5.1). */
export type RunStage = "reading" | "summarising" | "done" | "held" | "none" | "failed" | "not_done" | "finding" | "found" | "template";

export interface RunEvent {
  key: string;
  stage: RunStage;
  message?: string;
}

export interface RunResult {
  done: string[];
  held: string[];
  none: string[];
  /** Went wrong on the way (timeout, no answer, no access): ticked again for next time. */
  failed: string[];
  notDone: string[];
  /** Gemini requests this run, by why each was sent. */
  requests: RequestCounts;
  /** Each Gemini request: why, how long it took, how it ended. */
  timings: RequestTiming[];
  stopped?: StopReason | "error";
  message?: string;
}

interface Pending {
  company: ResearchCompany & { domain: string };
  input: SummaryInput;
  extra: Fact[];
  pages: ReadPageInfo[];
  identity: string;
}

/** Up to 2 mentions per contact of their name on the company's pages (FR10); names stay local. */
function personFacts(company: ResearchCompany, pages: readonly { url: string; title: string; text: string }[], retrievedAt: string): Fact[] {
  const out: Fact[] = [];
  for (const c of company.contacts) {
    if (!c.name) continue;
    for (const m of findPerson(c.name, pages)) {
      const page = pages.find((p) => p.url === m.url);
      out.push({ kind: "person", text: `${c.name} is mentioned on ${page?.title || m.url}.`, quote: m.quote, url: m.url, retrievedAt, label: "confirmed", origin: "research", about: c.email });
    }
  }
  return out.slice(0, 8);
}

export const CONTACT_MARK = "[contact]";

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Replaces the company's contacts' full names and email addresses in page
 * text with [contact], so they never reach Gemini (R5). Names are matched
 * as whole words, case-insensitively, with any spacing between parts.
 */
export function withoutContacts(text: string, contacts: readonly { name: string; email: string }[]): string {
  let out = text;
  for (const c of contacts) {
    if (c.email) out = out.replace(new RegExp(escapeRe(c.email), "gi"), CONTACT_MARK);
    const parts = c.name.trim().split(/\s+/).filter((p) => p.length >= 2);
    if (parts.length >= 2) out = out.replace(new RegExp(`(?<![\\p{L}])${parts.map(escapeRe).join("[\\s\\u00a0]+(?:[\\p{L}.]+[\\s\\u00a0]+)?")}(?![\\p{L}])`, "giu"), CONTACT_MARK);
  }
  return out;
}

/**
 * Researches companies that have a domain. The caller must already have
 * site access (requested from a click, R2).
 */
export async function runResearch(
  key: string,
  companies: readonly ResearchCompany[],
  opts: { onEvent?: (e: RunEvent) => void; cancelled?: () => boolean; now?: () => Date } = {},
): Promise<RunResult> {
  const now = opts.now ?? (() => new Date());
  const emit = (e: RunEvent) => opts.onEvent?.(e);
  const result: RunResult = { done: [], held: [], none: [], failed: [], notDone: [], requests: {}, timings: [] };
  const pending: Pending[] = [];
  const queue = companies.filter((c): c is ResearchCompany & { domain: string } => !!c.domain);
  let stopped = false;

  const flush = async () => {
    if (pending.length === 0) return;
    const batch = pending.splice(0, pending.length);
    batch.forEach((p) => emit({ key: p.company.key, stage: "summarising" }));
    const out = await summariseCompanies(
      key,
      batch.map((p) => p.input),
      {
        cancelled: opts.cancelled,
        onResult: async (id, outcome) => {
          const p = batch.find((b) => b.input.id === id)!;
          const c = p.company;
          if (outcome.ok) {
            await saveOutcome({
              key: c.key,
              domain: c.domain,
              name: c.name,
              facts: [...outcome.facts, ...p.extra],
              pages: p.pages,
              dropped: outcome.dropped,
              identity: p.identity,
              researchedAt: p.input.retrievedAt,
              ...(p.input.careersElsewhere ? { careersElsewhere: p.input.careersElsewhere } : {}),
              note: "The pages had nothing Striker could use.",
            });
            await dropPages(c.key);
            result.done.push(c.key);
            emit({ key: c.key, stage: "done" });
          } else {
            // The pages stay kept, so trying again only asks Gemini.
            await saveFailed({ key: c.key, domain: c.domain, name: c.name, note: `Couldn't summarise: ${outcome.message}`, at: now().toISOString() });
            result.failed.push(c.key);
            emit({ key: c.key, stage: "failed", message: outcome.message });
          }
        },
      },
    );
    result.timings.push(...out.timings);
    for (const [why, n] of Object.entries(out.requests) as [keyof RequestCounts, number][]) result.requests[why] = (result.requests[why] ?? 0) + n;
    if (out.stopped) {
      stopped = true;
      result.stopped = out.stopped;
      if (out.message) result.message = out.message;
      for (const id of out.remaining) {
        const p = batch.find((b) => b.input.id === id)!;
        result.notDone.push(p.company.key);
        emit({ key: p.company.key, stage: "not_done" });
      }
    }
  };

  for (let i = 0; i < queue.length; i++) {
    const c = queue[i]!;
    if (stopped || opts.cancelled?.()) {
      if (!stopped) result.stopped = "cancelled";
      for (const rest of queue.slice(i)) {
        result.notDone.push(rest.key);
        emit({ key: rest.key, stage: "not_done" });
      }
      break;
    }
    const prev = await loadResearch(c.key);
    const kept = await keptPages(c.key, c.domain, now());
    let site: Pick<KeptPages, "pages" | "careersElsewhere" | "retrievedAt">;
    let identity = "confirmed by you";
    if (kept) {
      // Read and checked on an earlier try: no site access or identity check needed.
      emit({ key: c.key, stage: "reading", message: "Using the pages read earlier." });
      site = kept;
      identity = kept.identity || identity;
    } else {
      emit({ key: c.key, stage: "reading" });
      if (!(await hasSiteAccess(c.domain))) {
        await saveFailed({ key: c.key, domain: c.domain, name: c.name, note: "Chrome access to this site wasn't given.", at: now().toISOString() });
        result.failed.push(c.key);
        emit({ key: c.key, stage: "failed", message: "Access not given." });
        continue;
      }
      const read = await readSite(c.domain, undefined, now());
      await removeSiteAccess([c.domain]);
      if (!read.ok) {
        if (read.kind === "off_site" && !prev?.userConfirmed) {
          await saveHeld({ key: c.key, domain: c.domain, name: c.name, reason: "redirected", ...(read.redirectedTo ? { detail: read.redirectedTo } : {}), researchedAt: read.retrievedAt });
          result.held.push(c.key);
          emit({ key: c.key, stage: "held", message: HOLD_MESSAGES.redirected });
        } else if (isPassingFailure(read.kind, read.status)) {
          const note = FETCH_MESSAGES[read.kind];
          await saveFailed({ key: c.key, domain: c.domain, name: c.name, note, at: read.retrievedAt });
          result.failed.push(c.key);
          emit({ key: c.key, stage: "failed", message: note });
        } else {
          const note = read.kind === "off_site" ? `It redirects to ${read.redirectedTo ?? "another site"}; type that website instead.` : FETCH_MESSAGES[read.kind];
          await saveNothing({ key: c.key, domain: c.domain, name: c.name, note, researchedAt: read.retrievedAt });
          result.none.push(c.key);
          emit({ key: c.key, stage: "none", message: note });
        }
        continue;
      }
      if (!prev?.userConfirmed) {
        const id = checkIdentity({ companyName: c.name, domain: c.domain, site: read });
        if (!id.ok) {
          await saveHeld({ key: c.key, domain: c.domain, name: c.name, reason: id.reason, ...(id.detail ? { detail: id.detail } : {}), researchedAt: read.retrievedAt });
          result.held.push(c.key);
          emit({ key: c.key, stage: "held", message: HOLD_MESSAGES[id.reason] });
          continue;
        }
        identity = `${id.matchedBy === "text" ? "name in the text" : id.matchedBy === "initials" ? "initials" : "name"}: ${id.matched}`;
      }
      site = read;
    }
    const { text, sent } = companyText(site.pages.map((p) => ({ ...p, text: withoutContacts(p.text, c.contacts) })));
    const pages: ReadPageInfo[] = site.pages.map((p) => ({ url: p.url, kind: p.kind, title: p.title, ...(p.publishedAt ? { publishedAt: p.publishedAt } : {}) }));
    const extra = [...unknownFacts({ sent, ...(site.careersElsewhere ? { careersElsewhere: site.careersElsewhere } : {}) }), ...personFacts(c, site.pages, site.retrievedAt)];
    if (sent.length === 0) {
      await saveOutcome({ key: c.key, domain: c.domain, name: c.name, facts: extra, pages, identity, researchedAt: site.retrievedAt, note: "This site shows little text without JavaScript." });
      await dropPages(c.key);
      result.done.push(c.key);
      emit({ key: c.key, stage: "done" });
      continue;
    }
    const input: SummaryInput = { id: c.domain, name: c.name, text, sent, retrievedAt: site.retrievedAt, ...(site.careersElsewhere ? { careersElsewhere: site.careersElsewhere } : {}) };
    if (!kept) await keepPages(c.key, { domain: c.domain, retrievedAt: site.retrievedAt, identity, pages: site.pages, ...(site.careersElsewhere ? { careersElsewhere: site.careersElsewhere } : {}) });
    pending.push({ company: c, input, extra, pages, identity });
    if (pending.length >= RESEARCH_PER_REQUEST) await flush();
  }
  if (!stopped) await flush();
  return result;
}
