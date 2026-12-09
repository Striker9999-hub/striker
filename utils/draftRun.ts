/**
 * Running drafting for a batch (M6 design §8): loads what Gemini needs,
 * drafts the batch's pending AI contacts, and saves each draft as soon as
 * it arrives (NFR08). Personal lines for template drafts (D9) run the same
 * way.
 */
import { draftContacts, draftPersonalLines, type DraftContext } from "./drafting";
import { loadBatch, templateDraft, updateBatchDraft, type Draft, type DraftBatch } from "./draftStore";
import { loadAboutForWriter, loadPreferences, loadSample, loadTemplate } from "./profileStore";
import { loadResearch, type CompanyResearch } from "./researchStore";
import type { RequestCounts, RequestTiming, StopReason } from "./researchSummary";
import { analyzeSample } from "./sampleEmail";
import { lineSurroundings } from "./template";

export interface DraftRunResult {
  done: number;
  failed: number;
  notDone: number;
  stopped?: StopReason | "error";
  message?: string;
  requests: RequestCounts;
  timings: RequestTiming[];
}

/** The style used when no sample email is saved. */
const DEFAULT_SAMPLE = { text: "", greeting: "Hi {first_name},", closing: "Best,", callToAction: "", tone: "friendly" as const, savedAt: "" };

/** What AI drafting needs; `missing` names what the user still has to set up. */
export async function loadDraftContext(companyKeys: readonly string[], now = new Date()): Promise<{ ctx: DraftContext | null; missing: string[] }> {
  const [about, prefs, saved] = await Promise.all([loadAboutForWriter(now), loadPreferences(), loadSample()]);
  const missing = [!about && "About you", !prefs && "your name and signature"].filter((m): m is string => !!m);
  if (!about || !prefs) return { ctx: null, missing };
  // The sample email is optional (UX redesign §10.1): without one, a plain friendly style.
  const sample = saved ?? DEFAULT_SAMPLE;
  const records: Record<string, CompanyResearch | null> = {};
  for (const k of new Set(companyKeys)) records[k] = await loadResearch(k);
  const shape = analyzeSample(sample.text);
  return { ctx: { about, prefs, sample: { ...sample, words: shape.words, paragraphs: shape.paragraphs, avgSentenceWords: shape.avgSentenceWords }, records, now }, missing };
}

/** AI drafts still to write: never drafted, or failed before. */
export const toDraft = (b: DraftBatch) => b.drafts.filter((d) => d.mode === "ai" && (d.state === "pending" || d.state === "failed"));

/** Template drafts that may get a Gemini personal line: drafted, not edited, no line yet, and the company has facts. */
export function wantsLine(d: Draft, records: Readonly<Record<string, CompanyResearch | null>>): boolean {
  if (d.mode !== "template" || d.state !== "drafted" || d.edited || d.personalLine || d.lineDropped) return false;
  return (records[d.company.key]?.facts ?? []).some((f) => f.kind !== "person" && f.label !== "unknown");
}

/**
 * Drafts the batch's pending AI contacts, or only `onlyIds` (Regenerate:
 * those are drafted again whatever their state).
 */
export async function runDrafting(key: string, batchId: string, opts: { cancelled?: () => boolean; onSaved?: (b: DraftBatch) => void; onlyIds?: readonly string[] } = {}): Promise<DraftRunResult> {
  const batch = await loadBatch(batchId);
  const result: DraftRunResult = { done: 0, failed: 0, notDone: 0, requests: {}, timings: [] };
  if (!batch) return result;
  const only = opts.onlyIds ? new Set(opts.onlyIds) : null;
  const pending = only ? batch.drafts.filter((d) => d.mode === "ai" && only.has(d.id)) : toDraft(batch);
  if (pending.length === 0) return result;
  const { ctx, missing } = await loadDraftContext(pending.map((d) => d.company.key));
  if (!ctx) return { ...result, stopped: "error", message: `AI drafts need ${missing.join(" and ")} (Settings → Your email).`, notDone: pending.length };
  const out = await draftContacts(key, pending, ctx, {
    cancelled: opts.cancelled,
    onResult: async (id, outcome) => {
      const saved = await updateBatchDraft(batchId, id, (d) => (outcome.ok ? outcome.draft : { ...d, state: "failed", note: outcome.message }));
      if (outcome.ok) result.done++;
      else result.failed++;
      if (saved) opts.onSaved?.(saved);
    },
  });
  result.requests = out.requests;
  result.timings = out.timings;
  result.notDone = out.remaining.length;
  if (out.stopped) result.stopped = out.stopped;
  if (out.message) result.message = out.message;
  return result;
}

export async function runPersonalLines(
  key: string,
  batchId: string,
  opts: { cancelled?: () => boolean; onSaved?: (b: DraftBatch) => void; only?: (d: Draft) => boolean } = {},
): Promise<DraftRunResult> {
  const batch = await loadBatch(batchId);
  const result: DraftRunResult = { done: 0, failed: 0, notDone: 0, requests: {}, timings: [] };
  if (!batch) return result;
  const { ctx, missing } = await loadDraftContext(batch.drafts.map((d) => d.company.key));
  if (!ctx) return { ...result, stopped: "error", message: `Personal lines need ${missing.join(" and ")} (Settings → Your email).` };
  const eligible = batch.drafts.filter((d) => wantsLine(d, ctx.records) && (opts.only?.(d) ?? true));
  const template = await loadTemplate();
  if (eligible.length === 0 || !template) return result;
  const around = new Map<string, { before: string; after: string }>();
  for (const d of eligible) {
    const a = lineSurroundings(d.ready && d.templateReason === "ready" ? { subject: d.ready.subject, body: d.ready.body, fallbacks: template.fallbacks } : template, d.fields);
    if (a) around.set(d.id, a);
  }
  const out = await draftPersonalLines(key, eligible, ctx, {
    cancelled: opts.cancelled,
    around,
    onResult: async (id, outcome) => {
      if (!outcome.ok) {
        result.failed++;
        const saved = await updateBatchDraft(batchId, id, (d) => {
          if (!outcome.subject) return { ...d, lineDropped: outcome.message };
          const { mode: _m, state: _s, subject: _su, text: _t, edited: _e, ...base } = d;
          return templateDraft({ ...base, lineDropped: outcome.message, aiSubject: outcome.subject }, template, d.templateReason ?? "chosen");
        });
        if (saved) opts.onSaved?.(saved);
        return;
      }
      const saved = await updateBatchDraft(batchId, id, (d) => {
        const { mode: _m, state: _s, subject: _su, text: _t, edited: _e, ...base } = d;
        return templateDraft(
          { ...base, personalLine: outcome.line, ...(outcome.aboutText ? { personalLineAbout: outcome.aboutText } : {}), ...(outcome.subject ? { aiSubject: outcome.subject } : {}) },
          template,
          d.templateReason ?? "chosen",
        );
      });
      result.done++;
      if (saved) opts.onSaved?.(saved);
    },
  });
  result.requests = out.requests;
  result.timings = out.timings;
  result.notDone = out.remaining.length;
  if (out.stopped) result.stopped = out.stopped;
  if (out.message) result.message = out.message;
  return result;
}
