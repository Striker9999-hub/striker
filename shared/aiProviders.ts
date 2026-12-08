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
export type PresetId = "gemini" | "groq" | "openrouter" | "mistral" | "cloudflare" | "cerebras" | "openai" | "anthropic" | "gemini-paid";
export type AiJob = "reader" | "checker" | "writer";
export type ProviderTier = "free" | "paid";

/** One claim on a card and the provider's own page that states it. */
export interface Source {
  claim: string;
  url: string;
  checkedOn: string;
}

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
  /**
   * The API base (…/v1); its host must be in ALLOWED_API_HOSTS. Cloudflare's
   * contains "{account_id}", filled from the user's validated account ID.
   */
  baseUrl: string;
  /** Needs the user's account ID (Cloudflare: 32 hex characters), never a typed address. */
  needsAccountId?: true;
  /**
   * The API doesn't send CORS headers: Striker asks for optional site access
   * to this host from the click that adds the provider (FR11).
   */
  siteAccessHost?: string;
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
  /** Free plans that may train on inputs: how to turn that off (shown on the card). */
  trainingOptOutSteps?: readonly string[];
  /**
   * The Writer gets the user's profile: never give it this provider unless
   * the user confirmed they turned training off (§17.5).
   */
  writerNeedsTrainingOptOut?: true;
  /** Where the limits, price and privacy lines come from. */
  sources: readonly Source[];
  /** How to get a key, 3–4 short steps. */
  steps: readonly string[];
  /** Calls at once and minimum spacing, to stay inside per-minute limits (§13). */
  concurrency: number;
  spacingMs: number;
  /**
   * Per-minute token limit on the free plan, when the provider counts the
   * requested output against it (Groq): Striker lowers the output limit so
   * one request fits.
   */
  tokensPerMinute?: number;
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
  "api.cloudflare.com",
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

/** A Cloudflare account ID: exactly 32 hexadecimal characters. */
export const ACCOUNT_ID = /^[0-9a-f]{32}$/;

export function cleanAccountId(v: string): string | null {
  const t = v.trim().toLowerCase();
  return ACCOUNT_ID.test(t) ? t : null;
}

/** The preset's base URL for this user, or null when it needs an account ID that isn't valid. */
export function baseUrlFor(p: Pick<ProviderPreset, "baseUrl" | "needsAccountId">, accountId?: string): string | null {
  if (!p.needsAccountId) return p.baseUrl;
  const id = cleanAccountId(accountId ?? "");
  return id ? p.baseUrl.replace("{account_id}", id) : null;
}

/** Is this an https URL on an allowed API host? (No URL class here: shared code also runs in Apps Script.) */
export function isAllowedApiUrl(url: string): boolean {
  const m = /^https:\/\/([a-z0-9.-]+)(?:\/[^\s]*)?$/i.exec(url);
  return !!m && ALLOWED_API_HOSTS.includes(m[1]!.toLowerCase());
}

const DESK_CHECK: Verification = { by: "Claude (docs check)", on: "2026-12-08", testSet: "pending" };
const USER_CHECK: Verification = { by: "User (providers' own pages)", on: "2026-12-08", testSet: "pending" };
/** The default sources: the preset's pricing/limits and privacy pages. */
const pages = (pricingUrl: string, privacyUrl: string, checkedOn = "2026-12-08"): Source[] => [
  { claim: "Limits and price", url: pricingUrl, checkedOn },
  { claim: "Privacy", url: privacyUrl, checkedOn },
];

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
    sources: pages("https://ai.google.dev/gemini-api/docs/rate-limits", "https://ai.google.dev/gemini-api/terms"),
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
    tokensPerMinute: 8_000,
    cardNeeded: false,
    privacy: "Groq says it doesn't train on API inputs.",
    trainsOnFreeInputs: false,
    sources: pages("https://console.groq.com/docs/rate-limits", "https://groq.com/privacy-policy"),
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
    pricingUrl: "https://help.mistral.ai/en/articles/450104-how-can-i-try-the-api-for-free-with-the-experiment-plan",
    privacyUrl: "https://help.mistral.ai/en/articles/455207-can-i-opt-out-of-my-input-or-output-data-being-used-for-training",
    freeLimit: "Free Experiment plan: rate-limited; phone verification required, no card.",
    cardNeeded: false,
    privacy:
      "On the free Experiment plan Mistral may use your API data to train its models by default. Turn it off: Admin Console → Privacy → disable training. Striker won't give Mistral your profile (the Writer job) until you confirm you did.",
    trainsOnFreeInputs: true,
    trainingOptOutSteps: ["Open Mistral's Admin Console (admin.mistral.ai).", "Go to Privacy.", "Turn off training on your data.", "Come back and tick \"I turned off training\" on Mistral's card."],
    writerNeedsTrainingOptOut: true,
    sources: [
      { claim: "Free Experiment plan, phone verification; API data may be used for training by default", url: "https://help.mistral.ai/en/articles/450104-how-can-i-try-the-api-for-free-with-the-experiment-plan", checkedOn: "2026-12-08" },
      { claim: "Opt out of training: Admin Console → Privacy → disable training", url: "https://help.mistral.ai/en/articles/455207-can-i-opt-out-of-my-input-or-output-data-being-used-for-training", checkedOn: "2026-12-08" },
    ],
    steps: ["Sign in at console.mistral.ai.", "Choose the free Experiment plan and verify your phone number.", "Turn off training: Admin Console → Privacy.", "Open API Keys, create a key and paste it into Striker."],
    concurrency: 1,
    spacingMs: 1_500,
    jsonMode: true,
    ...UNMEASURED,
    checkedOn: "2026-12-08",
    verified: USER_CHECK,
  },
  {
    id: "openrouter",
    label: "OpenRouter (free models)",
    kind: "openai-compatible",
    tier: "free",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "google/gemma-4-31b-it:free",
    // Free models from approved labs only (OPENROUTER_APPROVED_LABS); never the random openrouter/free router.
    // On 8 Dec 2026 OpenRouter's model list had only these two approved-lab free models (Llama 3.3 70B free was withdrawn).
    models: ["google/gemma-4-31b-it:free", "google/gemma-4-26b-a4b-it:free"],
    keyUrl: "https://openrouter.ai/settings/keys",
    pricingUrl: "https://openrouter.ai/docs/api-reference/limits",
    privacyUrl: "https://openrouter.ai/privacy",
    freeLimit: "Free models: 50 requests a day (1,000 after buying $10 of credit once); failed calls count.",
    cardNeeded: false,
    privacy: "Free models are run by outside hosts that may log inputs; Striker only uses models from Google, Meta, Mistral, Qwen and DeepSeek.",
    trainsOnFreeInputs: null,
    sources: pages("https://openrouter.ai/docs/api-reference/limits", "https://openrouter.ai/privacy"),
    steps: ["Sign in at openrouter.ai.", "Open Keys and click Create Key.", "Copy the key and paste it into Striker."],
    concurrency: 2,
    spacingMs: 4_000,
    jsonMode: true,
    ...UNMEASURED,
    checkedOn: "2026-12-08",
    verified: DESK_CHECK,
  },
  {
    id: "cloudflare",
    label: "Cloudflare Workers AI",
    kind: "openai-compatible",
    tier: "free",
    baseUrl: "https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1",
    needsAccountId: true,
    siteAccessHost: "api.cloudflare.com",
    defaultModel: "@cf/openai/gpt-oss-120b",
    models: ["@cf/openai/gpt-oss-120b", "@cf/meta/llama-3.3-70b-instruct-fp8-fast", "@cf/openai/gpt-oss-20b"],
    keyUrl: "https://dash.cloudflare.com/profile/api-tokens",
    pricingUrl: "https://developers.cloudflare.com/workers-ai/platform/pricing/",
    privacyUrl: "https://developers.cloudflare.com/workers-ai/platform/data-usage/",
    freeLimit: "Free: 10,000 Neurons a day at no charge, reset at 00:00 UTC; up to 300 text requests a minute. Some models need a paid plan.",
    cardNeeded: false,
    privacy: "Cloudflare says it doesn't use what you send to Workers AI to train models, and doesn't keep inputs or outputs after answering.",
    trainsOnFreeInputs: false,
    sources: [
      { claim: "10,000 Neurons a day free, reset 00:00 UTC; some models need a paid billing method", url: "https://developers.cloudflare.com/workers-ai/platform/pricing/", checkedOn: "2026-12-08" },
      { claim: "Text generation: 300 requests a minute", url: "https://developers.cloudflare.com/workers-ai/platform/limits/", checkedOn: "2026-12-08" },
      { claim: "No training on Customer Content; zero data retention for standard requests", url: "https://developers.cloudflare.com/workers-ai/platform/data-usage/", checkedOn: "2026-12-08" },
      { claim: "OpenAI-compatible endpoint …/accounts/{account_id}/ai/v1 with a Bearer API token", url: "https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/", checkedOn: "2026-12-08" },
    ],
    steps: [
      "Sign in at dash.cloudflare.com (a free account is enough).",
      "Copy your Account ID (32 characters) from the Workers AI page or your account home.",
      "Under My Profile → API Tokens, create a token with the \"Workers AI\" template.",
      "Paste the account ID and token into Striker, then allow access to api.cloudflare.com when Chrome asks.",
    ],
    concurrency: 2,
    spacingMs: 1_000,
    jsonMode: false,
    ...UNMEASURED,
    checkedOn: "2026-12-08",
    verified: { by: "Claude (docs check), approved by the user", on: "2026-12-08", testSet: "pending" },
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
    sources: pages("https://openai.com/api/pricing/", "https://openai.com/enterprise-privacy/"),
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
    sources: pages("https://www.anthropic.com/pricing#api", "https://www.anthropic.com/legal/privacy"),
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
    sources: pages("https://ai.google.dev/gemini-api/docs/pricing", "https://ai.google.dev/gemini-api/terms"),
    steps: ["Turn on billing for a Google Cloud project in Google AI Studio.", "Set a budget alert or spending cap for it.", ...GEMINI_STEPS.slice(1)],
    concurrency: 4,
    spacingMs: 500,
    jsonMode: true,
    ...UNMEASURED,
    checkedOn: "2026-12-08",
    verified: DESK_CHECK,
  },
  {
    id: "cerebras",
    label: "Cerebras",
    kind: "openai-compatible",
    tier: "paid",
    baseUrl: "https://api.cerebras.ai/v1",
    defaultModel: "gpt-oss-120b",
    models: ["gpt-oss-120b", "qwen-3-235b-a22b-instruct-2507", "llama3.1-8b"],
    keyUrl: "https://cloud.cerebras.ai/",
    pricingUrl: "https://inference-docs.cerebras.ai/support/rate-limits",
    privacyUrl: "https://cerebras-inference.help.usepylon.com/articles/1811589793-does-cerebras-retain-my-data",
    billingUrl: "https://cloud.cerebras.ai/",
    freeLimit: "No standing free tier: a one-time $5 trial credit that expires after 30 days, then paid per token. Payment method required.",
    cardNeeded: true,
    privacy: "Cerebras says it doesn't retain your inputs or outputs and doesn't train on them.",
    trainsOnFreeInputs: false,
    sources: [
      { claim: "Limits by Tier: one-time $5 Free Trial credit, expires after 30 days, payment method required; trial limits (gpt-oss-120b: 5 requests a minute)", url: "https://inference-docs.cerebras.ai/support/rate-limits", checkedOn: "2026-12-08" },
      { claim: "Inputs and outputs not retained; no training on service content", url: "https://cerebras-inference.help.usepylon.com/articles/1811589793-does-cerebras-retain-my-data", checkedOn: "2026-12-08" },
    ],
    steps: ["Sign in at cloud.cerebras.ai and add a payment method.", "Set a spending limit.", "Open API Keys, create a key and paste it into Striker."],
    // Free Trial tier: 5 requests a minute (Limits by Tier); paid Developer tier allows far more.
    concurrency: 1,
    spacingMs: 12_000,
    jsonMode: true,
    ...UNMEASURED,
    checkedOn: "2026-12-08",
    verified: USER_CHECK,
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

/**
 * May this provider do this job? The Writer gets the user's profile, so a
 * provider that may train on free inputs needs the user's confirmed
 * opt-out first (§17.5). Readers and the Checker see only public pages.
 */
export function canDoJob(p: Pick<ProviderPreset, "writerNeedsTrainingOptOut">, job: AiJob, setup: { trainingOptOutConfirmed?: boolean }): boolean {
  return job !== "writer" || !p.writerNeedsTrainingOptOut || setup.trainingOptOutConfirmed === true;
}

export const FREE_PRESETS = AI_PRESETS.filter((p) => p.tier === "free");
export const PAID_PRESETS = AI_PRESETS.filter((p) => p.tier === "paid");
