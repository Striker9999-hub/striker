/**
 * One daily Gemini request counter shared by research (M5), drafting (M6)
 * and resume reading (M4) (NFR22, M5 design §6, R8). Gemini doesn't report
 * remaining quota, so Striker counts its own requests. The day follows
 * Pacific time, when Gemini's daily limits reset. chrome.storage.local.
 */
import { generateJson, type GenerateKind, type GenerateRequest, type GenerateResult } from "./gemini";

export type UsageKind = "research" | "drafting" | "profile";

export const BUDGET_LIMITS = { default: 20, min: 1, max: 1_000 } as const;
/** Companies per research request (R8). */
export const RESEARCH_PER_REQUEST = 4;
/** Provisional until the M6 design sets it (R8). */
export const DRAFT_CONTACTS_PER_REQUEST = 5;
/** Spacing between Striker's requests, to stay under per-minute limits. */
export const REQUEST_SPACING_MS = 12_000;

const USAGE_KEY = "geminiUsage";
const BUDGET_KEY = "geminiBudget";
const LEARNED_KEY = "geminiLearnedLimit";
/** Requests kept back below a daily limit learned from Gemini's refusal. */
export const LEARNED_LIMIT_MARGIN = 1;

export interface Usage {
  /** Pacific-time day, YYYY-MM-DD. */
  day: string;
  requests: number;
  byKind: Record<UsageKind, number>;
  /** Gemini said the daily quota is used up (until this day ends). */
  exhausted: boolean;
}

const PACIFIC = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" });

export function pacificDay(now: Date): string {
  return PACIFIC.format(now);
}

/** The first moment after `now` that is a new Pacific day (to the minute). */
export function nextReset(now: Date): Date {
  const today = pacificDay(now);
  let lo = now.getTime();
  let hi = lo + 26 * 3600_000;
  while (hi - lo > 60_000) {
    const mid = Math.floor((lo + hi) / 2);
    if (pacificDay(new Date(mid)) === today) lo = mid;
    else hi = mid;
  }
  const floor = Math.floor(hi / 60_000) * 60_000;
  return new Date(pacificDay(new Date(floor)) === today ? floor + 60_000 : floor);
}

const empty = (day: string): Usage => ({ day, requests: 0, byKind: { research: 0, drafting: 0, profile: 0 }, exhausted: false });

const count = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : 0);

export async function loadUsage(now = new Date()): Promise<Usage> {
  const day = pacificDay(now);
  const raw = (await browser.storage.local.get(USAGE_KEY))[USAGE_KEY] as Record<string, unknown> | undefined;
  if (!raw || typeof raw !== "object" || raw.day !== day) return empty(day);
  const by = (raw.byKind ?? {}) as Record<string, unknown>;
  return { day, requests: count(raw.requests), byKind: { research: count(by.research), drafting: count(by.drafting), profile: count(by.profile) }, exhausted: raw.exhausted === true };
}

async function saveUsage(u: Usage): Promise<void> {
  await browser.storage.local.set({ [USAGE_KEY]: u });
}

export async function recordRequest(kind: UsageKind, now = new Date()): Promise<Usage> {
  const u = await loadUsage(now);
  const next = { ...u, requests: u.requests + 1, byKind: { ...u.byKind, [kind]: u.byKind[kind] + 1 } };
  await saveUsage(next);
  return next;
}

export async function markExhausted(now = new Date()): Promise<void> {
  await saveUsage({ ...(await loadUsage(now)), exhausted: true });
}

/** Gemini refused for the day after `accepted` requests on `day` (Pacific). */
export interface LearnedLimit {
  accepted: number;
  day: string;
}

export async function loadLearnedLimit(): Promise<LearnedLimit | null> {
  const raw = (await browser.storage.local.get(LEARNED_KEY))[LEARNED_KEY] as Record<string, unknown> | undefined;
  if (!raw || typeof raw !== "object" || !Number.isInteger(raw.accepted) || (raw.accepted as number) < 1 || typeof raw.day !== "string") return null;
  return { accepted: raw.accepted as number, day: raw.day };
}

export async function forgetLearnedLimit(): Promise<void> {
  await browser.storage.local.remove(LEARNED_KEY);
}

/**
 * Records a daily-limit refusal: every request counted today before the
 * refused one was accepted. The latest refusal replaces an earlier one.
 */
export async function learnLimit(now: Date): Promise<void> {
  const u = await loadUsage(now);
  const accepted = u.requests - 1;
  if (accepted >= 1) await browser.storage.local.set({ [LEARNED_KEY]: { accepted, day: u.day } });
}

/** The budget Striker stops at: the setting, lowered below a learned limit by LEARNED_LIMIT_MARGIN. */
export function effectiveBudget(setting: number, learned: LearnedLimit | null): number {
  if (!learned) return setting;
  return Math.min(setting, Math.max(BUDGET_LIMITS.min, learned.accepted - LEARNED_LIMIT_MARGIN));
}

export function cleanBudget(v: unknown): number {
  const n = typeof v === "string" ? Number(v.trim()) : v;
  if (typeof n !== "number" || !Number.isInteger(n)) return BUDGET_LIMITS.default;
  return Math.min(BUDGET_LIMITS.max, Math.max(BUDGET_LIMITS.min, n));
}

/** The budget as set in Settings. */
export async function loadBudgetSetting(): Promise<number> {
  const raw = (await browser.storage.local.get(BUDGET_KEY))[BUDGET_KEY];
  return raw === undefined ? BUDGET_LIMITS.default : cleanBudget(raw);
}

/** The budget research and drafting stop at (see effectiveBudget). */
export async function loadBudget(): Promise<number> {
  const [setting, learned] = await Promise.all([loadBudgetSetting(), loadLearnedLimit()]);
  return effectiveBudget(setting, learned);
}

export async function saveBudget(v: unknown): Promise<number> {
  const b = cleanBudget(v);
  await browser.storage.local.set({ [BUDGET_KEY]: b });
  return b;
}

export interface Estimate {
  research: number;
  drafting: number;
  usedToday: number;
  budget: number;
  /** Requests left in the budget today (never negative). */
  left: number;
  exhausted: boolean;
  /** Research fits in what's left today. */
  researchFits: boolean;
}

export const researchRequests = (companies: number) => Math.ceil(Math.max(0, companies) / RESEARCH_PER_REQUEST);
export const draftingRequests = (contacts: number) => Math.ceil(Math.max(0, contacts) / DRAFT_CONTACTS_PER_REQUEST);

/** Both parts and today's usage, for "before you start" (R8). */
export async function estimate(input: { companies: number; contactsToDraft: number }, now = new Date()): Promise<Estimate> {
  const [u, budget] = await Promise.all([loadUsage(now), loadBudget()]);
  const research = researchRequests(input.companies);
  const left = u.exhausted ? 0 : Math.max(0, budget - u.requests);
  return { research, drafting: draftingRequests(input.contactsToDraft), usedToday: u.requests, budget, left, exhausted: u.exhausted, researchFits: research <= left };
}

export function estimateText(e: Estimate, input: { companies: number; contactsToDraft: number }): string[] {
  const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  return [
    `Research: about ${s(e.research, "request")} (${s(input.companies, "company", "companies")}, ${RESEARCH_PER_REQUEST} per request). Slow answers or rejected facts add requests: each retry counts.`,
    `Drafting these ${s(input.contactsToDraft, "contact")} later (M6): about ${s(e.drafting, "request")} (estimate).`,
    e.exhausted ? `Used today: ${e.usedToday}. Gemini says today's limit is used up.` : `Used today: ${e.usedToday} of your ${e.budget}.`,
  ];
}

export type CountedKind = GenerateKind | "budget";
export type CountedResult = GenerateResult | { ok: false; kind: "budget"; message: string };

/**
 * generateJson that counts toward the shared daily counter. With
 * `enforceBudget`, refuses once the budget or Gemini's daily limit is
 * reached, without calling Gemini.
 */
export async function countedGenerate(kind: UsageKind, req: GenerateRequest, opts: { enforceBudget?: boolean; now?: () => Date } = {}): Promise<CountedResult> {
  const now = opts.now ?? (() => new Date());
  if (opts.enforceBudget ?? true) {
    const [u, budget] = await Promise.all([loadUsage(now()), loadBudget()]);
    if (u.exhausted) return { ok: false, kind: "daily_limit", message: "Gemini's daily free-tier limit is used up. It resets at midnight Pacific time." };
    if (u.requests >= budget) return { ok: false, kind: "budget", message: `Today's Gemini budget (${budget} requests) is used up. See Settings, or continue after midnight Pacific time.` };
  }
  const r = await generateJson({ ...req, onAttempt: () => recordRequest(kind, now()).then(() => undefined) });
  if (!r.ok && r.kind === "daily_limit") {
    await learnLimit(now());
    await markExhausted(now());
  }
  return r;
}
