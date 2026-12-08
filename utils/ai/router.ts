/**
 * Automatic switching between AI providers (docs/ai-providers-design.md
 * §3.2, §16, §17). One job call tries the user's providers in order; each
 * failure class has its own action (errors.ts ERROR_ACTIONS):
 *
 * - bad key / payment: the provider is turned off (health) and the next
 *   one takes the job; Settings shows it red with a fix;
 * - quota for today: held until its reset, next provider;
 * - per-minute limit: skipped until it frees up (its Retry-After, else a
 *   minute), next provider; if every provider is limited the caller waits
 *   and tries again (it already does for Gemini);
 * - model retired: the closest current model is chosen, saved and shown,
 *   and the call retried once;
 * - outage / timeout: backoff (1, 5, 15, 60 min), next provider;
 * - blocked: next provider; unreadable: once more, then next;
 * - offline: stop (every provider is affected).
 *
 * Only free providers are "recommended"; a paid provider is used only when
 * the user turned it on, and only after every free one failed. The Writer
 * (and résumé reading, which also sees the profile) never goes to a
 * provider that may train on inputs unless the user confirmed the opt-out.
 * When every provider fails, the caller falls back to the template.
 */
import { AI_PRESETS, canDoJob, presetById, type AiJob, type PresetId } from "@/shared/aiProviders";
import type { GenerateKind } from "../gemini";
import { learnLimit, loadBudget, loadUsage, markExhausted, recordRequest, type CountedResult, type UsageKind } from "../geminiUsage";
import { callProvider, listModels, type AiCallRequest, type AiCallResult } from "./adapters";
import { ERROR_ACTIONS, type AiErrorClass } from "./errors";
import { availability } from "./health";
import { closestModel } from "./models";
import { loadHealth, loadProviders, recordFailure, recordModelChange, recordSuccess, type ProviderSetup } from "./store";

/** Which job each existing use is (until step 4 splits research into Readers and a Checker). */
export const JOB_OF: Record<UsageKind, AiJob> = { research: "reader", drafting: "writer", profile: "writer" };

/**
 * "Use recommended": free providers only, best first per job (bench of
 * 8 Dec 2026: Gemini and Groq confirmed the most facts; Gemini stays first
 * as the provider most users already have, and Groq takes over when it is
 * overloaded). Paid providers come only from the user's own choice.
 */
export const RECOMMENDED: Record<AiJob, readonly PresetId[]> = {
  reader: ["gemini", "groq", "cloudflare", "mistral", "openrouter"],
  checker: ["gemini", "groq", "cloudflare", "mistral", "openrouter"],
  writer: ["gemini", "groq", "cloudflare", "mistral", "openrouter"],
};

/**
 * Providers limiting requests per minute, skipped until this time (ms on
 * the caller's clock). Spacing between calls stays with the callers for
 * now (12 s, the slowest provider's); step 5 moves it here per provider.
 */
const limitedUntil = new Map<PresetId, number>();
const PER_MINUTE_WAIT_MS = 60_000;

/** For tests. */
export function resetRouter(): void {
  limitedUntil.clear();
}

export interface Attempt {
  provider: PresetId;
  model: string;
  ms: number;
  cls?: AiErrorClass;
  /** What Striker did about it, in plain words (shown on the draft and in Settings). */
  note?: string;
}

export type RoutedResult =
  | { ok: true; json: unknown; model: string; provider: PresetId; attempts: Attempt[] }
  | { ok: false; kind: GenerateKind | "budget"; message: string; model?: string; attempts: Attempt[] };

/** Providers in the order they get this job, with why the others don't. */
export async function candidates(
  job: AiJob,
  opts: { now?: number; promptChars?: number; enforceGeminiBudget?: boolean; geminiKey?: string } = {},
): Promise<{ order: ProviderSetup[]; skipped: { provider: PresetId; why: string }[] }> {
  const now = opts.now ?? Date.now();
  const [setups, health] = await Promise.all([loadProviders(), loadHealth()]);
  // The caller's Gemini key counts as the Gemini provider when none is stored yet.
  const gk = opts.geminiKey?.trim();
  if (gk && !setups.some((s) => s.id === "gemini")) setups.push({ id: "gemini", key: gk, model: "auto", enabled: true });
  const byId = new Map(setups.filter((s) => s.enabled).map((s) => [s.id, s]));
  const ids = [...RECOMMENDED[job], ...AI_PRESETS.filter((p) => p.tier === "paid").map((p) => p.id)];
  const order: ProviderSetup[] = [];
  const skipped: { provider: PresetId; why: string }[] = [];
  for (const id of ids) {
    const s = byId.get(id);
    if (!s) continue;
    const p = presetById(id)!;
    const av = availability(health[id], now);
    if (!canDoJob(p, job, s)) skipped.push({ provider: id, why: "may train on what it's sent; confirm the opt-out on its card to use it for this" });
    else if (!av.ok) skipped.push({ provider: id, why: av.why === "disabled" ? "turned off until you fix it in Settings" : av.why === "held" ? "today's limit is used up" : "having problems; tried again later" });
    else if ((limitedUntil.get(id) ?? 0) > now) skipped.push({ provider: id, why: "limiting requests right now" });
    else if (p.tokensPerMinute && opts.promptChars && (opts.promptChars + 2_000) / 4 > p.tokensPerMinute * 0.9 - 1_024)
      skipped.push({ provider: id, why: "this request is larger than its per-minute limit" });
    else order.push(s);
  }
  if (opts.enforceGeminiBudget && order.some((s) => s.id === "gemini")) {
    const [u, budget] = await Promise.all([loadUsage(new Date(now)), loadBudget()]);
    if (u.exhausted || u.requests >= budget) {
      skipped.push({ provider: "gemini", why: u.exhausted ? "today's limit is used up" : `today's budget (${budget} requests) is used up` });
      return { order: order.filter((s) => s.id !== "gemini"), skipped };
    }
  }
  return { order, skipped };
}

const label = (id: PresetId) => presetById(id)?.label ?? id;

/** How a non-Gemini model is shown on drafts: "openai/gpt-oss-120b (Groq)". Gemini keeps "models/…". */
const shownModel = (id: PresetId, model: string) => (presetById(id)?.kind === "gemini" ? model : `${model} (${label(id)})`);

/**
 * Runs one AI call for a job, switching providers as needed. Returns the
 * same shape the research and drafting code already handles; a failure
 * means no provider could do it (the caller uses the template).
 */
export async function routeGenerate(
  kind: UsageKind,
  req: Omit<AiCallRequest, "onAttempt">,
  opts: { enforceBudget?: boolean; now?: () => Date; geminiKey?: string } = {},
): Promise<RoutedResult> {
  const job = JOB_OF[kind];
  const nowDate = opts.now ?? (() => new Date());
  const nowMs = () => nowDate().getTime();
  const { order, skipped } = await candidates(job, {
    now: nowMs(),
    promptChars: req.system.length + req.prompt.length,
    enforceGeminiBudget: opts.enforceBudget ?? true,
    ...(opts.geminiKey ? { geminiKey: opts.geminiKey } : {}),
  });
  const attempts: Attempt[] = [];
  if (order.length === 0) return noProvider(skipped, attempts);

  for (const s of order) {
    const p = presetById(s.id)!;
    const cfg = { id: s.id, key: s.key, model: s.model, ...(s.accountId ? { accountId: s.accountId } : {}) };
    const call = (): Promise<AiCallResult> =>
      callProvider(cfg, { ...req, ...(p.kind === "gemini" ? { onAttempt: () => recordRequest(kind, nowDate()).then(() => undefined) } : {}) });
    let r = await call();
    let retried = false;
    for (;;) {
      attempts.push({ provider: s.id, model: r.model, ms: r.ms, ...(r.ok ? {} : { cls: r.cls }) });
      if (r.ok) {
        await recordSuccess(s.id);
        limitedUntil.delete(s.id);
        return { ok: true, json: r.json, model: shownModel(s.id, r.model), provider: s.id, attempts };
      }
      const action = ERROR_ACTIONS[r.cls];
      const note = (text: string) => (attempts[attempts.length - 1]!.note = text);
      if (action === "stop") return { ok: false, kind: "offline", message: r.message, model: r.model, attempts };
      if (action === "disable") {
        await recordFailure(s.id, { cls: r.cls }, nowMs());
        note(`${r.message} Fix it in Settings → AI providers.`);
      } else if (action === "hold_today") {
        await recordFailure(s.id, r.retryAfterMs !== undefined ? { cls: r.cls, resetAt: nowMs() + r.retryAfterMs } : { cls: r.cls }, nowMs());
        if (p.kind === "gemini") {
          await learnLimit(nowDate());
          await markExhausted(nowDate());
        }
        note(r.message);
      } else if (action === "wait_once") {
        limitedUntil.set(s.id, nowMs() + Math.min(r.retryAfterMs ?? PER_MINUTE_WAIT_MS, 10 * PER_MINUTE_WAIT_MS));
        note(r.message);
      } else if (action === "switch_model" && !retried) {
        retried = true;
        const list = await listModels(cfg);
        const next = list.ok ? closestModel(cfg.model, list.models, p.models) : null;
        if (next) {
          await recordModelChange(s.id, cfg.model, next, nowMs());
          note(`${label(s.id)} no longer offers ${cfg.model}; Striker switched to ${next}.`);
          cfg.model = next;
          r = await call();
          continue;
        }
        note(`${r.message} Choose another model in Settings → AI providers.`);
      } else if (action === "backoff") {
        await recordFailure(s.id, { cls: r.cls }, nowMs());
        note(r.message);
      } else if (action === "retry_then_next" && !retried) {
        retried = true;
        r = await call();
        continue;
      } else note(r.message);
      break;
    }
  }
  return allFailed(attempts);
}

function noProvider(skipped: { provider: PresetId; why: string }[], attempts: Attempt[]): RoutedResult {
  if (skipped.length === 0) return { ok: false, kind: "empty", message: "Add an AI provider in Settings first.", attempts };
  const why = skipped.map((s) => `${label(s.provider)}: ${s.why}`).join("; ");
  const budgetOnly = skipped.every((s) => /budget/.test(s.why));
  const dailyOnly = skipped.every((s) => /today's (?:limit|budget)/.test(s.why));
  const limited = skipped.every((s) => /today's (?:limit|budget)|limiting requests/.test(s.why));
  const kind: GenerateKind | "budget" = budgetOnly ? "budget" : dailyOnly ? "daily_limit" : limited ? "rate_limited" : "other";
  return { ok: false, kind, message: `No AI provider can take this right now (${why}). Striker uses your template instead.`, attempts };
}

/** Every provider failed: the kind the existing callers act on (split, stop or give up). */
function allFailed(attempts: Attempt[]): RoutedResult {
  const classes = new Set(attempts.map((a) => a.cls));
  const kind: GenerateKind =
    classes.has("timeout")
      ? "timeout"
      : classes.has("unreadable")
        ? "bad_reply"
        : [...classes].every((c) => c === "quota_today")
          ? "daily_limit"
          : [...classes].every((c) => c === "quota_today" || c === "rate_limited")
            ? "rate_limited"
          : [...classes].every((c) => c === "bad_key" || c === "payment")
            ? "invalid"
            : [...classes].every((c) => c === "blocked")
              ? "blocked"
              : "other";
  const tried = [...new Set(attempts.map((a) => label(a.provider)))];
  const last = attempts[attempts.length - 1];
  const lastNote = last?.note ?? "";
  return {
    ok: false,
    kind,
    message:
      tried.length === 1
        ? `${lastNote} Try again later.`.trim()
        : `Every AI provider failed (${tried.join(", ")})${lastNote ? `. Last: ${lastNote}` : ""} Striker uses your template where it can; sending isn't affected.`,
    ...(last ? { model: last.model } : {}),
    attempts,
  };
}

/** The router as a drop-in for countedGenerate (same result shape). */
export async function routedGenerate(kind: UsageKind, req: Omit<AiCallRequest, "onAttempt">, opts: { enforceBudget?: boolean; now?: () => Date; geminiKey?: string } = {}): Promise<CountedResult & { provider?: PresetId; attempts?: Attempt[] }> {
  const r = await routeGenerate(kind, req, opts);
  if (r.ok) return { ok: true, json: r.json, model: r.model, provider: r.provider, attempts: r.attempts };
  return { ok: false, kind: r.kind, message: r.message, ...(r.model ? { model: r.model } : {}), attempts: r.attempts } as CountedResult & { attempts: Attempt[] };
}
