import { describe, expect, it } from "vitest";
import { classifyHttp, ERROR_ACTIONS, errorMessage, FIX_BUTTONS, retryAfterMs, type AiErrorClass } from "@/utils/ai/errors";

const h = (o: Record<string, string>) => new Headers(o);

describe("classifyHttp: one class per provider error (§16.1)", () => {
  const cases: [string, number, string, AiErrorClass][] = [
    ["bad key (401)", 401, '{"error":{"message":"Invalid API Key"}}', "bad_key"],
    ["forbidden key (403)", 403, '{"error":"permission denied"}', "bad_key"],
    ["Gemini bad key (400 API_KEY_INVALID)", 400, '{"error":{"status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}]}}', "bad_key"],
    ["quota today: Groq tokens per day", 429, "Rate limit reached for model on tokens per day (TPD): Limit 200000", "quota_today"],
    ["quota today: Gemini PerDay", 429, '{"error":{"details":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}}', "quota_today"],
    ["quota today: OpenRouter free-models-per-day", 429, "Rate limit exceeded: free-models-per-day", "quota_today"],
    ["per-minute limit", 429, "Rate limit reached for model on tokens per minute (TPM)", "rate_limited"],
    ["payment required (402)", 402, "", "payment"],
    ["Mistral without a plan (402)", 402, '{"message":"You need a subscription to access this API.","type":"billing_no_api_budget_configured"}', "payment"],
    ["Groq per-minute limit that links billing (429) is not payment", 429, "Rate limit reached for model `openai/gpt-oss-120b` on tokens per minute (TPM): Limit 8000, Used 6000, Requested 3000. Please try again in 7.5s. Need more tokens? Upgrade to Dev Tier today at https://console.groq.com/settings/billing", "rate_limited"],
    ["Groq daily limit that links billing (429)", 429, "Rate limit reached on tokens per day (TPD): Limit 200000. Upgrade at https://console.groq.com/settings/billing", "quota_today"],
    ["Groq request too large (413)", 413, "Request too large for model on tokens per minute (TPM): Limit 8000, Requested 9500. Need more tokens? Upgrade at https://console.groq.com/settings/billing", "unreadable"],
    ["OpenAI insufficient_quota (429)", 429, '{"error":{"code":"insufficient_quota"}}', "payment"],
    ["Anthropic credit balance too low (400)", 400, "Your credit balance is too low to access the Anthropic API", "payment"],
    ["free trial ended", 403, "Your free trial has ended", "payment"],
    ["model not found (404)", 404, '{"error":{"code":"model_not_found"}}', "model_gone"],
    ["model decommissioned (400)", 400, "The model `llama-3.3-70b-versatile` has been decommissioned", "model_gone"],
    ["outage (500)", 500, "", "outage"],
    ["overloaded (529)", 529, "overloaded_error", "outage"],
    ["bad gateway (502)", 502, "", "outage"],
    ["server-side timeout (408)", 408, "", "timeout"],
    ["anything else", 400, "something odd", "unreadable"],
  ];
  for (const [name, status, body, cls] of cases) it(name, () => expect(classifyHttp(status, body).cls).toBe(cls));

  it("carries the wait from Retry-After on 429 and 5xx", () => {
    expect(classifyHttp(429, "slow down", h({ "retry-after": "7" }))).toEqual({ cls: "rate_limited", retryAfterMs: 7000 });
    expect(classifyHttp(503, "", h({ "retry-after": "2" }))).toEqual({ cls: "outage", retryAfterMs: 2000 });
  });
});

describe("retryAfterMs", () => {
  it("reads seconds, an HTTP date and Groq's reset durations", () => {
    expect(retryAfterMs(h({ "retry-after": "1.5" }))).toBe(1500);
    expect(retryAfterMs(h({ "retry-after": new Date(10_000).toUTCString() }), 4_000)).toBe(6000);
    expect(retryAfterMs(h({ "x-ratelimit-reset-requests": "2m59.5s" }))).toBe(179_500);
    expect(retryAfterMs(h({ "x-ratelimit-reset-tokens": "1h2m3s" }))).toBe(3_723_000);
    expect(retryAfterMs(h({ "x-ratelimit-reset-tokens": "250ms" }))).toBe(250);
    expect(retryAfterMs(h({}))).toBeUndefined();
    expect(retryAfterMs(undefined)).toBeUndefined();
  });
});

describe("actions, messages and fix buttons", () => {
  const all: AiErrorClass[] = ["bad_key", "quota_today", "rate_limited", "payment", "model_gone", "outage", "timeout", "blocked", "offline", "unreadable"];
  it("bad key and payment disable; quota holds; outage and timeout back off; model gone switches", () => {
    expect(ERROR_ACTIONS.bad_key).toBe("disable");
    expect(ERROR_ACTIONS.payment).toBe("disable");
    expect(ERROR_ACTIONS.quota_today).toBe("hold_today");
    expect(ERROR_ACTIONS.outage).toBe("backoff");
    expect(ERROR_ACTIONS.timeout).toBe("next"); // the caller splits or shortens a timed-out request
    expect(ERROR_ACTIONS.unreadable).toBe("next"); // the caller retries smaller or stricter
    expect(ERROR_ACTIONS.model_gone).toBe("switch_model");
  });
  it("every class has a plain message naming the provider (offline aside), never the reply", () => {
    for (const c of all) {
      const m = errorMessage(c, "Groq", { host: "api.groq.com", model: "old-model" });
      expect(m.length).toBeGreaterThan(20);
      if (c !== "offline") expect(m).toMatch(/Groq|api\.groq\.com/);
    }
    expect(errorMessage("model_gone", "Groq", { model: "old-model" })).toContain("old-model");
  });
  it("fix buttons where one helps", () => {
    expect(FIX_BUTTONS.bad_key?.kind).toBe("check_key");
    expect(FIX_BUTTONS.payment?.kind).toBe("open_billing");
    expect(FIX_BUTTONS.model_gone?.kind).toBe("choose_model");
    expect(FIX_BUTTONS.quota_today).toBeNull();
  });
});
