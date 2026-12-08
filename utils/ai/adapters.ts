/**
 * One call to one AI provider (docs/ai-providers-design.md §6, §16, §17).
 * Three adapters behind one shape: Gemini (native generateContent),
 * OpenAI-compatible chat/completions (Groq, Mistral, Cerebras, OpenRouter,
 * OpenAI) and Anthropic Messages. Every failure becomes one AiErrorClass
 * (errors.ts); the router decides what happens next.
 *
 * Keys travel only in headers, never in URLs. Prompts, keys and provider
 * replies are never logged or shown (NFR12): replies are matched against
 * patterns and mapped to fixed messages. Requests go only to allow-listed
 * hosts (§17.3).
 */
import { baseUrlFor, isAllowedApiUrl, isApprovedOpenRouterModel, presetById, type PresetId, type ProviderPreset } from "@/shared/aiProviders";
import { chooseModel, geminiTransport, type ModelTier } from "../gemini";
import { hasUnusualKeyCharacters } from "../settings";
import { classifyHttp, errorMessage, type AiErrorClass } from "./errors";
import { jsonInstruction, parseJsonText } from "./schema";

/** Swappable in tests. */
export const aiTransport = {
  // By default the same transport as the Gemini key test, so one fake covers every AI call in tests.
  fetch: (input: string, init?: RequestInit): Promise<Response> => geminiTransport.fetch(input, init),
  now: (): number => Date.now(),
  /** Starts the timeout timer; returns a function that cancels it. */
  startTimer: (onTimeout: () => void, ms: number): (() => void) => geminiTransport.startTimer(onTimeout, ms),
};

/** What a call needs to know about the provider the user set up. */
export interface ProviderConfig {
  id: PresetId;
  key: string;
  /** The model to use; Gemini "auto" picks the newest stable Flash. */
  model: string;
  /** Cloudflare: the account ID (32 hex characters) that goes in the API path. */
  accountId?: string;
}

export interface AiCallRequest {
  system: string;
  prompt: string;
  /** Response schema in Gemini's format (researchSummary.ts, drafting.ts). */
  schema: object;
  timeoutMs?: number;
  maxOutputTokens?: number;
  /** Gemini "auto" only: flash or flash-lite. */
  tier?: ModelTier;
  /** Called before each request that reaches the provider (Gemini counts every POST toward its daily quota). */
  onAttempt?: () => void | Promise<void>;
}

export type AiCallResult =
  | { ok: true; json: unknown; model: string; ms: number }
  | { ok: false; cls: AiErrorClass; message: string; model: string; ms: number; retryAfterMs?: number };

export const DEFAULT_CALL_TIMEOUT_MS = 90_000;
const LIST_TIMEOUT_MS = 15_000;

type Fetched = Response | "error" | "timeout";

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Fetched> {
  if (!isAllowedApiUrl(url)) return "error";
  const controller = new AbortController();
  let timedOut = false;
  const stop = aiTransport.startTimer(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await aiTransport.fetch(url, { ...init, credentials: "omit", signal: controller.signal });
  } catch {
    return timedOut ? "timeout" : "error";
  } finally {
    stop();
  }
}

/** fetch threw: offline, or something in the browser blocks the provider (a no-cors probe tells them apart). */
async function networkClass(url: string): Promise<AiErrorClass> {
  const origin = new URL(url).origin;
  const controller = new AbortController();
  const stop = aiTransport.startTimer(() => controller.abort(), 10_000);
  try {
    await aiTransport.fetch(`${origin}/`, { method: "GET", mode: "no-cors", credentials: "omit", signal: controller.signal });
    return "blocked";
  } catch {
    return "offline";
  } finally {
    stop();
  }
}

/** The preset with this user's base URL; baseUrl is "" when a needed account ID isn't valid. */
function presetOf(cfg: ProviderConfig): ProviderPreset {
  const p = presetById(cfg.id);
  if (!p) throw new Error(`Unknown AI provider ${cfg.id}`);
  return { ...p, baseUrl: baseUrlFor(p, cfg.accountId) ?? "" };
}

const hostOf = (p: ProviderPreset) => p.siteAccessHost ?? (p.baseUrl ? new URL(p.baseUrl).hostname : p.label);

const cleanKey = (key: string) => key.trim();

interface Wire {
  url: string;
  init: RequestInit;
  /** The text answer, or a class when the reply itself says it failed. */
  read: (body: unknown) => { text: string } | { cls: AiErrorClass; cutOff?: true };
}

function geminiWire(p: ProviderPreset, key: string, model: string, req: AiCallRequest): Wire {
  return {
    url: `${p.baseUrl}/${model}:generateContent`,
    init: {
      method: "POST",
      headers: { "x-goog-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [{ role: "user", parts: [{ text: req.prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: req.schema,
          temperature: 0,
          maxOutputTokens: req.maxOutputTokens ?? 32_768,
        },
      }),
    },
    read: (body) => {
      const b = body as { promptFeedback?: { blockReason?: string }; candidates?: { finishReason?: string; content?: { parts?: { text?: unknown }[] } }[] } | null;
      const c = b?.candidates?.[0];
      if (!b || b.promptFeedback?.blockReason || !c) return { cls: "unreadable" };
      if (c.finishReason && !["STOP", "FINISH_REASON_UNSPECIFIED"].includes(c.finishReason)) return { cls: "unreadable" };
      return { text: (c.content?.parts ?? []).map((x) => (typeof x.text === "string" ? x.text : "")).join("") };
    },
  };
}

/** OpenAI's open-weight reasoning models: their thinking counts against the output limit, and `reasoning_effort` shortens it. */
export const hasReasoningEffort = (model: string) => /(?:^|\/)gpt-oss-/.test(model);

function openAiWire(p: ProviderPreset, key: string, model: string, req: AiCallRequest, jsonMode: boolean, lowEffort = false): Wire {
  const body: Record<string, unknown> = {
    model,
    messages: [
      { role: "system", content: `${req.system}\n\n${jsonInstruction(req.schema)}` },
      { role: "user", content: req.prompt },
    ],
  };
  let maxTokens = req.maxOutputTokens ?? 16_384;
  if (p.tokensPerMinute) {
    // The provider counts prompt + requested output against its per-minute limit: ask for what fits
    // (about 4 characters a token for English, measured on Groq; 2,000 characters for the schema and wrapping; 10% margin).
    const promptTokens = Math.ceil((req.system.length + req.prompt.length + 2_000) / 4);
    maxTokens = Math.max(1_024, Math.min(maxTokens, Math.floor(p.tokensPerMinute * 0.9) - promptTokens));
  }
  // OpenAI's GPT-5 models take only the default temperature and name the limit max_completion_tokens; Mistral wants max_tokens.
  if (p.id === "openai") body.max_completion_tokens = maxTokens;
  else {
    body.temperature = 0;
    body[p.id === "mistral" ? "max_tokens" : "max_completion_tokens"] = maxTokens;
  }
  if (jsonMode) body.response_format = { type: "json_object" };
  if (lowEffort) body.reasoning_effort = "low";
  const headers: Record<string, string> = { authorization: `Bearer ${key}`, "content-type": "application/json" };
  if (p.id === "openrouter") headers["x-title"] = "Striker";
  return {
    url: `${p.baseUrl}/chat/completions`,
    init: { method: "POST", headers, body: JSON.stringify(body) },
    read: (b) => {
      const c = (b as { choices?: { finish_reason?: string; message?: { content?: unknown } }[] } | null)?.choices?.[0];
      if (!c || typeof c.message?.content !== "string") return { cls: "unreadable" };
      if (c.finish_reason === "length") return { cls: "unreadable", cutOff: true };
      if (c.finish_reason === "content_filter") return { cls: "unreadable" };
      return { text: c.message.content };
    },
  };
}

function anthropicWire(p: ProviderPreset, key: string, model: string, req: AiCallRequest): Wire {
  return {
    url: `${p.baseUrl}/messages`,
    init: {
      method: "POST",
      headers: anthropicHeaders(key),
      body: JSON.stringify({
        model,
        max_tokens: req.maxOutputTokens ?? 16_384,
        temperature: 0,
        system: `${req.system}\n\n${jsonInstruction(req.schema)}`,
        messages: [{ role: "user", content: req.prompt }],
      }),
    },
    read: (b) => {
      const r = b as { stop_reason?: string; content?: { type?: string; text?: unknown }[] } | null;
      if (!r || !Array.isArray(r.content) || r.stop_reason === "max_tokens" || r.stop_reason === "refusal") return { cls: "unreadable" };
      return { text: r.content.map((x) => (x.type === "text" && typeof x.text === "string" ? x.text : "")).join("") };
    },
  };
}

const anthropicHeaders = (key: string): Record<string, string> => ({
  "x-api-key": key,
  "anthropic-version": "2023-06-01",
  // Anthropic answers extension pages only with this header (the key is the user's own, kept in chrome.storage.local).
  "anthropic-dangerous-direct-browser-access": "true",
  "content-type": "application/json",
});

/** A response_format the provider or model doesn't support: retry once without it. */
const NO_JSON_MODE = /response_format|json_object|json mode/i;

/**
 * One structured call. Returns the parsed JSON, or the error class with a
 * plain message. Never retries on another provider: that's the router's job.
 */
export async function callProvider(cfg: ProviderConfig, req: AiCallRequest): Promise<AiCallResult> {
  const p = presetOf(cfg);
  const started = aiTransport.now();
  const key = cleanKey(cfg.key);
  let model = cfg.model || p.defaultModel;
  const done = (r: { json: unknown } | { cls: AiErrorClass; retryAfterMs?: number }): AiCallResult => {
    const ms = aiTransport.now() - started;
    if ("json" in r) return { ok: true, json: r.json, model, ms };
    const out: AiCallResult = { ok: false, cls: r.cls, message: errorMessage(r.cls, p.label, { host: hostOf(p), model }), model, ms };
    if (r.retryAfterMs !== undefined) out.retryAfterMs = r.retryAfterMs;
    return out;
  };
  if (key === "" || hasUnusualKeyCharacters(key) || !p.baseUrl) return done({ cls: "bad_key" });
  if (p.id === "openrouter" && !isApprovedOpenRouterModel(model)) return done({ cls: "model_gone" });
  // Gemini "auto" on the full Flash tier: when the newest Flash is overloaded (503, seen 8 Dec 2026), drop to Flash-Lite once.
  let liteFallback = p.kind === "gemini" && model === "auto" && (req.tier ?? "flash") === "flash";
  if (p.kind === "gemini" && model === "auto") model = await chooseModel(key, req.tier);
  if (p.kind === "gemini" && !model.startsWith("models/")) model = `models/${model}`;

  let jsonMode = p.jsonMode;
  let lowEffort = false;
  const toLite = async (cls: AiErrorClass): Promise<boolean> => {
    // Only an overload: a timeout goes back to the caller, which already retries smaller or on Flash-Lite.
    if (!liteFallback || cls !== "outage") return false;
    liteFallback = false;
    const lite = await chooseModel(key, "flash-lite");
    if (lite === model) return false;
    model = lite;
    return true;
  };
  for (let attempt = 0; attempt < 4; attempt++) {
    const wire = p.kind === "gemini" ? geminiWire(p, key, model, req) : p.kind === "anthropic" ? anthropicWire(p, key, model, req) : openAiWire(p, key, model, req, jsonMode, lowEffort);
    await req.onAttempt?.();
    const res = await fetchWithTimeout(wire.url, wire.init, req.timeoutMs ?? DEFAULT_CALL_TIMEOUT_MS);
    if (res === "timeout") {
      if (await toLite("timeout")) continue;
      return done({ cls: "timeout" });
    }
    if (res === "error") return done({ cls: await networkClass(wire.url) });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      if (res.status === 400 && jsonMode && p.kind === "openai-compatible" && NO_JSON_MODE.test(text)) {
        jsonMode = false;
        continue;
      }
      const c = classifyHttp(res.status, text, res.headers);
      if (await toLite(c.cls)) continue;
      return done(c.retryAfterMs === undefined ? { cls: c.cls } : { cls: c.cls, retryAfterMs: c.retryAfterMs });
    }
    const body = await res.json().catch(() => null);
    const read = wire.read(body);
    if ("cls" in read) {
      // Cut off while thinking: once more with shorter thinking (the answer format and checks stay the same).
      if ("cutOff" in read && !lowEffort && p.kind === "openai-compatible" && hasReasoningEffort(model)) {
        lowEffort = true;
        continue;
      }
      return done({ cls: read.cls });
    }
    const json = parseJsonText(read.text);
    return json === undefined || json === null || typeof json !== "object" ? done({ cls: "unreadable" }) : done({ json });
  }
  return done({ cls: "unreadable" });
}

export type ListResult = { ok: true; models: string[] } | { ok: false; cls: AiErrorClass; message: string };

/** The models this key can use (no generation quota spent). OpenRouter: approved-lab free models only. */
export async function listModels(cfg: ProviderConfig): Promise<ListResult> {
  const p = presetOf(cfg);
  const key = cleanKey(cfg.key);
  const fail = (cls: AiErrorClass): ListResult => ({ ok: false, cls, message: errorMessage(cls, p.label, { host: hostOf(p) }) });
  if (key === "" || hasUnusualKeyCharacters(key) || !p.baseUrl) return fail("bad_key");
  // Cloudflare lists its models in its own API, beside the OpenAI-compatible one.
  const url =
    p.kind === "gemini" ? `${p.baseUrl}/models?pageSize=1000` : p.id === "cloudflare" ? `${p.baseUrl.replace(/\/ai\/v1$/, "")}/ai/models/search?task=Text%20Generation&per_page=100` : `${p.baseUrl}/models`;
  const headers: Record<string, string> = p.kind === "gemini" ? { "x-goog-api-key": key } : p.kind === "anthropic" ? anthropicHeaders(key) : { authorization: `Bearer ${key}` };
  const res = await fetchWithTimeout(url, { method: "GET", headers }, LIST_TIMEOUT_MS);
  if (res === "timeout") return fail("timeout");
  if (res === "error") return fail(await networkClass(url));
  if (!res.ok) return fail(classifyHttp(res.status, await res.text().catch(() => ""), res.headers).cls);
  const body = (await res.json().catch(() => null)) as { models?: { name?: unknown; supportedGenerationMethods?: unknown }[]; data?: { id?: unknown }[]; result?: { name?: unknown }[] } | null;
  if (!body) return fail("unreadable");
  let models: string[];
  if (p.kind === "gemini") {
    models = (body.models ?? [])
      .filter((m) => typeof m.name === "string" && Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes("generateContent"))
      .map((m) => m.name as string);
  } else if (p.id === "cloudflare") {
    models = (body.result ?? []).map((m) => m.name).filter((n): n is string => typeof n === "string");
  } else {
    models = (body.data ?? []).map((m) => m.id).filter((id): id is string => typeof id === "string");
    if (p.id === "openrouter") models = models.filter(isApprovedOpenRouterModel);
  }
  return { ok: true, models };
}

export type TestResult = { ok: true; message: string; models: string[] } | { ok: false; cls: AiErrorClass; message: string; models?: string[] };

/**
 * Test connection and the daily health check (§16.3): checks the key and
 * that the chosen model still exists, without spending generation quota.
 * OpenRouter lists models without a key, so its key is checked separately.
 */
export async function testProvider(cfg: ProviderConfig): Promise<TestResult> {
  const p = presetOf(cfg);
  if (p.id === "openrouter") {
    const key = cleanKey(cfg.key);
    if (key === "" || hasUnusualKeyCharacters(key)) return { ok: false, cls: "bad_key", message: errorMessage("bad_key", p.label) };
    const url = `${p.baseUrl}/key`;
    const res = await fetchWithTimeout(url, { method: "GET", headers: { authorization: `Bearer ${key}` } }, LIST_TIMEOUT_MS);
    const cls: AiErrorClass | null =
      res === "timeout" ? "timeout" : res === "error" ? await networkClass(url) : res.ok ? null : classifyHttp(res.status, await res.text().catch(() => ""), res.headers).cls;
    if (cls) return { ok: false, cls, message: errorMessage(cls, p.label, { host: "openrouter.ai" }) };
  }
  const list = await listModels(cfg);
  if (!list.ok) return list;
  const model = cfg.model || p.defaultModel;
  if (model !== "auto") {
    const want = p.kind === "gemini" && !model.startsWith("models/") ? `models/${model}` : model;
    if (!list.models.includes(want)) return { ok: false, cls: "model_gone", message: errorMessage("model_gone", p.label, { model }), models: list.models };
  }
  return { ok: true, message: `${p.label} works.`, models: list.models };
}
