import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { aiTransport } from "@/utils/ai/adapters";
import { candidates, resetRouter, routeGenerate } from "@/utils/ai/router";
import { loadHealth, loadProviders, saveProvider } from "@/utils/ai/store";
import { geminiTransport, resetGeminiModelCache } from "@/utils/gemini";
import { loadUsage, saveBudget } from "@/utils/geminiUsage";

const REQ = { system: "Extract.", prompt: "Pages", schema: { type: "OBJECT", properties: { facts: { type: "ARRAY", items: { type: "STRING" } } } } };
const NOW = new Date("2026-12-08T15:00:00Z");
const now = () => NOW;
const realFetch = aiTransport.fetch;
const realGemini = geminiTransport.fetch;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const chat = (content: string) => json(200, { choices: [{ finish_reason: "stop", message: { content } }] });
const gem = (text: string) => json(200, { candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }] });

/** Replies per host, in order; records the hosts called. */
function serve(replies: Record<string, Response[]>) {
  const hosts: string[] = [];
  aiTransport.fetch = async (url) => {
    const host = new URL(url).hostname;
    hosts.push(`${host}${url.includes("/models") && !url.includes(":generate") ? " (models)" : ""}`);
    const r = replies[host]?.shift();
    if (!r) throw new TypeError(`no reply for ${host}`);
    return r;
  };
  return hosts;
}

beforeEach(async () => {
  fakeBrowser.reset();
  resetRouter();
  resetGeminiModelCache();
  geminiTransport.fetch = async () => json(200, { models: [{ name: "models/gemini-3.8-flash", supportedGenerationMethods: ["generateContent"] }] });
  await saveProvider({ id: "gemini", key: "AIzaK", model: "auto", enabled: true });
  await saveProvider({ id: "groq", key: "gsk_K", model: "openai/gpt-oss-120b", enabled: true });
});
afterEach(() => {
  aiTransport.fetch = realFetch;
  geminiTransport.fetch = realGemini;
});

describe("routeGenerate: automatic switching", () => {
  it("uses Gemini first and reports the provider and model", async () => {
    const hosts = serve({ "generativelanguage.googleapis.com": [gem('{"facts":["a"]}')] });
    const r = await routeGenerate("drafting", REQ, { now });
    expect(r).toMatchObject({ ok: true, provider: "gemini", model: "models/gemini-3.8-flash", json: { facts: ["a"] } });
    expect(hosts).toEqual(["generativelanguage.googleapis.com"]);
    expect((await loadUsage(NOW)).requests).toBe(1); // Gemini calls still count toward its daily counter
  });

  it("falls back to Groq when Gemini is overloaded, and backs Gemini off", async () => {
    const hosts = serve({ "generativelanguage.googleapis.com": [json(503, { error: { message: "high demand" } })], "api.groq.com": [chat('{"facts":["b"]}')] });
    const r = await routeGenerate("drafting", REQ, { now });
    expect(r).toMatchObject({ ok: true, provider: "groq", model: "openai/gpt-oss-120b (Groq)" });
    expect(r.attempts.map((a) => [a.provider, a.cls])).toEqual([["gemini", "outage"], ["groq", undefined]]);
    expect(hosts).toEqual(["generativelanguage.googleapis.com", "api.groq.com"]);
    expect((await loadHealth()).gemini?.backoff?.step).toBe(0);
    // Backing off: the next call goes straight to Groq.
    serve({ "api.groq.com": [chat('{"facts":[]}')] });
    expect(await routeGenerate("drafting", REQ, { now })).toMatchObject({ ok: true, provider: "groq" });
  });

  it("a bad key turns the provider off, says how to fix it, and moves on", async () => {
    serve({ "generativelanguage.googleapis.com": [json(400, { error: { details: [{ reason: "API_KEY_INVALID" }] } })], "api.groq.com": [chat("{}")] });
    const r = await routeGenerate("research", REQ, { now });
    expect(r).toMatchObject({ ok: true, provider: "groq" });
    expect(r.attempts[0]!.note).toMatch(/Fix it in Settings → AI providers/);
    expect((await loadHealth()).gemini?.disabled?.cls).toBe("bad_key");
    const c = await candidates("reader", { now: NOW.getTime() });
    expect(c.skipped).toEqual([{ provider: "gemini", why: "turned off until you fix it in Settings" }]);
  });

  it("today's quota holds the provider until tomorrow and marks Gemini's day used up", async () => {
    serve({ "generativelanguage.googleapis.com": [json(429, { error: { details: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] } })], "api.groq.com": [chat("{}")] });
    expect(await routeGenerate("research", REQ, { now })).toMatchObject({ ok: true, provider: "groq" });
    expect((await loadHealth()).gemini?.heldUntil).toBe(Date.UTC(2026, 11, 9));
    expect((await loadUsage(NOW)).exhausted).toBe(true);
  });

  it("a retired model switches to the closest current one, saved and shown", async () => {
    await saveProvider({ id: "groq", key: "gsk_K", model: "llama-3.3-70b-versatile", enabled: true });
    await saveProvider({ id: "gemini", key: "AIzaK", model: "auto", enabled: false });
    serve({ "api.groq.com": [json(400, { error: { message: "The model `llama-3.3-70b-versatile` has been decommissioned" } }), json(200, { data: [{ id: "llama-4-maverick" }, { id: "openai/gpt-oss-120b" }] }), chat("{}")] });
    const r = await routeGenerate("drafting", REQ, { now });
    expect(r).toMatchObject({ ok: true, provider: "groq", model: "llama-4-maverick (Groq)" });
    expect(r.attempts[0]!.note).toBe("Groq no longer offers llama-3.3-70b-versatile; Striker switched to llama-4-maverick.");
    expect((await loadProviders()).find((p) => p.id === "groq")!.model).toBe("llama-4-maverick");
    expect((await loadHealth()).groq?.modelChange).toMatchObject({ from: "llama-3.3-70b-versatile", to: "llama-4-maverick" });
  });

  it("offline stops at once", async () => {
    aiTransport.fetch = async () => {
      throw new TypeError("Failed to fetch");
    };
    expect(await routeGenerate("drafting", REQ, { now })).toMatchObject({ ok: false, kind: "offline" });
  });

  it("when every provider fails, says so for the template fallback", async () => {
    serve({ "generativelanguage.googleapis.com": [json(503, {})], "api.groq.com": [json(500, {})] });
    const r = await routeGenerate("drafting", REQ, { now });
    expect(r).toMatchObject({ ok: false, kind: "other" });
    if (!r.ok) expect(r.message).toMatch(/Every AI provider failed \(Google Gemini, Groq\).*template.*sending isn't affected/);
  });

  it("every provider limiting requests per minute gives the caller 'rate_limited' to wait and retry", async () => {
    serve({ "generativelanguage.googleapis.com": [json(429, { error: { message: "Rate limit: requests per minute" } })], "api.groq.com": [json(429, { error: { message: "Rate limit reached on tokens per minute (TPM)" } })] });
    expect(await routeGenerate("research", REQ, { now })).toMatchObject({ ok: false, kind: "rate_limited" });
    expect(await routeGenerate("research", REQ, { now })).toMatchObject({ ok: false, kind: "rate_limited" }); // both still skipped
    serve({ "generativelanguage.googleapis.com": [gem("{}")] });
    expect(await routeGenerate("research", REQ, { now: () => new Date(NOW.getTime() + 61_000) })).toMatchObject({ ok: true, provider: "gemini" });
  });
});

describe("candidates: who may take a job", () => {
  it("Mistral never gets the Writer (or résumé reading) until the training opt-out is confirmed", async () => {
    await saveProvider({ id: "mistral", key: "m", model: "mistral-small-latest", enabled: true });
    expect((await candidates("writer")).order.map((s) => s.id)).toEqual(["gemini", "groq"]);
    expect((await candidates("reader")).order.map((s) => s.id)).toEqual(["gemini", "groq", "mistral"]);
    await saveProvider({ id: "mistral", key: "m", model: "mistral-small-latest", enabled: true, trainingOptOutConfirmed: true });
    expect((await candidates("writer")).order.map((s) => s.id)).toEqual(["gemini", "groq", "mistral"]);
  });

  it("paid providers only when turned on, and only after every free one", async () => {
    await saveProvider({ id: "openai", key: "sk", model: "gpt-5-mini", enabled: false, spendingLimitAcknowledged: true });
    expect((await candidates("writer")).order.map((s) => s.id)).toEqual(["gemini", "groq"]);
    await saveProvider({ id: "openai", key: "sk", model: "gpt-5-mini", enabled: true, spendingLimitAcknowledged: true });
    expect((await candidates("writer")).order.map((s) => s.id)).toEqual(["gemini", "groq", "openai"]);
  });

  it("skips Groq for a request bigger than its per-minute token limit", async () => {
    const c = await candidates("reader", { promptChars: 48_000 });
    expect(c.order.map((s) => s.id)).toEqual(["gemini"]);
    expect(c.skipped).toEqual([{ provider: "groq", why: "this request is larger than its per-minute limit" }]);
  });

  it("skips Gemini once its daily budget is used, so Groq takes over", async () => {
    await saveBudget(1);
    serve({ "generativelanguage.googleapis.com": [gem("{}")], "api.groq.com": [chat("{}")] });
    expect(await routeGenerate("research", REQ, { now })).toMatchObject({ provider: "gemini" });
    expect(await routeGenerate("research", REQ, { now })).toMatchObject({ provider: "groq" });
  });

  it("with no provider at all, asks to add one", async () => {
    fakeBrowser.reset();
    expect(await routeGenerate("drafting", REQ, { now })).toMatchObject({ ok: false, kind: "empty" });
  });

  it("uses the caller's Gemini key when no provider is stored yet", async () => {
    fakeBrowser.reset();
    serve({ "generativelanguage.googleapis.com": [gem("{}")] });
    expect(await routeGenerate("drafting", REQ, { now, geminiKey: "AIzaFromCaller" })).toMatchObject({ ok: true, provider: "gemini" });
  });
});
