/** Fake Gemini replies for tests that go through generateJson. */
import { geminiTransport, resetGeminiModelCache } from "@/utils/gemini";

const realFetch = geminiTransport.fetch;
const realTimer = geminiTransport.startTimer;

/** A reply that never comes: the request times out. */
export const TIMEOUT = "timeout" as const;

/**
 * Fake Gemini. Timers fire at once (after any reply that is ready), so a
 * TIMEOUT reply times out without waiting; `timeouts` records each
 * request's time limit in ms.
 */
export function useFakeGemini(replies: (Response | (() => Response) | typeof TIMEOUT)[]) {
  const prompts: string[] = [];
  const timeouts: number[] = [];
  resetGeminiModelCache();
  geminiTransport.startTimer = (onTimeout, ms) => {
    timeouts.push(ms);
    const t = setTimeout(onTimeout, 0);
    return () => clearTimeout(t);
  };
  geminiTransport.fetch = async (url, init) => {
    if (url.includes("/models?")) return Response.json({ models: [{ name: "models/gemini-9.1-flash", supportedGenerationMethods: ["generateContent"] }] });
    const body = JSON.parse(String(init?.body ?? "{}")) as { contents?: { parts?: { text?: string }[] }[] };
    prompts.push(body.contents?.[0]?.parts?.[0]?.text ?? "");
    const next = replies.shift();
    if (!next) throw new TypeError("no more replies");
    if (next === TIMEOUT) {
      return new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))));
    }
    return typeof next === "function" ? next() : next;
  };
  return { prompts, timeouts, left: () => replies.length };
}

export function restoreGemini() {
  geminiTransport.fetch = realFetch;
  geminiTransport.startTimer = realTimer;
  resetGeminiModelCache();
}

export const geminiReply = (json: unknown, finishReason = "STOP") => Response.json({ candidates: [{ finishReason, content: { parts: [{ text: JSON.stringify(json) }] } }] });
export const dailyLimitReply = () => new Response(JSON.stringify({ error: { code: 429, details: [{ violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] }] } }), { status: 429 });
