/**
 * AI provider presets: one data file (docs/ai-providers-design.md §6,
 * §16.5, §17). No logic beyond small lookups. Every entry has a "checked
 * on" date; Settings flags entries older than PRESET_STALE_DAYS, and a unit
 * test prints a warning so they get re-checked before a release.
 *
 * Only verified providers are listed (§17.1): free ones are the default and
 * the only ones "Use recommended" picks; paid ones are opt-in. There is no
 * custom provider and no free-form base URL: every API host is in
 * ALLOWED_API_HOSTS, which a remote list can never extend.
 *
 * Limits and prices change often: they are shown as plain text with the
 * date, never used to block anything. Model IDs drift too: when a model is
 * retired, Striker lists the provider's models and switches to the closest
 * one (utils/ai/models.ts), and shows the change.
 */

export type AiProviderKind = "gemini" | "openai-compatible" | "anthropic";
export type PresetId = "gemini" | "groq" | "openrouter" | "mistral" | "cerebras" | "openai" | "anthropic" | "gemini-paid";
export type AiJob = "reader" | "checker" | "writer";
export type ProviderTier = "free" | "paid";

/** Who checked the §17.1 points and when; testSet is point 5 (§15). */
export interface Verification {
  by: string;
  on: string;
  testSet: "pending" | "passed" | "failed";
}

export interface ProviderPreset {
  id: PresetId;
  label: string;
  kind: AiProviderKind;
  tier: ProviderTier;
  /** The API base (…/v1); its host must be in ALLOWED_API_HOSTS. */
  baseUrl: string;
  /** Used when the user doesn't choose one. Gemini: "auto" picks the newest stable Flash. */
  defaultModel: string;
  /** Good choices, best first; the closest-model switch prefers these. */
  models: readonly string[];
  /** Where to create a key. */
  keyUrl: string;
  /** Official page stating the free plan and limits, or the prices ("checked on" links here). */
  pricingUrl: string;
  /** The data-use policy shown on the card. */
  privacyUrl: string;
  /** Where to add credit or set a spending limit (paid providers). */
  billingUrl?: string;
  /** The free limit in plain words, or what it costs. */
  freeLimit: string;
  cardNeeded: boolean;
  /** Plain privacy line for the card. */
  privacy: string;
  /** May the free plan use inputs for training or human review? null = not stated. */
  trainsOnFreeInputs: boolean | null;
  /** How to get a key, 3–4 short steps. */
  steps: readonly string[];
  /** Calls at once and minimum spacing, to stay inside per-minute limits (§13). */
  concurrency: number;
  spacingMs: number;
  /** Supports `response_format: {type: "json_object"}` (OpenAI-compatible). */
  jsonMode: boolean;
  /** From the test set (§15); null until measured. */
  quality: { factPassRate: number | null; rating: number | null; testedOn: string | null };
  speed: { secondsPerCompany: number | null };
  /** YYYY-MM-DD when these details were last checked against the provider's pages. */
  checkedOn: string;
  verified: Verification;
}

export const PRESET_STALE_DAYS = 90;

/**
 * The only hosts Striker sends AI requests to. Fixed in code (§17.3): a
 * provider list fetched from the project's site can only use these.
 */
export const ALLOWED_API_HOSTS: readonly string[] = [
  "generativelanguage.googleapis.com",
  "api.groq.com",
  "openrouter.ai",
  "api.mistral.ai",
  "api.cerebras.ai",
  "api.openai.com",
  "api.anthropic.com",
];

/** OpenRouter: only free models from these labs (§17.2), by model-id prefix. */
export const OPENROUTER_APPROVED_LABS: readonly string[] = ["google", "meta-llama", "mistralai", "qwen", "deepseek"];

/** True for an OpenRouter model id like "meta-llama/llama-3.3-70b-instruct:free" from an approved lab. */
export function isApprovedOpenRouterModel(id: string): boolean {
  const slash = id.indexOf("/");
  return slash > 0 && id.endsWith(":free") && OPENROUTER_APPROVED_LABS.includes(id.slice(0, slash).toLowerCase());
}

/** Is this an https URL on an allowed API host? (No URL class here: shared code also runs in Apps Script.) */
export function isAllowedApiUrl(url: string): boolean {
  const m = /^https:\/\/([a-z0-9.-]+)(?:\/[^\s]*)?$/i.exec(url);
  return !!m && ALLOWED_API_HOSTS.includes(m[1]!.toLowerCase());
}

const DESK_CHECK: Verification = { by: "Claude (docs check)", on: "2026-12-08", testSet: "pending" };

const UNMEASURED = { quality: { factPassRate: null, rating: null, testedOn: null }, speed: { secondsPerCompany: null } } as const;

const GEMINI_STEPS = ["Open Google AI Studio's API keys page.", "Click Create API key and choose the default project.", "Copy the key and paste it into Striker."];

export const AI_PRESETS: readonly ProviderPreset[] = [
  // ---- Free (the default; "Use recommended" uses only these) ----
  {
    id: "gemini",
    label: "Google Gemini",
    kind: "gemini",
    tier: "free",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    defaultModel: "auto",
    models: ["auto"],
    keyUrl: "https://aistudio.google.com/apikey",
    pricingUrl: "https://ai.google.dev/gemini-api/docs/rate-limits",
    privacyUrl: "https://ai.google.dev/gemini-api/terms",
    freeLimit: "Free tier with a daily request limit (Striker learns it; about 20 a day by default).",
    cardNeeded: false,
    privacy: "On the free tier Google may use your inputs to improve its products, and people may read them.",
    trainsOnFreeInputs: true,
    steps: GEMINI_STEPS,
    concurrency: 1,
    spacingMs: 12_000,
    jsonMode: true,
    ...UNMEASURED,
    checkedOn: "2026-12-08",
    verified: DESK_CHECK,
  },
  {
    id: "groq",
    label: "Groq",
    kind: "openai-compatible",
    tier: "free",
    baseUrl: "https://api.groq.com/openai/v1",
    defaultModel: "openai/gpt-oss-120b",
    models: ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.6-27b"],
    keyUrl: "https://console.groq.com/keys",
    pricingUrl: "https://console.groq.com/docs/rate-limits",
    privacyUrl: "https://groq.com/privacy-policy",
    freeLimit: "Free: about 1,000 requests and 200,000 tokens a day per model, 8,000 tokens a minute.",
    cardNeeded: false,
    privacy: "Groq says it doesn't train on API inputs.",
    trainsOnFreeInputs: false,
    steps: ["Sign in at console.groq.com (Google or email).", "Open API Keys and click Create API Key.", "Copy the key and paste it into Striker."],
    concurrency: 3,
    spacingMs: 2_000,
    jsonMode: true,
    ...UNMEASURED,
    checkedOn: "2026-12-08",
    verified: DESK_CHECK,
  },
  {
    id: "mistral",
    label: "Mistral",
    kind: "openai-compatible",
    tier: "free",
    baseUrl: "https://api.mistral.ai/v1",
    defaultModel: "mistral-small-latest",
    models: ["mistral-small-latest", "mistral-medium-latest", "mistral-large-latest"],
    keyUrl: "https://console.mistral.ai/api-keys",
    pricingUrl: "https://docs.mistral.ai/deployment/laplateforme/tier/",
    privacyUrl: "https://mistral.ai/terms#privacy-policy",
    freeLimit: "Free Experiment plan: rate-limited (about 1 request a second); needs a phone number, no card.",
    cardNeeded: false,
    privacy: "On the free Experiment plan Mistral may use your inputs to train its models; you can opt out in its console.",
    trainsOnFreeInputs: true,
    steps: ["Sign in at console.mistral.ai.", "Choose the free Experiment plan and verify your phone number.", "Open API Keys, create a key and paste it into Striker."],
    concurrency: 1,
    spacingMs: 1_500,
    jsonMode: true,
    ...UNMEASURED,
    checkedOn: "2026-12-08",
    verified: DESK_CHECK,
  },
  {
    id: "cerebras",
    label: "Cerebras",
    kind: "openai-compatible",
    tier: "free",
    baseUrl: "https://api.cerebras.ai/v1",
    defaultModel: "gpt-oss-120b",
    models: ["gpt-oss-120b", "qwen-3-235b-a22b-instruct-2507", "llama3.1-8b"],
    keyUrl: "https://cloud.cerebras.ai/",
    pricingUrl: "https://inference-docs.cerebras.ai/support/rate-limits",
    privacyUrl: "https://www.cerebras.ai/privacy-policy",
    freeLimit: "Free tier: about 1 million tokens a day and 30 requests a minute; no card.",
    cardNeeded: false,
    privacy: "See Cerebras's privacy policy for how API inputs are kept; not stated as used for training.",
    trainsOnFreeInputs: null,
    steps: ["Sign in at cloud.cerebras.ai.", "Open API Keys and create a key.", "Copy the key and paste it into Striker."],
    concurrency: 3,
    spacingMs: 2_000,
    jsonMode: true,
    ...UNMEASURED,
    checkedOn: "2026-12-08",
    verified: DESK_CHECK,
  },
  {
    id: "openrouter",
    label: "OpenRouter (free models)",
    kind: "openai-compatible",
    tier: "free",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "meta-llama/llama-3.3-70b-instruct:free",
    // Free models from approved labs only (OPENROUTER_APPROVED_LABS); never the random openrouter/free router.
    models: [
      "meta-llama/llama-3.3-70b-instruct:free",
      "google/gemma-3-27b-it:free",
      "qwen/qwen3-235b-a22b:free",
      "deepseek/deepseek-chat-v3.1:free",
      "mistralai/mistral-small-3.2-24b-instruct:free",
    ],
    keyUrl: "https://openrouter.ai/settings/keys",
    pricingUrl: "https://openrouter.ai/docs/api-reference/limits",
    privacyUrl: "https://openrouter.ai/privacy",
    freeLimit: "Free models: 50 requests a day (1,000 after buying $10 of credit once); failed calls count.",
    cardNeeded: false,
    privacy: "Free models are run by outside hosts that may log inputs; Striker only uses models from Google, Meta, Mistral, Qwen and DeepSeek.",
    trainsOnFreeInputs: null,
    steps: ["Sign in at openrouter.ai.", "Open Keys and click Create Key.", "Copy the key and paste it into Striker."],
    concurrency: 2,
    spacingMs: 4_000,
    jsonMode: true,
    ...UNMEASURED,
    checkedOn: "2026-12-08",
    verified: DESK_CHECK,
  },
  // ---- Paid (opt-in; Striker reminds the user to set a spending limit) ----
  {
    id: "openai",
    label: "OpenAI",
    kind: "openai-compatible",
    tier: "paid",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-5-mini",
    models: ["gpt-5-mini", "gpt-5-nano"],
    keyUrl: "https://platform.openai.com/api-keys",
    pricingUrl: "https://openai.com/api/pricing/",
    privacyUrl: "https://openai.com/enterprise-privacy/",
    billingUrl: "https://platform.openai.com/settings/organization/limits",
    freeLimit: "Paid per token (gpt-5-mini about $0.25 in / $2 out per million tokens).",
    cardNeeded: true,
    privacy: "OpenAI says API inputs aren't used for training by default.",
    trainsOnFreeInputs: false,
    steps: ["Sign in at platform.openai.com and add billing.", "Set a monthly spending limit under Limits.", "Create an API key and paste it into Striker."],
    concurrency: 5,
    spacingMs: 500,
    jsonMode: true,
    ...UNMEASURED,
    checkedOn: "2026-12-08",
    verified: DESK_CHECK,
  },
  {
    id: "anthropic",
    label: "Anthropic Claude",
    kind: "anthropic",
    tier: "paid",
    baseUrl: "https://api.anthropic.com/v1",
    defaultModel: "claude-haiku-5-5",
    models: ["claude-haiku-5-5", "claude-sonnet-5-5"],
    keyUrl: "https://console.anthropic.com/settings/keys",
    pricingUrl: "https://www.anthropic.com/pricing#api",
    privacyUrl: "https://www.anthropic.com/legal/privacy",
    billingUrl: "https://console.anthropic.com/settings/limits",
    freeLimit: "Paid per token.",
    cardNeeded: true,
    privacy: "Anthropic says API inputs aren't used for training by default.",
    trainsOnFreeInputs: false,
    steps: ["Sign in at console.anthropic.com and add billing.", "Set a spending limit under Limits.", "Create an API key and paste it into Striker."],
    concurrency: 5,
    spacingMs: 500,
    jsonMode: false,
    ...UNMEASURED,
    checkedOn: "2026-12-08",
    verified: DESK_CHECK,
  },
  {
    id: "gemini-paid",
    label: "Google Gemini (paid)",
    kind: "gemini",
    tier: "paid",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    defaultModel: "auto",
    models: ["auto"],
    keyUrl: "https://aistudio.google.com/apikey",
    pricingUrl: "https://ai.google.dev/gemini-api/docs/pricing",
    privacyUrl: "https://ai.google.dev/gemini-api/terms",
    billingUrl: "https://aistudio.google.com/usage",
    freeLimit: "Paid per token, with much higher limits; uses a key from a project with billing turned on.",
    cardNeeded: true,
    privacy: "On the paid tier Google says it doesn't use your inputs to improve its products.",
    trainsOnFreeInputs: false,
    steps: ["Turn on billing for a Google Cloud project in Google AI Studio.", "Set a budget alert or spending cap for it.", ...GEMINI_STEPS.slice(1)],
    concurrency: 4,
    spacingMs: 500,
    jsonMode: true,
    ...UNMEASURED,
    checkedOn: "2026-12-08",
    verified: DESK_CHECK,
  },
];

export function presetById(id: string): ProviderPreset | undefined {
  return AI_PRESETS.find((p) => p.id === id);
}

/** True when the preset's details were checked more than PRESET_STALE_DAYS ago. */
export function presetIsStale(p: Pick<ProviderPreset, "checkedOn">, now = new Date()): boolean {
  const at = Date.parse(`${p.checkedOn}T00:00:00Z`);
  return Number.isNaN(at) || now.getTime() - at > PRESET_STALE_DAYS * 86_400_000;
}

/** Paid providers spend money: Striker reminds the user to set a spending limit (§16.5, §17.2). */
export const spendsMoney = (p: Pick<ProviderPreset, "tier">) => p.tier === "paid";

export const FREE_PRESETS = AI_PRESETS.filter((p) => p.tier === "free");
export const PAID_PRESETS = AI_PRESETS.filter((p) => p.tier === "paid");
