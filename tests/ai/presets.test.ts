import { describe, expect, it } from "vitest";
import {
  AI_PRESETS,
  ALLOWED_API_HOSTS,
  baseUrlFor,
  canDoJob,
  cleanAccountId,
  presetById,
  FREE_PRESETS,
  isAllowedApiUrl,
  isApprovedOpenRouterModel,
  PAID_PRESETS,
  presetIsStale,
  spendsMoney,
} from "@/shared/aiProviders";

describe("AI provider presets (§17)", () => {
  it("only verified free and paid providers; no custom provider", () => {
    expect(FREE_PRESETS.map((p) => p.id)).toEqual(["gemini", "groq", "mistral", "openrouter", "cloudflare"]);
    expect(PAID_PRESETS.map((p) => p.id)).toEqual(["openai", "anthropic", "gemini-paid", "cerebras"]);
    expect(AI_PRESETS.some((p) => (p.id as string) === "other")).toBe(false);
    expect(FREE_PRESETS.every((p) => !p.cardNeeded && !spendsMoney(p))).toBe(true);
    expect(PAID_PRESETS.every((p) => spendsMoney(p) && p.billingUrl)).toBe(true);
  });

  it("every entry has https links, an allowed API host, a privacy line and a verification record", () => {
    for (const p of AI_PRESETS) {
      expect(isAllowedApiUrl(p.baseUrl), p.id).toBe(true);
      for (const u of [p.keyUrl, p.pricingUrl, p.privacyUrl, p.billingUrl].filter(Boolean)) expect(u, p.id).toMatch(/^https:\/\//);
      expect(p.privacy.length, p.id).toBeGreaterThan(20);
      expect(p.verified.by, p.id).not.toBe("");
      expect(p.verified.on, p.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(p.checkedOn, p.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(p.models.length, p.id).toBeGreaterThan(0);
      expect(p.steps.length, p.id).toBeGreaterThanOrEqual(3);
      expect(p.sources.length, p.id).toBeGreaterThan(0);
      for (const src of p.sources) {
        expect(src.url, p.id).toMatch(/^https:\/\//);
        expect(src.checkedOn, p.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(src.claim, p.id).not.toBe("");
      }
    }
  });

  it("Cerebras is paid: one-time trial credit, card needed, no retention or training (corrected 8 Dec 2026)", () => {
    const c = presetById("cerebras")!;
    expect(c.tier).toBe("paid");
    expect(c.cardNeeded).toBe(true);
    expect(c.freeLimit).toMatch(/\$5/);
    expect(c.freeLimit).toMatch(/30 days/);
    expect(c.trainsOnFreeInputs).toBe(false);
    expect(c.privacy).toMatch(/doesn't retain/);
    expect(c.sources.map((s) => s.claim).join(" ")).toMatch(/trial credit/i);
    expect(c.sources.map((s) => s.url)).toEqual([
      "https://inference-docs.cerebras.ai/support/rate-limits",
      "https://cerebras-inference.help.usepylon.com/articles/1811589793-does-cerebras-retain-my-data",
    ]);
    expect(c.spacingMs).toBeGreaterThanOrEqual(12_000); // trial: 5 requests a minute
  });

  it("Mistral's card shows the training default and the opt-out steps", () => {
    const m = presetById("mistral")!;
    expect(m.trainsOnFreeInputs).toBe(true);
    expect(m.privacy).toMatch(/Admin Console → Privacy/);
    expect(m.trainingOptOutSteps!.join(" ")).toMatch(/Privacy/);
    expect(m.steps.join(" ")).toMatch(/phone/);
    expect(m.sources.some((s) => /training/.test(s.claim))).toBe(true);
    expect(m.sources.map((s) => s.url)).toEqual([
      "https://help.mistral.ai/en/articles/450104-how-can-i-try-the-api-for-free-with-the-experiment-plan",
      "https://help.mistral.ai/en/articles/455207-can-i-opt-out-of-my-input-or-output-data-being-used-for-training",
    ]);
  });

  it("Mistral never gets the Writer job (your profile) until you confirm the opt-out; readers and checker are fine", () => {
    const m = presetById("mistral")!;
    expect(canDoJob(m, "writer", {})).toBe(false);
    expect(canDoJob(m, "writer", { trainingOptOutConfirmed: false })).toBe(false);
    expect(canDoJob(m, "writer", { trainingOptOutConfirmed: true })).toBe(true);
    expect(canDoJob(m, "reader", {})).toBe(true);
    expect(canDoJob(m, "checker", {})).toBe(true);
    for (const p of AI_PRESETS.filter((x) => x.id !== "mistral")) expect(canDoJob(p, "writer", {}), p.id).toBe(true);
  });

  it("warns (without failing) when an entry wasn't checked in 90 days", () => {
    const stale = AI_PRESETS.filter((p) => presetIsStale(p));
    if (stale.length) console.warn(`AI presets to re-check (older than 90 days): ${stale.map((p) => p.id).join(", ")}`);
    expect(presetIsStale({ checkedOn: "2026-01-01" }, new Date("2026-12-08"))).toBe(true);
    expect(presetIsStale({ checkedOn: "2026-12-01" }, new Date("2026-12-08"))).toBe(false);
    expect(presetIsStale({ checkedOn: "nonsense" })).toBe(true);
  });

  it("OpenRouter: approved-lab free models only, never the random router", () => {
    const or = AI_PRESETS.find((p) => p.id === "openrouter")!;
    expect(or.models.every(isApprovedOpenRouterModel)).toBe(true);
    expect(isApprovedOpenRouterModel(or.defaultModel)).toBe(true);
    expect(isApprovedOpenRouterModel("openrouter/free")).toBe(false);
    expect(isApprovedOpenRouterModel("meta-llama/llama-3.3-70b-instruct")).toBe(false); // paid variant
    expect(isApprovedOpenRouterModel("someone/model:free")).toBe(false);
  });

  it("Cloudflare: free, any job, account ID validated, site access asked for its API host", () => {
    const cf = presetById("cloudflare")!;
    expect(cf.tier).toBe("free");
    expect(cf.trainsOnFreeInputs).toBe(false);
    expect(canDoJob(cf, "writer", {})).toBe(true);
    expect(cf.siteAccessHost).toBe("api.cloudflare.com");
    expect(cf.sources.map((s) => s.url)).toEqual([
      "https://developers.cloudflare.com/workers-ai/platform/pricing/",
      "https://developers.cloudflare.com/workers-ai/platform/limits/",
      "https://developers.cloudflare.com/workers-ai/platform/data-usage/",
      "https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/",
    ]);
    const ID = "0123456789abcdef0123456789ABCDEF";
    expect(cleanAccountId(` ${ID} `)).toBe(ID.toLowerCase());
    for (const bad of ["", "0123", `${ID}0`, "0123456789abcdef0123456789abcdeg", "../../evil", "https://evil.example/"]) expect(cleanAccountId(bad), bad).toBeNull();
    expect(baseUrlFor(cf, ID)).toBe(`https://api.cloudflare.com/client/v4/accounts/${ID.toLowerCase()}/ai/v1`);
    expect(baseUrlFor(cf, "evil.example/x")).toBeNull();
    expect(isAllowedApiUrl(baseUrlFor(cf, ID)!)).toBe(true);
    expect(baseUrlFor(presetById("groq")!, "anything")).toBe("https://api.groq.com/openai/v1");
  });

  it("allowed hosts are fixed: no http, other hosts or credentials in URLs", () => {
    expect(ALLOWED_API_HOSTS).toContain("api.groq.com");
    expect(isAllowedApiUrl("http://api.groq.com/openai/v1")).toBe(false);
    expect(isAllowedApiUrl("https://evil.example/v1")).toBe(false);
    expect(isAllowedApiUrl("https://api.groq.com.evil.example/v1")).toBe(false);
    expect(isAllowedApiUrl("https://user:pw@api.groq.com/v1")).toBe(false);
    expect(isAllowedApiUrl("not a url")).toBe(false);
  });
});
