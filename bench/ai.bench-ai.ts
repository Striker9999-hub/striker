/**
 * AI test bench (docs/ai-providers-design.md §15). Run: `npm run bench:ai`.
 *
 * - Companies: tests/fixtures/ai-test-set.json plus the gitignored
 *   ai-test-set.local.json (the user's shortlist).
 * - Each site is read once and cached in bench/pages.local.json, so every
 *   provider sees exactly the same pages (delete the file to re-read).
 * - Providers: every STRIKER_AI_<ID>_KEY in .env.test (GEMINI, GROQ,
 *   MISTRAL, CLOUDFLARE (+ STRIKER_AI_CLOUDFLARE_ACCOUNT_ID), CEREBRAS,
 *   OPENROUTER, OPENAI, ANTHROPIC, GEMINI_PAID). Keys are
 *   never printed. Limit with STRIKER_BENCH_PROVIDERS=groq,gemini.
 * - Records per provider and company: confirmed facts, kept facts,
 *   invented facts (dropped by the quote checks), the personal line and
 *   whether it passed its check, and time. Results go to
 *   bench/results.local.json with a `rating` (1–5) for you to fill in.
 * - Never queues or sends anything and never reads your profile.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "vitest";
import { AI_PRESETS, type PresetId } from "@/shared/aiProviders";
import { aiTransport, callProvider, listModels, type AiCallRequest, type AiCallResult, type ProviderConfig } from "@/utils/ai/adapters";
import { closestModel } from "@/utils/ai/models";
import { checkFacts, RESEARCH_SCHEMA, RESEARCH_SYSTEM, researchMaxTokens, researchPrompt, researchTimeoutMs, type DropReason, type SummaryInput } from "@/utils/researchSummary";
import { companyText, readSite, type ReadPage } from "@/utils/siteReader";
import { checkLine, LINE_SCHEMA, LINE_SYSTEM, selfClaims } from "@/utils/drafting";
import type { EvidenceFact } from "@/utils/draftStore";

const ROOT = resolve(__dirname, "..");
const PAGES_FILE = resolve(ROOT, "bench/pages.local.json");
const RESULTS_FILE = resolve(ROOT, "bench/results.local.json");
const INVENTED: readonly DropReason[] = ["quote_not_found", "unknown_url", "numbers", "beyond_quote"];

interface Company { name: string; domain: string }
interface CachedSite { domain: string; retrievedAt: string; pages: ReadPage[]; careersElsewhere?: string; error?: string }

function readEnv(): Record<string, string> {
  const file = resolve(ROOT, ".env.test");
  const out: Record<string, string> = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[0].startsWith("STRIKER_") && !!e[1]));
  if (!existsSync(file)) return out;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !(m[1]! in out)) out[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
  }
  return out;
}

function companies(): Company[] {
  const load = (f: string): Company[] => (existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as { companies: Company[] }).companies : []);
  const local = load(resolve(ROOT, "tests/fixtures/ai-test-set.local.json"));
  if (local.length === 0) say("No tests/fixtures/ai-test-set.local.json: running the 3 public companies only.");
  return [...load(resolve(ROOT, "tests/fixtures/ai-test-set.json")), ...local];
}

async function sites(list: readonly Company[]): Promise<Map<string, CachedSite>> {
  const cache: Record<string, CachedSite> = existsSync(PAGES_FILE) ? JSON.parse(readFileSync(PAGES_FILE, "utf8")) : {};
  for (const c of list) {
    if (cache[c.domain]) continue;
    const r = await readSite(c.domain);
    cache[c.domain] = r.ok
      ? { domain: c.domain, retrievedAt: r.retrievedAt, pages: r.pages, ...(r.careersElsewhere ? { careersElsewhere: r.careersElsewhere } : {}) }
      : { domain: c.domain, retrievedAt: r.retrievedAt, pages: [], error: r.kind };
    say(`Read ${c.domain}: ${r.ok ? `${r.pages.length} pages` : `failed (${r.kind})`}`);
  }
  writeFileSync(PAGES_FILE, JSON.stringify(cache, null, 1));
  return new Map(Object.entries(cache));
}

function providers(env: Record<string, string>): ProviderConfig[] {
  const only = env.STRIKER_BENCH_PROVIDERS?.split(",").map((s) => s.trim()).filter(Boolean);
  const out: ProviderConfig[] = [];
  for (const p of AI_PRESETS) {
    const key = env[`STRIKER_AI_${p.id.toUpperCase().replace(/-/g, "_")}_KEY`];
    if (!key || (only && !only.includes(p.id))) continue;
    const cfg: ProviderConfig = { id: p.id, key, model: env[`STRIKER_AI_${p.id.toUpperCase().replace(/-/g, "_")}_MODEL`] || p.defaultModel };
    if (p.needsAccountId) cfg.accountId = env[`STRIKER_AI_${p.id.toUpperCase()}_ACCOUNT_ID`] ?? "";
    out.push(cfg);
  }
  return out;
}

/** jsdom swallows console output in vitest: write to the real stdout. */
const say = (line: string) => process.stdout.write(`${line}\n`);

function table(rows: Record<string, string | number>[]): void {
  if (rows.length === 0) return;
  const cols = Object.keys(rows[0]!);
  const w = cols.map((c) => Math.max(c.length, ...rows.map((r) => String(r[c]).length)));
  const fmt = (vals: string[]) => vals.map((v, i) => v.padEnd(w[i]!)).join("  ");
  say(fmt(cols));
  say(fmt(w.map((n) => "-".repeat(n))));
  for (const r of rows) say(fmt(cols.map((c) => String(r[c]))));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * One call as the router will make it (step 3): waits out a per-minute
 * limit (up to 2 times, at most 60 s each) and switches a retired model to
 * the closest current one, noting the switch.
 */
async function call(cfg: ProviderConfig, req: AiCallRequest, notes: string[]): Promise<AiCallResult> {
  for (let tryNo = 0; ; tryNo++) {
    const r = await callProvider(cfg, req);
    if (r.ok || tryNo >= 2) return r;
    if (r.cls === "rate_limited") {
      const wait = Math.min(r.retryAfterMs ?? 30_000, 60_000) + 500;
      notes.push(`waited ${Math.round(wait / 1000)} s (per-minute limit)`);
      await sleep(wait);
      continue;
    }
    if (r.cls === "outage" || r.cls === "timeout") {
      const wait = Math.min(r.retryAfterMs ?? 10_000, 60_000);
      notes.push(`${r.cls}, retried after ${Math.round(wait / 1000)} s`);
      await sleep(wait);
      continue;
    }
    if (r.cls === "model_gone") {
      const list = await listModels(cfg);
      const preset = AI_PRESETS.find((p) => p.id === cfg.id)!;
      const next = list.ok ? closestModel(cfg.model, list.models, preset.models) : null;
      if (!next) return r;
      notes.push(`model ${cfg.model} gone, switched to ${next}`);
      cfg.model = next;
      continue;
    }
    return r;
  }
}

interface Row {
  provider: PresetId;
  model: string;
  company: string;
  depth: "quick";
  readerMs: number | null;
  readerError?: string;
  given: number;
  kept: number;
  confirmed: number;
  invented: number;
  dropped: Partial<Record<DropReason, number>>;
  facts: { text: string; label: string; quote: string }[];
  line?: string;
  lineProblem?: string | null;
  notes: string[];
  writerMs?: number;
  totalMs: number;
  /** Fill in after reading the line and facts: 1 (poor) to 5 (excellent). */
  rating: number | null;
}

async function runOne(cfg: ProviderConfig, c: Company, site: CachedSite): Promise<Row> {
  const started = Date.now();
  const base: Row = { provider: cfg.id, model: cfg.model, company: c.name, depth: "quick", readerMs: null, given: 0, kept: 0, confirmed: 0, invented: 0, dropped: {}, facts: [], totalMs: 0, rating: null, notes: [] };
  if (site.error || site.pages.length === 0) return { ...base, readerError: `site not read (${site.error ?? "no pages"})` };
  const { text, sent } = companyText(site.pages);
  const input: SummaryInput = { id: c.domain, name: c.name, text, sent, retrievedAt: site.retrievedAt };
  const r = await call(cfg, {
    system: RESEARCH_SYSTEM,
    prompt: researchPrompt([input]),
    schema: RESEARCH_SCHEMA,
    maxOutputTokens: researchMaxTokens(1),
    timeoutMs: researchTimeoutMs(1),
    tier: "flash-lite",
  }, base.notes);
  if (!r.ok) return { ...base, model: r.model, readerMs: r.ms, readerError: r.cls, totalMs: Date.now() - started };
  const entries = (r.json as { companies?: { id?: string; facts?: unknown[] }[] }).companies ?? [];
  const raw = entries.find((e) => e.id === c.domain)?.facts ?? entries[0]?.facts ?? [];
  const { facts, dropped } = checkFacts(raw, input, new Date());
  const row: Row = {
    ...base,
    model: r.model,
    readerMs: r.ms,
    given: raw.length,
    kept: facts.length,
    confirmed: facts.filter((f) => f.label === "confirmed").length,
    invented: INVENTED.reduce((n, k) => n + (dropped[k] ?? 0), 0),
    dropped,
    facts: facts.map((f) => ({ text: f.text, label: f.label, quote: f.quote ?? "" })),
  };
  if (facts.length > 0) {
    const ev: EvidenceFact[] = facts.map((f, i) => ({ ...f, id: `f${i + 1}` }));
    const prompt = `Company: ${c.name}\nContact contact_id="c1" (Engineering manager at ${c.name}).\nFacts:\n${ev.map((f) => `- id=${f.id} [${f.label}] ${f.text}`).join("\n")}`;
    await sleep(AI_PRESETS.find((p) => p.id === cfg.id)!.spacingMs);
    const w = await call(cfg, { system: LINE_SYSTEM, prompt, schema: LINE_SCHEMA, maxOutputTokens: 2048, timeoutMs: 60_000 }, row.notes);
    row.writerMs = w.ms;
    if (w.ok) {
      const e = ((w.json as { lines?: { contact_id?: string; line?: string; fact_id?: string }[] }).lines ?? [])[0];
      row.line = (e?.line ?? "").replace(/\s+/g, " ").trim();
      row.lineProblem = checkLine(row.line, ev.find((f) => f.id === e?.fact_id), c.name);
    } else row.lineProblem = `writer failed: ${w.cls}`;
  }
  row.totalMs = Date.now() - started;
  return row;
}

/** Bench diagnostics: why fetch threw (error names and messages only; never keys or bodies). */
const fetchErrors: string[] = [];
const realFetch = aiTransport.fetch;
aiTransport.fetch = async (input, init) => {
  try {
    return await realFetch(input, init);
  } catch (e) {
    const err = e as Error & { cause?: { code?: string; message?: string } };
    fetchErrors.push(`${new URL(input).hostname}: ${err.name}: ${err.message}${err.cause ? ` (${err.cause.code ?? ""} ${err.cause.message ?? ""})` : ""}`);
    throw e;
  }
};

describe("AI bench", () => {
  it("compares providers on the test set", async () => {
    const env = readEnv();
    const cfgs = providers(env);
    if (cfgs.length === 0) {
      say("No STRIKER_AI_<PROVIDER>_KEY in .env.test: nothing to compare. See bench/README.md.");
      return;
    }
    const list = companies();
    const pages = await sites(list);
    // Providers run side by side; each provider's companies run one after another with its spacing.
    const rows = (
      await Promise.all(
        cfgs.map(async (cfg) => {
          const out: Row[] = [];
          const spacing = AI_PRESETS.find((p) => p.id === cfg.id)!.spacingMs;
          for (const c of list) {
            out.push(await runOne(cfg, c, pages.get(c.domain)!));
            await sleep(spacing);
          }
          return out;
        }),
      )
    ).flat();
    const previous = existsSync(RESULTS_FILE) ? (JSON.parse(readFileSync(RESULTS_FILE, "utf8")) as { runs?: unknown[] }).runs ?? [] : [];
    writeFileSync(RESULTS_FILE, JSON.stringify({ runs: [...previous, { at: new Date().toISOString(), rows }] }, null, 1));
    table(
      rows.map((r) => ({
        provider: r.provider,
        model: r.model.replace(/^models\//, ""),
        company: r.company,
        confirmed: r.confirmed,
        kept: r.kept,
        invented: r.invented,
        line: r.readerError ? `— ${r.readerError}` : r.lineProblem?.startsWith("writer failed") ? `— ${r.lineProblem}` : r.line ? (r.lineProblem ? `fails: ${r.lineProblem}` : selfClaims(r.line).length ? `review: claims about you (${selfClaims(r.line).join(", ")})` : "ok") : "no facts",
        seconds: Math.round(r.totalMs / 100) / 10,
      })),
    );
    for (const e of new Set(fetchErrors)) say(`fetch error: ${e}`);
    for (const r of rows) if (r.notes.length) say(`${r.provider} / ${r.company}: ${r.notes.join("; ")}`);
    say(`Saved to ${RESULTS_FILE}: read the facts and lines there and fill in each "rating" (1–5).`);
  });
});
