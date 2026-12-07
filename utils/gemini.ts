/**
 * "Test key": one harmless Gemini API call that lists a single model. It
 * sends no user data and uses no generation quota. The key travels only in
 * the x-goog-api-key header (never in the URL); "AIza" and "AQ." keys use
 * the same header and endpoint. Neither the key nor Google's reply text is
 * shown or logged (NFR12): replies map to fixed messages.
 *
 * Google answers extension origins with CORS headers and allows
 * x-goog-api-key in the preflight (checked 3 Dec 2026), so no host
 * permission is needed. When fetch still fails, a no-cors probe tells
 * "offline" apart from "something in the browser blocks the reply".
 */
import { cleanGeminiKey, hasUnusualKeyCharacters } from "./settings";

export const GEMINI_ORIGIN = "https://generativelanguage.googleapis.com";
export const GEMINI_TEST_URL = `${GEMINI_ORIGIN}/v1beta/models?pageSize=1`;

export type KeyTestKind = "empty" | "bad_characters" | "invalid" | "forbidden" | "rate_limited" | "offline" | "blocked" | "timeout" | "other";
export type KeyTestResult = { ok: true; message: string } | { ok: false; kind: KeyTestKind; message: string };

/** Swappable in tests. */
export const geminiTransport = {
  fetch: (input: string, init?: RequestInit): Promise<Response> => globalThis.fetch(input, init),
  timeoutMs: 15_000,
  /** Starts the timeout timer; returns a function that cancels it. */
  startTimer: (onTimeout: () => void, ms: number): (() => void) => {
    const t = setTimeout(onTimeout, ms);
    return () => clearTimeout(t);
  },
};

const MESSAGES: Record<KeyTestKind, string> = {
  empty: "Enter a key first.",
  bad_characters:
    "The key contains a character that can't be part of an API key, so the browser won't send it. Delete the key, copy it again from Google AI Studio with its copy button, and paste it.",
  invalid: "Google rejected this key. Check that you copied the whole key, or create a new one in Google AI Studio.",
  forbidden:
    "Google recognised the key but won't let it use the Gemini API. In Google AI Studio, check the key's project and restrictions.",
  rate_limited: "Google accepted the key but is rate-limiting it right now. Try again in a minute.",
  offline: "Couldn't reach Google. Check your connection and try again.",
  blocked:
    "Google is reachable, but the browser blocked its reply. Another extension (an ad or privacy blocker) or a network filter may be blocking generativelanguage.googleapis.com. Allow it there and try again.",
  timeout: "Google didn't answer within 15 seconds. Try again.",
  other: "Google answered with an error. Try again later.",
};

const fail = (kind: KeyTestKind, message = MESSAGES[kind]): KeyTestResult => ({ ok: false, kind, message });

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = geminiTransport.timeoutMs): Promise<Response | "error" | "timeout"> {
  const controller = new AbortController();
  let timedOut = false;
  const stopTimer = geminiTransport.startTimer(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await geminiTransport.fetch(url, { ...init, signal: controller.signal });
  } catch {
    return timedOut ? "timeout" : "error";
  } finally {
    stopTimer();
  }
}

export async function testGeminiKey(key: string): Promise<KeyTestResult> {
  const k = cleanGeminiKey(key);
  if (k === "") return fail("empty");
  // A header value outside printable ASCII makes fetch throw before sending.
  if (hasUnusualKeyCharacters(k)) return fail("bad_characters");
  const res = await fetchWithTimeout(GEMINI_TEST_URL, {
    method: "GET",
    headers: { "x-goog-api-key": k },
    credentials: "omit",
  });
  if (res === "timeout") return fail("timeout");
  if (res === "error") {
    const probe = await fetchWithTimeout(`${GEMINI_ORIGIN}/`, { method: "GET", mode: "no-cors", credentials: "omit" });
    return fail(probe === "error" || probe === "timeout" ? "offline" : "blocked");
  }
  if (res.ok) return { ok: true, message: "The key works." };
  if (res.status === 429) return fail("rate_limited");
  if (res.status === 400 || res.status === 401) return fail("invalid");
  if (res.status === 403) return fail("forbidden");
  return fail("other", `Google answered with an error (HTTP ${res.status}). Try again later.`);
}

// ---------------------------------------------------------------------------
// Structured generation (M4 profile extraction; drafting in M6).

/**
 * Used only when the key's model list can't be read. gemini-3.5-flash-lite
 * is the free model Google names as gemini-2.5-flash's replacement (2.5
 * Flash was shut down on 1 Dec 2026 and its calls are routed there), so it
 * is known to exist; the model list normally picks a newer Flash.
 */
export const FALLBACK_GEMINI_MODEL = "models/gemini-3.5-flash-lite";

export type GenerateKind = KeyTestKind | "safety" | "bad_reply" | "too_long" | "daily_limit";
export type GenerateResult = { ok: true; json: unknown; model: string } | { ok: false; kind: GenerateKind; message: string; model?: string };

const GENERATE_MESSAGES: Record<GenerateKind, string> = {
  ...MESSAGES,
  empty: "Add your Gemini API key in Settings first.",
  rate_limited:
    "Gemini's free-tier limit is reached for now. Try again in a minute; if it keeps happening, the daily limit is used up (it resets at midnight Pacific time).",
  timeout: "Gemini didn't answer in time. Try again.",
  safety: "Gemini declined to process this text. Check it for unusual content, or paste a shorter version.",
  bad_reply: "Gemini's answer couldn't be read. Try again.",
  too_long: "Gemini's answer was cut off because it was too long. Shorten the text and try again.",
  daily_limit: "Gemini's daily free-tier limit is used up. It resets at midnight Pacific time.",
};

const genFail = (kind: GenerateKind, message = GENERATE_MESSAGES[kind]): GenerateResult => ({ ok: false, kind, message });

function compareVersions(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

let cachedModels: { key: string; models: { name?: unknown; supportedGenerationMethods?: unknown }[] } | null = null;

/** For tests. */
export function resetGeminiModelCache(): void {
  cachedModels = null;
}

/** "flash" for resume reading and drafting; "flash-lite" (faster, lighter) for research, when the key offers it. */
export type ModelTier = "flash" | "flash-lite";

/**
 * The newest stable "gemini-X.Y-flash" model (or "gemini-X.Y-flash-lite"
 * for the lite tier) the key can use for generateContent (no preview,
 * experimental or special variants). Listing models uses no generation quota.
 */
export function pickFlashModel(models: readonly { name?: unknown; supportedGenerationMethods?: unknown }[], tier: ModelTier = "flash"): string | null {
  let best: { name: string; version: number[] } | null = null;
  const pattern = tier === "flash-lite" ? /^models\/gemini-(\d+(?:\.\d+)*)-flash-lite$/ : /^models\/gemini-(\d+(?:\.\d+)*)-flash$/;
  for (const m of models) {
    if (typeof m.name !== "string" || !Array.isArray(m.supportedGenerationMethods) || !m.supportedGenerationMethods.includes("generateContent")) continue;
    const match = pattern.exec(m.name);
    if (!match) continue;
    const version = match[1]!.split(".").map(Number);
    const newer = !best || compareVersions(version, best.version) > 0;
    if (newer) best = { name: m.name, version };
  }
  return best?.name ?? null;
}

/** The model for this tier; flash-lite falls back to flash when the key doesn't offer it. */
export async function chooseModel(key: string, tier: ModelTier = "flash"): Promise<string> {
  if (cachedModels?.key !== key) {
    const res = await fetchWithTimeout(`${GEMINI_ORIGIN}/v1beta/models?pageSize=1000`, {
      method: "GET",
      headers: { "x-goog-api-key": key },
      credentials: "omit",
    });
    if (typeof res !== "string" && res.ok) {
      try {
        const body = (await res.json()) as { models?: { name?: unknown; supportedGenerationMethods?: unknown }[] };
        cachedModels = { key, models: Array.isArray(body.models) ? body.models : [] };
      } catch {
        // keep the fallback
      }
    }
  }
  const models = cachedModels?.key === key ? cachedModels.models : [];
  return (tier === "flash-lite" ? pickFlashModel(models, "flash-lite") : null) ?? pickFlashModel(models) ?? FALLBACK_GEMINI_MODEL;
}

export interface GenerateRequest {
  key: string;
  system: string;
  prompt: string;
  /** OpenAPI-style response schema (Gemini structured output). */
  schema: object;
  timeoutMs?: number;
  maxOutputTokens?: number;
  /** Which model family to use (default flash). */
  tier?: ModelTier;
  /**
   * Called before each generateContent POST, the retry included: Gemini
   * counts every POST toward its daily quota.
   */
  onAttempt?: () => void | Promise<void>;
}

/**
 * One generateContent call returning parsed JSON. The key goes only in the
 * header; neither the prompt nor Google's reply is logged (NFR12). Retries
 * once on a server error.
 */
export async function generateJson(req: GenerateRequest): Promise<GenerateResult> {
  const key = cleanGeminiKey(req.key);
  if (key === "") return genFail("empty");
  if (hasUnusualKeyCharacters(key)) return genFail("bad_characters");
  const model = await chooseModel(key, req.tier);
  const fail = (kind: GenerateKind): GenerateResult => ({ ok: false, kind, message: GENERATE_MESSAGES[kind], model });
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: req.system }] },
    contents: [{ role: "user", parts: [{ text: req.prompt }] }],
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: req.schema,
      temperature: 0,
      maxOutputTokens: req.maxOutputTokens ?? 32_768,
    },
  });
  const timeoutMs = req.timeoutMs ?? 120_000;
  for (let attempt = 0; ; attempt++) {
    await req.onAttempt?.();
    const res = await fetchWithTimeout(
      `${GEMINI_ORIGIN}/v1beta/${model}:generateContent`,
      {
        method: "POST",
        headers: { "x-goog-api-key": key, "content-type": "application/json" },
        credentials: "omit",
        body,
      },
      timeoutMs,
    );
    if (res === "timeout") return fail("timeout");
    if (res === "error") {
      const probe = await fetchWithTimeout(`${GEMINI_ORIGIN}/`, {
        method: "GET",
        mode: "no-cors",
        credentials: "omit",
      });
      return fail(probe === "error" || probe === "timeout" ? "offline" : "blocked");
    }
    if (res.status >= 500 && attempt === 0) continue;
    if (!res.ok) return fail(await httpKind(res));
    return parseReply(await res.json().catch(() => null), model);
  }
}

async function httpKind(res: Response): Promise<GenerateKind> {
  if (res.status === 429) {
    // A per-day quota names itself (e.g. GenerateRequestsPerDayPerProjectPerModel).
    const text = await res.text().catch(() => "");
    return /PerDay|per day|daily/i.test(text) ? "daily_limit" : "rate_limited";
  }
  if (res.status === 401) return "invalid";
  if (res.status === 403) return "forbidden";
  if (res.status === 400) {
    // Google reports a bad key as 400 with reason API_KEY_INVALID.
    const text = await res.text().catch(() => "");
    return /API_KEY_INVALID|API key not valid/i.test(text) ? "invalid" : "other";
  }
  return "other";
}

function parseReply(body: unknown, model: string): GenerateResult {
  const b = body as {
    promptFeedback?: { blockReason?: string };
    candidates?: {
      finishReason?: string;
      content?: { parts?: { text?: unknown }[] };
    }[];
  } | null;
  if (!b) return genFail("bad_reply");
  if (b.promptFeedback?.blockReason) return genFail("safety");
  const c = b.candidates?.[0];
  if (!c) return genFail("bad_reply");
  if (c.finishReason === "SAFETY" || c.finishReason === "RECITATION" || c.finishReason === "PROHIBITED_CONTENT" || c.finishReason === "BLOCKLIST")
    return genFail("safety");
  if (c.finishReason === "MAX_TOKENS") return genFail("too_long");
  const text = (c.content?.parts ?? []).map((p) => (typeof p.text === "string" ? p.text : "")).join("");
  try {
    return { ok: true, json: JSON.parse(text), model };
  } catch {
    return genFail("bad_reply");
  }
}
