/**
 * What a campaign needs next (M9 U3, U4). The research choices moved here
 * unchanged from the Research page, so the Prepare step makes the same ones.
 */
import { notSearched } from "./findWebsite";
import type { ResearchCompany } from "./researchDomains";
import { isStale, type CompanyResearch } from "./researchStore";
import { isFreshFind, type FindTarget, type WebsiteFind } from "./websiteFinder";
import type { DraftBatch } from "./draftStore";
import type { CampaignStep } from "./appNav";

/** The saved research, when it's for the company's current domain. */
export function currentRecord(c: ResearchCompany, rec: CompanyResearch | null | undefined): CompanyResearch | null {
  return rec && rec.domain === c.domain ? rec : null;
}

/** No website from the list, but one can be looked for (M5.1). */
export const findable = (c: ResearchCompany) => notSearched(c) === null;

/**
 * Ticked by default: has a website and is not researched, failed, stale, or
 * a held company the user confirmed; or no website, and none looked for in
 * the last 30 days.
 */
export function wantsResearch(c: ResearchCompany, rec: CompanyResearch | null, find: WebsiteFind | undefined, now: Date): boolean {
  if (!c.domain) return findable(c) && !(find && isFreshFind(find, now));
  if (!rec || !rec.researchedAt || rec.status === "failed") return true;
  if (rec.status === "held") return !!rec.userConfirmed;
  return isStale(rec, now);
}

export const canTick = (c: ResearchCompany, rec: CompanyResearch | null) => (c.domain ? !(rec?.status === "held" && !rec.userConfirmed) : findable(c));

export const findTarget = (c: ResearchCompany, locations: Map<string, string | undefined>): FindTarget => ({
  company: { key: c.key, name: c.name },
  locations: c.contacts.map((x) => locations.get(`${x.listId}:${x.contactId}`)),
});

/** A draft still to be written: AI not drafted yet (or failed), or waiting for a template. */
export const isUndrafted = (d: DraftBatch["drafts"][number]) => (d.mode === "ai" && (d.state === "pending" || d.state === "failed")) || d.state === "needs_template";

/** U3: no batch → Contacts; drafts missing → Prepare; drafted, not queued → Review; queued → Send & track. */
export function campaignStep(batch: DraftBatch | null): CampaignStep {
  if (!batch) return "contacts";
  if (batch.queuedAt) return "send";
  return batch.drafts.some(isUndrafted) ? "prepare" : "review";
}
