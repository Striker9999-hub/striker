/** Everything the campaign steps read, in one load (M9 §4), plus starting a batch of ready-made emails. */
import { inCampaign, loadAllContacts, oncePerAddress, type Contact, type ContactList } from "@/utils/contacts";
import { batchLimit, routeContacts, type RoutedCompany, type RoutedContact } from "@/utils/draftRouting";
import { loadCurrentBatch, newBatch, saveBatch, setCurrentBatch, loadTemplateUnresearched, loadUseTemplate, queuedContactTimes, type DraftBatch } from "@/utils/draftStore";
import { loadNotNowDays } from "@/utils/notNow";
import { loadFollowUpDays, loadFollowUpFacts, refreshFollowUpFacts, type FollowUpFacts } from "@/utils/followUps";
import { loadBudget, loadUsage, type Usage } from "@/utils/geminiUsage";
import { loadReadiness, loadTemplate, type Readiness } from "@/utils/profileStore";
import { groupCompanies, type GroupableContact, type ResearchCompany, type WebsiteOverrides } from "@/utils/researchDomains";
import { companiesWithKeptPages } from "@/utils/researchPages";
import { loadOverrides, loadResearch, type CompanyResearch } from "@/utils/researchStore";
import { loadGeminiKey, loadSendSettings } from "@/utils/settings";
import type { EmailTemplate } from "@/utils/template";
import { loadFinds, loadUseExactMatches, type WebsiteFind } from "@/utils/websiteFinder";

export interface CampaignData {
  all: { list: ContactList; contact: Contact }[];
  lists: ContactList[];
  overrides: WebsiteOverrides;
  /** Companies of the contacts selected for campaigns, in CSV order. */
  companies: ResearchCompany[];
  records: Record<string, CompanyResearch | null>;
  routed: RoutedCompany[];
  kept: Set<string>;
  finds: Record<string, WebsiteFind>;
  useExact: boolean;
  locations: Map<string, string | undefined>;
  key: string;
  usage: Usage;
  budget: number;
  readiness: Readiness;
  template: EmailTemplate | null;
  limit: number;
  batch: DraftBatch | null;
}

export type Included = RoutedContact & { route: Exclude<RoutedContact["route"], { kind: "left_out" }> };

export function toGroupable({ list, contact }: { list: ContactList; contact: Contact }): GroupableContact {
  const g: GroupableContact = { listId: list.id, id: contact.id, email: contact.email };
  for (const k of ["company", "website", "firstName", "lastName", "fullName", "title"] as const) if (contact[k]) g[k] = contact[k];
  return g;
}

export async function loadCampaignData(now = new Date()): Promise<CampaignData> {
  const [all, overrides, key, usage, budget, finds, useExact, readiness, template, settings, queuedAt, useTemplate, templateUnresearched, batch, notNowDays] = await Promise.all([
    loadAllContacts(),
    loadOverrides(),
    loadGeminiKey(),
    loadUsage(),
    loadBudget(),
    loadFinds(),
    loadUseExactMatches(),
    loadReadiness(),
    loadTemplate(),
    loadSendSettings(),
    queuedContactTimes(),
    loadUseTemplate(),
    loadTemplateUnresearched(),
    loadCurrentBatch(),
    loadNotNowDays(),
  ]);
  const queued = new Set(queuedAt.keys());
  const selected = oncePerAddress(all.filter(inCampaign));
  const followUps = selected.some((x) => x.list.followUp || x.list.weekendNote) ? await followUpFactsFor(now) : null;
  const followUpDays = await loadFollowUpDays();
  const companies = groupCompanies(selected.map(toGroupable), overrides);
  const records: Record<string, CompanyResearch | null> = {};
  await Promise.all(companies.map(async (c) => (records[c.key] = await loadResearch(c.key))));
  const routed = routeContacts({ contacts: all, overrides, records, queued, queuedAt, useTemplate, now, templateUnresearched, notNowDays, followUps, followUpDays });
  const kept = await companiesWithKeptPages(companies);
  const locations = new Map(selected.map((x) => [`${x.list.id}:${x.contact.id}`, x.contact.location]));
  const lists = [...new Map(all.map((x) => [x.list.id, x.list])).values()];
  return { all, lists, overrides, companies, records, routed, kept, finds, useExact, locations, key, usage, budget, readiness, template, limit: batchLimit(settings.dailySends), batch };
}

/** Follow-up facts at most 5 minutes old: read again from the sender when older (the cache when it can't be reached). */
async function followUpFactsFor(now: Date): Promise<FollowUpFacts | null> {
  const cached = await loadFollowUpFacts();
  if (cached && now.getTime() - Date.parse(cached.checkedAt) < FOLLOW_UP_FRESH_MS) return cached;
  return (await refreshFollowUpFacts(now)) ?? cached;
}
const FOLLOW_UP_FRESH_MS = 5 * 60_000;

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const routedContacts = (d: CampaignData) => d.routed.flatMap((rc) => rc.contacts);
/** Contacts that can get an email now (AI or template). */
export const included = (d: CampaignData) => routedContacts(d).filter((c): c is Included => c.route.kind !== "left_out");
/** Left out for good in this campaign (do-not-contact, contacted, queued); "not researched" isn't: Prepare researches it. */
export const leftOut = (d: CampaignData) => routedContacts(d).filter((c) => c.route.kind === "left_out" && c.route.reason !== "not_researched");

/** Every contact picked has a ready-made email from its file. */
export const allReady = (d: CampaignData) => {
  const inc = included(d);
  return inc.length > 0 && inc.every((c) => c.route.kind === "template" && c.route.reason === "ready");
};

/**
 * Ready-made emails (11 Dec 2026): when every picked contact has one, the
 * campaign skips Write: the batch is made from the file's subjects and bodies
 * and Review opens. Returns false (nothing changed) otherwise, or while a
 * campaign is already in preparation.
 */
export async function startReadyBatch(now = new Date()): Promise<boolean> {
  const d = await loadCampaignData(now);
  if (d.batch || !allReady(d)) return false;
  const b = await saveBatch(newBatch(included(d).slice(0, d.limit), d.template, now));
  await setCurrentBatch(b.id);
  return true;
}
