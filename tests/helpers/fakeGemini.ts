/** Fake Gemini replies for tests that go through generateJson. */
import { geminiTransport, resetGeminiModelCache } from "@/utils/gemini";

const realFetch = geminiTransport.fetch;

export function useFakeGemini(replies: (Response | (() => Response))[]) {
  const prompts: string[] = [];
  resetGeminiModelCache();
  geminiTransport.fetch = async (url, init) => {
    if (url.includes("/models?")) return Response.json({ models: [{ name: "models/gemini-9.1-flash", supportedGenerationMethods: ["generateContent"] }] });
    const body = JSON.parse(String(init?.body ?? "{}")) as { contents?: { parts?: { text?: string }[] }[] };
    prompts.push(body.contents?.[0]?.parts?.[0]?.text ?? "");
    const next = replies.shift();
    if (!next) throw new TypeError("no more replies");
    return typeof next === "function" ? next() : next;
  };
  return { prompts, left: () => replies.length };
}

export function restoreGemini() {
  geminiTransport.fetch = realFetch;
  resetGeminiModelCache();
}

export const geminiReply = (json: unknown, finishReason = "STOP") => Response.json({ candidates: [{ finishReason, content: { parts: [{ text: JSON.stringify(json) }] } }] });
export const dailyLimitReply = () => new Response(JSON.stringify({ error: { code: 429, details: [{ violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] }] } }), { status: 429 });
