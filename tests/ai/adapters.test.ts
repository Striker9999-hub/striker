import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { aiTransport, callProvider, listModels, testProvider, type ProviderConfig } from "@/utils/ai/adapters";
import { geminiTransport, resetGeminiModelCache } from "@/utils/gemini";

const SCHEMA = { type: "OBJECT", properties: { facts: { type: "ARRAY", items: { type: "STRING" } } }, required: ["facts"] };
const REQ = { system: "Extract facts.", prompt: "Page text", schema: SCHEMA };
const KEY = "gsk_test_1234567890abcdef";

type Call = { url: string; init?: RequestInit; body?: Record<string, unknown> };
const realFetch = aiTransport.fetch;
const realGemini = geminiTransport.fetch;
let calls: Call[] = [];

function serve(...replies: (Response | Error | ((c: Call) => Response))[]) {
  calls = [];
  let i = 0;
  aiTransport.fetch = async (url, init) => {
    const c: Call = { url, init, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined };
    calls.push(c);
    const r = replies[Math.min(i++, replies.length - 1)]!;
    if (r instanceof Error) throw r;
    return typeof r === "function" ? r(c) : r;
  };
}
const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
const chat = (content: string, finish = "stop") => json(200, { choices: [{ finish_reason: finish, message: { content } }] });

beforeEach(() => resetGeminiModelCache());
afterEach(() => {
  aiTransport.fetch = realFetch;
  geminiTransport.fetch = realGemini;
});

const groq: ProviderConfig = { id: "groq", key: KEY, model: "openai/gpt-oss-120b" };

describe("OpenAI-compatible adapter", () => {
  it("posts chat/completions with the key in a header and JSON mode, and parses the answer", async () => {
    serve(chat('{"facts":["Founded 2019"]}'));
    const r = await callProvider(groq, REQ);
    expect(r).toMatchObject({ ok: true, json: { facts: ["Founded 2019"] }, model: "openai/gpt-oss-120b" });
    expect(calls[0]!.url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(calls[0]!.url).not.toContain(KEY);
    expect(calls[0]!.init).toMatchObject({ method: "POST", credentials: "omit", headers: { authorization: `Bearer ${KEY}` } });
    expect(calls[0]!.body).toMatchObject({ model: "openai/gpt-oss-120b", temperature: 0, response_format: { type: "json_object" } });
    expect((calls[0]!.body!.messages as { content: string }[])[0]!.content).toContain("JSON Schema");
  });

  it("retries once without JSON mode when the model doesn't support it", async () => {
    serve(json(400, { error: { message: "response_format json_object is not supported for this model" } }), chat('{"facts":[]}'));
    expect((await callProvider(groq, REQ)).ok).toBe(true);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.body!.response_format).toBeUndefined();
  });

  it("OpenAI: no temperature and max_completion_tokens; Mistral: max_tokens", async () => {
    serve(chat("{}"));
    await callProvider({ id: "openai", key: "sk-x", model: "gpt-5-mini" }, REQ);
    expect(calls[0]!.body!.temperature).toBeUndefined();
    expect(calls[0]!.body!.max_completion_tokens).toBeGreaterThan(0);
    serve(chat("{}"));
    await callProvider({ id: "mistral", key: "m-x", model: "mistral-small-latest" }, REQ);
    expect(calls[0]!.body!.max_tokens).toBeGreaterThan(0);
  });

  it("asks Groq for no more output than fits its 8,000 tokens a minute", async () => {
    serve(chat("{}"));
    await callProvider(groq, { ...REQ, prompt: "x".repeat(14_000), maxOutputTokens: 5_120 });
    const asked = calls[0]!.body!.max_completion_tokens as number;
    expect(asked).toBeLessThan(5_120);
    expect(asked + Math.ceil((14_000 + 2_000) / 4)).toBeLessThanOrEqual(7_200 + 20);
    serve(chat("{}"));
    await callProvider({ id: "openai", key: "sk", model: "gpt-5-mini" }, { ...REQ, maxOutputTokens: 5_120 });
    expect(calls[0]!.body!.max_completion_tokens).toBe(5_120);
  });

  it("maps each HTTP failure to its class with a message that never echoes the reply or key", async () => {
    const leak = `secret reply ${KEY}`;
    for (const [res, cls] of [
      [json(401, { error: leak }), "bad_key"],
      [json(402, { error: leak }), "payment"],
      [json(429, { error: `tokens per day (TPD) ${leak}` }), "quota_today"],
      [json(429, { error: leak }, { "retry-after": "3" }), "rate_limited"],
      [json(404, { error: leak }), "model_gone"],
      [json(503, { error: leak }), "outage"],
    ] as const) {
      serve(res);
      const r = await callProvider(groq, REQ);
      expect(r.ok).toBe(false);
      if (r.ok) continue;
      expect(r.cls).toBe(cls);
      expect(r.message).not.toContain("secret");
      expect(r.message).not.toContain(KEY);
      if (cls === "rate_limited") expect(r.retryAfterMs).toBe(3000);
    }
  });

  it("a reasoning model cut off while thinking gets one retry with low reasoning effort", async () => {
    serve(chat('{"facts":', "length"), chat('{"facts":["a"]}'));
    expect(await callProvider(groq, REQ)).toMatchObject({ ok: true, json: { facts: ["a"] } });
    expect(calls).toHaveLength(2);
    expect(calls[0]!.body!.reasoning_effort).toBeUndefined();
    expect(calls[1]!.body!.reasoning_effort).toBe("low");
    serve(chat('{"facts":', "length"));
    expect(await callProvider(groq, REQ)).toMatchObject({ ok: false, cls: "unreadable" });
    expect(calls).toHaveLength(2); // only one retry
    serve(chat('{"facts":', "length"));
    await callProvider({ id: "mistral", key: "m", model: "mistral-small-latest" }, REQ);
    expect(calls).toHaveLength(1); // not a reasoning model
  });

  it("an unreadable or cut-off answer is 'unreadable'", async () => {
    serve(chat("not json at all"));
    expect(await callProvider(groq, REQ)).toMatchObject({ ok: false, cls: "unreadable" });
    serve(chat('{"facts":', "length"));
    expect(await callProvider({ id: "mistral", key: "m", model: "mistral-small-latest" }, REQ)).toMatchObject({ ok: false, cls: "unreadable" });
    serve(json(200, { nothing: true }));
    expect(await callProvider(groq, REQ)).toMatchObject({ ok: false, cls: "unreadable" });
  });

  it("timeout, blocked and offline", async () => {
    const realTimer = aiTransport.startTimer;
    aiTransport.startTimer = (fire) => {
      queueMicrotask(fire);
      return () => {};
    };
    aiTransport.fetch = (_u, init) => new Promise((_, rej) => init?.signal?.addEventListener("abort", () => rej(new Error("aborted"))));
    expect(await callProvider(groq, REQ)).toMatchObject({ ok: false, cls: "timeout" });
    aiTransport.startTimer = realTimer;

    serve(new TypeError("Failed to fetch"), new Response(null, { status: 200 }));
    expect(await callProvider(groq, REQ)).toMatchObject({ ok: false, cls: "blocked" });
    expect(calls[1]!.init).toMatchObject({ mode: "no-cors" });
    serve(new TypeError("Failed to fetch"));
    expect(await callProvider(groq, REQ)).toMatchObject({ ok: false, cls: "offline" });
  });

  it("an empty key is a bad key, without any request", async () => {
    serve(chat("{}"));
    expect(await callProvider({ ...groq, key: "  " }, REQ)).toMatchObject({ ok: false, cls: "bad_key" });
    expect(calls).toHaveLength(0);
  });

  it("OpenRouter refuses models outside the approved labs' free list", async () => {
    serve(chat("{}"));
    expect(await callProvider({ id: "openrouter", key: "sk-or-x", model: "openrouter/free" }, REQ)).toMatchObject({ ok: false, cls: "model_gone" });
    expect(calls).toHaveLength(0);
  });
});

describe("Cloudflare Workers AI", () => {
  const ID = "0123456789abcdef0123456789abcdef";
  const cf: ProviderConfig = { id: "cloudflare", key: "cf-token", model: "@cf/openai/gpt-oss-120b", accountId: ID };
  it("calls the account's OpenAI-compatible endpoint with a Bearer token", async () => {
    serve(chat('{"facts":[]}'));
    expect(await callProvider(cf, REQ)).toMatchObject({ ok: true });
    expect(calls[0]!.url).toBe(`https://api.cloudflare.com/client/v4/accounts/${ID}/ai/v1/chat/completions`);
    expect(calls[0]!.init!.headers).toMatchObject({ authorization: "Bearer cf-token" });
    expect(calls[0]!.body!.response_format).toBeUndefined();
  });
  it("an invalid account ID sends nothing", async () => {
    serve(chat("{}"));
    for (const accountId of [undefined, "", "evil.example/x", "0123"]) expect(await callProvider({ ...cf, accountId }, REQ)).toMatchObject({ ok: false, cls: "bad_key" });
    expect(calls).toHaveLength(0);
  });
  it("lists text models from its own API, and a paid-only model (403, 5035) means switch model, not disable", async () => {
    serve(json(200, { result: [{ name: "@cf/openai/gpt-oss-120b" }, { name: "@cf/meta/llama-3.3-70b-instruct-fp8-fast" }] }));
    expect(await listModels(cf)).toEqual({ ok: true, models: ["@cf/openai/gpt-oss-120b", "@cf/meta/llama-3.3-70b-instruct-fp8-fast"] });
    expect(calls[0]!.url).toBe(`https://api.cloudflare.com/client/v4/accounts/${ID}/ai/models/search?task=Text%20Generation&per_page=100`);
    serve(json(403, { errors: [{ code: 5035, message: "This model requires the Workers Paid plan" }] }));
    expect(await callProvider(cf, REQ)).toMatchObject({ ok: false, cls: "model_gone" });
  });
});

describe("Anthropic adapter", () => {
  it("sends the browser-access header and reads text blocks", async () => {
    serve(json(200, { stop_reason: "end_turn", content: [{ type: "text", text: '{"facts":["a"]}' }] }));
    const r = await callProvider({ id: "anthropic", key: "sk-ant-x", model: "claude-haiku-5-5" }, REQ);
    expect(r).toMatchObject({ ok: true, json: { facts: ["a"] } });
    expect(calls[0]!.url).toBe("https://api.anthropic.com/v1/messages");
    expect(calls[0]!.init!.headers).toMatchObject({ "x-api-key": "sk-ant-x", "anthropic-dangerous-direct-browser-access": "true", "anthropic-version": "2023-06-01" });
    expect(calls[0]!.body).toMatchObject({ model: "claude-haiku-5-5", messages: [{ role: "user", content: "Page text" }] });
  });
  it("max_tokens stop is unreadable; 529 overloaded is an outage", async () => {
    serve(json(200, { stop_reason: "max_tokens", content: [{ type: "text", text: "{" }] }));
    expect(await callProvider({ id: "anthropic", key: "k", model: "claude-haiku-5-5" }, REQ)).toMatchObject({ ok: false, cls: "unreadable" });
    serve(json(529, { type: "error", error: { type: "overloaded_error" } }));
    expect(await callProvider({ id: "anthropic", key: "k", model: "claude-haiku-5-5" }, REQ)).toMatchObject({ ok: false, cls: "outage" });
  });
});

describe("Gemini adapter", () => {
  it("'auto' picks the newest Flash and sends the native schema", async () => {
    geminiTransport.fetch = async () => json(200, { models: [{ name: "models/gemini-3.8-flash", supportedGenerationMethods: ["generateContent"] }] });
    serve(json(200, { candidates: [{ finishReason: "STOP", content: { parts: [{ text: '{"facts":[]}' }] } }] }));
    const r = await callProvider({ id: "gemini", key: "AIzaX", model: "auto" }, REQ);
    expect(r).toMatchObject({ ok: true, model: "models/gemini-3.8-flash" });
    expect(calls[0]!.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent");
    expect(calls[0]!.body).toMatchObject({ generationConfig: { responseSchema: SCHEMA, responseMimeType: "application/json" } });
  });
  it("'auto' drops from an overloaded Flash to Flash-Lite once and reports the model used", async () => {
    geminiTransport.fetch = async () =>
      json(200, {
        models: [
          { name: "models/gemini-3.8-flash", supportedGenerationMethods: ["generateContent"] },
          { name: "models/gemini-3.5-flash-lite", supportedGenerationMethods: ["generateContent"] },
        ],
      });
    serve(json(503, { error: { message: "This model is currently experiencing high demand." } }), json(200, { candidates: [{ finishReason: "STOP", content: { parts: [{ text: '{"facts":[]}' }] } }] }));
    expect(await callProvider({ id: "gemini", key: "AIzaX", model: "auto" }, REQ)).toMatchObject({ ok: true, model: "models/gemini-3.5-flash-lite" });
    expect(calls.map((c) => c.url.split("/").pop())).toEqual(["gemini-3.8-flash:generateContent", "gemini-3.5-flash-lite:generateContent"]);
    // A chosen model is never swapped silently.
    serve(json(503, {}));
    expect(await callProvider({ id: "gemini", key: "AIzaX", model: "gemini-3.8-flash" }, REQ)).toMatchObject({ ok: false, cls: "outage" });
    expect(calls).toHaveLength(1);
  });

  it("a daily quota 429 is quota_today; a safety block is unreadable", async () => {
    serve(json(429, { error: { details: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] } }));
    expect(await callProvider({ id: "gemini", key: "AIzaX", model: "gemini-3.8-flash" }, REQ)).toMatchObject({ ok: false, cls: "quota_today" });
    serve(json(200, { promptFeedback: { blockReason: "SAFETY" } }));
    expect(await callProvider({ id: "gemini", key: "AIzaX", model: "gemini-3.8-flash" }, REQ)).toMatchObject({ ok: false, cls: "unreadable" });
  });
});

describe("listModels and testProvider", () => {
  it("lists OpenAI-compatible models; OpenRouter keeps only approved-lab free ones", async () => {
    serve(json(200, { data: [{ id: "a" }, { id: "b" }] }));
    expect(await listModels(groq)).toEqual({ ok: true, models: ["a", "b"] });
    serve(json(200, { data: [{ id: "openrouter/free" }, { id: "google/gemma-3-27b-it:free" }, { id: "google/gemma-3-27b-it" }, { id: "x-ai/grok:free" }] }));
    expect(await listModels({ id: "openrouter", key: "k", model: "" })).toEqual({ ok: true, models: ["google/gemma-3-27b-it:free"] });
  });

  it("test passes when the key works and the model exists; model_gone otherwise", async () => {
    serve(json(200, { data: [{ id: "openai/gpt-oss-120b" }] }));
    expect(await testProvider(groq)).toMatchObject({ ok: true });
    serve(json(200, { data: [{ id: "openai/gpt-oss-20b" }] }));
    expect(await testProvider(groq)).toMatchObject({ ok: false, cls: "model_gone", models: ["openai/gpt-oss-20b"] });
    serve(json(401, {}));
    expect(await testProvider(groq)).toMatchObject({ ok: false, cls: "bad_key" });
  });

  it("OpenRouter checks the key separately (its model list is public)", async () => {
    serve(json(401, {}));
    expect(await testProvider({ id: "openrouter", key: "bad", model: "google/gemma-3-27b-it:free" })).toMatchObject({ ok: false, cls: "bad_key" });
    expect(calls[0]!.url).toBe("https://openrouter.ai/api/v1/key");
  });
});
