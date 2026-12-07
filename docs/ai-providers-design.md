# AI providers: design

Status: **proposed 8 Dec 2026, design only, not built.** Planned before
M11 (roadmap). Questions in §9, build order in §10.

**Goal:** Striker never depends on one AI provider's free plan. If Gemini's
free tier shrinks, changes models or stops, Striker keeps drafting:
- first with fewer AI calls;
- then with another cloud provider;
- then on the device;
- and always with the template.

## 0. Gemini model IDs today (checked 8 Dec 2026)

- **How Striker picks a model** (`utils/gemini.ts`): it doesn't hard-code
  one. It lists the models the key can use (a call that costs no quota) and
  picks the newest stable `gemini-X.Y-flash` for resume reading and
  drafting, and the newest stable `gemini-X.Y-flash-lite` for research.
  Preview and experimental models are skipped. So when Google adds a newer
  stable Flash, Striker uses it without a code change.
- **The one fixed ID is the fallback,** used only when the model list
  can't be read: `FALLBACK_GEMINI_MODEL = "models/gemini-2.5-flash"`.
  Google shut gemini-2.5-flash down on 1 Dec 2026; since then the endpoint
  routes such calls to **gemini-3.5-flash-lite**, which Google names as
  the replacement ([Gemini deprecations](https://aistudio.google.com/docs/deprecations),
  [release notes](https://ai.google.dev/gemini-api/docs/changelog)). The
  calls still work, but they get a lighter model than intended, silently.
- **What to switch to:**
  - Set the fallback to **`models/gemini-3.5-flash-lite`**, the official
    replacement, so the fallback says what actually runs.
  - Optionally add a newer Flash (third-party write-ups name
    **gemini-3.8-flash** for more quality; not confirmed on Google's own
    page, so check the key's model list first).
  - The normal path, the model list, already picks the newest stable Flash
    your key offers.
  - It's a one-line change; it is built with the provider work (§10 step
    1), or sooner if you want it now (Q1).
- **Free-tier limits** of the 3.x models weren't confirmed in this check.
  Striker already learns the real daily limit from errors (the "learned
  limit" in Settings).

## 1. Four layers

| Layer | What it is | Works when |
| --- | --- | --- |
| 1. Fewer AI calls | Code does the reading, page finding and fact extraction; one AI job per company | always (it lowers what every provider needs) |
| 2. Cloud providers | Gemini plus any OpenAI-compatible endpoint, in a fallback chain | at least one provider has quota left |
| 3. On device | Chrome's built-in model (Gemini Nano), maybe WebLLM later | the computer is strong enough |
| 4. Template | The user's own template (FR30) | always |

**The same quality checks apply to every layer and provider:**
- quote-checking of facts against the fetched page text (NFR01);
- the link limits;
- the opt-out line;
- placeholder checks;
- "Must fix" flags;
- review and approval.

A provider never skips a check, and a weaker model just fails more checks,
which then fall back (§3.4).

## 2. Layer 1: fewer AI calls

**What already runs without AI:**
- reading websites (`utils/siteReader.ts`);
- finding the About, careers and news pages (`utils/researchPages.ts`);
- finding company websites (M5.1).

**What uses AI today:**
- research summaries: 4 companies per request (`RESEARCH_PER_REQUEST`);
- drafting: 5 contacts per request (`DRAFT_CONTACTS_PER_REQUEST`);
- profile extraction from the resume: once.

**Proposal:**
1. **Facts by code.** Code pulls candidate facts from the fetched pages:
   - sentences from About, product, news and careers pages that name a
     product, a number, a date, a location, a hire or a launch;
   - headings and list items;
   - the page's own description;
   - each with its exact source text and URL, as numbered snippets.

   Boilerplate (cookie banners, navigation, legal text) is dropped by the
   existing reader.
2. **One AI job per company:** a single prompt gets the company's snippets
   and the user's confirmed profile. It returns:
   - the ids of 1–3 snippets worth mentioning (the facts check: the AI
     picks, code verifies, and since snippets are verbatim the quote
     check stays exact);
   - one personal line per company that uses only those snippets.

   Contacts at the same company share it. The greeting, name and the rest
   of the email come from the template (FR30), with no AI. Research and
   drafting become one job instead of two.
3. **Batching where it helps:** providers limited by **requests** per day
   (Gemini, OpenRouter's free models) get several companies per request
   (up to 4, as now). Providers limited by **tokens** (Groq) gain nothing
   from batching, so they get one company per request, which also fails
   smaller.
4. **Keep quote-checking:**
   - A line that states anything not in its chosen snippets fails the
     check, and the existing "Not found in the research" flag shows.
   - A failed check retries once on the same provider, then moves to the
     next one in the chain.

**Size of one company job** (estimate, to be measured in §10 step 2):
- about 1,200 input tokens (snippets ~700, profile ~300, instructions
  ~200);
- about 150 output tokens;
- so ~1,350 tokens per company.

**Companies a day each free plan covers** (estimates from the published
limits, checked 8 Dec 2026; Striker's sending maximum is 70 emails a day,
so ~70 companies a day is the most anyone needs):

| Provider (free plan) | Limit that binds | Companies a day (estimate) |
| --- | --- | --- |
| Gemini (free tier) | requests/day (Striker's learned default is ~20; Google's 3.x numbers not confirmed) | ~80 at 4 per request; more if the key allows more requests |
| Groq (free) | 1,000 requests and ~200K tokens a day per model, 8K tokens a minute | ~140 (tokens), at about 5 a minute |
| OpenRouter free models | 50 requests a day (1,000 after buying $10 of credit); failed calls count | ~200 at 4 per request (1,000+ with credit) |
| Cerebras | no lasting free tier: a $5 / 30-day trial with a card (Oct 2026) | trial only |
| Mistral | free API access unclear; reports say billing is needed | treat as paid |
| OpenAI, Anthropic | paid only | no daily limit beyond the user's budget |
| Chrome built-in (Gemini Nano) | none (local) | unlimited, slower |
| Template | none | unlimited |

Sources:
- [Groq limits via ActivePieces](https://activepieces.com/blog/groq-rate-limits-current-numbers-and-how-to-fix-429);
- [OpenRouter limits](https://openrouter.ai/docs/limits) and [FAQ](https://openrouter.ai/docs/faq);
- [free API comparisons](https://openrouter.ai/blog/tutorials/free-llm-apis-compared/), [2026 tiers index](https://iadecider.com/articles/free-ai-api-tiers-index-2026).

The exact numbers go in the provider data file (§6) with a "checked on"
date, because they change often.

## 3. Layer 2: cloud providers

### 3.1 One interface

```ts
interface AiProvider {
  id: string;                       // "gemini", "groq", "openrouter", "custom-1" …
  kind: "gemini" | "openai-compatible" | "anthropic" | "on-device";
  label: string;                    // shown in Settings and on drafts
  baseUrl?: string;                 // OpenAI-compatible: e.g. https://api.groq.com/openai/v1
  model: string;                    // chosen in Settings, preset default
  generate(req: AiRequest): Promise<AiResult>;  // JSON out, same as generateJson today
  test(): Promise<TestResult>;      // "Test connection"
}
```

- **Gemini:** today's code (`utils/gemini.ts`) behind the interface.
- **OpenAI-compatible:** `POST {baseUrl}/chat/completions` with `Authorization:
  Bearer <key>`, `response_format: {type: "json_object"}` where supported,
  else JSON parsed from the text. This one adapter covers:
  - Groq, OpenRouter, Mistral, Cerebras and OpenAI;
  - local servers such as Ollama or LM Studio (Q5).
- **Anthropic (optional, paid):** the Messages API with the
  `anthropic-dangerous-direct-browser-access` header, which lets an
  extension holding the user's own key call it directly
  ([Willison](https://simonwillison.net/2024/Aug/23/anthropic-dangerous-direct-browser-access)).
- **Presets** fill in the base URL, a default model and the key page link:
  - Gemini, Groq, OpenRouter (free models and paid);
  - Mistral, Cerebras (both marked "trial or paid");
  - OpenAI and Anthropic (paid);
  - "Other (OpenAI-compatible)": base URL, key and model typed by the user.
- **Keys** stay in `chrome.storage.local` only, as the Gemini key does
  now. They are never sent anywhere but that provider's own endpoint, never
  logged, and removed by "Delete all data".

### 3.2 Sign in with OpenRouter (no key pasting)

- OpenRouter offers OAuth with PKCE that returns a user-controlled API key
  to the app, with no backend needed ([OpenRouter OAuth](https://openrouter.ai/docs/oauth)).
- **Flow:**
  1. Striker creates a code verifier and its challenge.
  2. It opens `openrouter.ai/auth?callback_url=…&code_challenge=…`.
  3. The user approves.
  4. OpenRouter redirects with a `code`, and Striker exchanges it, with
     the verifier, at `POST /api/v1/auth/keys`.
  5. The key is stored like any other.
- **The redirect:** the clean way is `chrome.identity.launchWebAuthFlow`
  with the extension's `https://<id>.chromiumapp.org/` callback. That needs
  the **`identity` permission**, asked as an *optional* permission when the
  user clicks "Sign in with OpenRouter", not at install. Whether
  OpenRouter accepts that callback URL is spike S2.
- "Sign out" deletes the key here. The user can revoke it on OpenRouter.

### 3.3 Fallback chain

- **Settings → AI:** an ordered list of the providers the user set up, with
  drag or ↑/↓, plus "Use recommended" (§5). Template is always last and
  can't be removed. On-device sits wherever the user puts it.
- **Moving to the next provider:** on
  - quota or rate limits (HTTP 429, "quota", "daily limit");
  - timeouts;
  - server errors (5xx);
  - a model that's gone (404 or "model not found");
  - an answer that fails the checks twice.

  The current company moves automatically; the rest of the batch keeps
  the new provider until the old one's limit resets.
- **Invalid key (401/403):** the chain also moves on, and Settings shows
  "Check this key" on that provider. Striker never retries a bad key in a
  loop.
- **Each draft shows who wrote it:** a small chip on the draft ("Written by
  Groq · gpt-oss-120b", "On device", "Template"), stored with the draft. On
  Review the user can filter by it.

### 3.4 Quotas learned per provider

- Striker already learns Gemini's real daily limit from errors (the
  "learned limit"). That becomes per provider: the requests and tokens
  accepted before the first quota error each day, plus the reset time when
  the provider says it (`Retry-After`, `x-ratelimit-reset-*`).
- **Before a run,** the estimate says how the companies will be shared:
  "about 40 on Gemini, 30 on Groq, the rest from your template".

### 3.5 "Test connection"

Each provider card has **Test connection**. It runs one tiny request and
reports in plain words:
- Connected · model · how long it took;
- Key not accepted;
- No access to this model;
- Limit reached, resets at …;
- Couldn't reach …;
- This site blocked the browser's request (CORS). That one is mostly for
  "Other" endpoints, which then ask for site access (§8).

## 4. Layer 3: on-device backup

| | Chrome built-in Prompt API (Gemini Nano) | WebLLM (WebGPU) |
| --- | --- | --- |
| Availability | Built into Chrome. For extensions since Chrome 138; Windows, macOS, Linux, Chromebook Plus ([Prompt API](https://developer.chrome.com/docs/ai/prompt-api), [for extensions](https://developer.chrome.com/docs/extensions/ai/prompt-api)) | Any Chrome with WebGPU |
| Hardware | GPU with more than 4 GB VRAM, **or** 16 GB RAM and 4+ cores (CPU mode); **22 GB free disk** for the model; first download on an unmetered connection | A 3B model at 4-bit: about 1.3 GB download and roughly 2–2.5 GB GPU memory; 1B models under 1 GB ([WebGPU guide](https://pinggy.io/blog/run_llm_in_browser_webgpu/)) |
| Download | Chrome fetches the model once, shared by all sites and extensions | Striker would download the model itself (1–2 GB) |
| Quality | Small model, fine for one short line from given snippets; weak at choosing facts carefully | 1–3B open models: similar; better models need more memory |
| Speed | A few seconds per company on a good laptop | ~90 tokens/s for a 3B model on an M3 laptop, slower elsewhere |
| Store risk | none: a built-in API | WebLLM loads its model library (WebAssembly) and weights from outside by default. The library must be bundled to respect the Web Store's remote-code ban; weights are data |
| Privacy | Nothing leaves the computer | Nothing leaves the computer |

**Proposal:**
- Offer **Chrome's built-in model** as the on-device option: no download
  by Striker, no new permission, and Striker shows "Not available on this
  computer" with the reason when the hardware doesn't qualify.
- It writes the personal line only, from snippets code already chose (a
  simpler job than the cloud one), and the same checks apply.
- **Skip WebLLM for now:** big downloads, GPU memory, the bundling work for
  the store, and no clear quality gain. Revisit if Chrome's model
  disappoints in the 5-company test.

## 5. Helping users choose

- **"Use recommended"** sets the chain to:
  1. Gemini, if the key works;
  2. Groq (free, OpenAI-compatible, the most companies a day);
  3. OpenRouter free models (if signed in);
  4. Chrome's built-in model, if the computer qualifies;
  5. Template.

  It explains each step in one line and adds only providers the user has
  connected. The others show as "Add Groq (free, 2 min)".
- **A short card per provider** shows:
  - cost and the free limit in **companies a day** (from §2);
  - quality: a score from our own test of the same 5 companies (§10 step
    2: quote-check pass rate, invented claims, length, a 1–5 read by you);
  - speed: seconds per company in that test;
  - privacy: whether the free plan may use inputs for training or human
    review (Gemini's free tier may; the card says so plainly, as the
    Settings notice does today);
  - whether a card or phone number is needed;
  - 3–4 steps to get a key, with a direct link;
  - "**checked on <date>**", linking to the official pricing or limits
    page.

## 6. Provider data in one file

- **One file,** `shared/aiProviders.ts` (typed data, no logic):

  ```ts
  { id: "groq", label: "Groq", kind: "openai-compatible",
    baseUrl: "https://api.groq.com/openai/v1", defaultModel: "…",
    keyUrl: "https://console.groq.com/keys", pricingUrl: "…",
    free: { requestsPerDay: 1000, tokensPerDay: 200000, cardNeeded: false },
    trainsOnFreeInputs: false, companiesPerDay: 140,
    quality: { score: null, testedOn: null }, steps: ["…"], checkedOn: "2026-12-08" }
  ```

- Updating it is one edit plus a test. That test checks every entry has a
  `checkedOn` date and https URLs. A note in CLAUDE.md says to re-check
  entries older than 90 days before a release.

## 7. Considered and skipped: Puter.js

- Puter.js lets an app call many AI models with no API key: each user signs
  in to a Puter account and Puter bills them ([Puter user-pays model](https://docs.puter.com/user-pays-model/)).
- **Skipped because:**
  - every request goes through Puter's servers, a third party between the
    user and the AI, which breaks Striker's "no middleman" privacy
    promise;
  - it needs a separate Puter account and balance;
  - the library is loaded from Puter's site, which the Web Store's
    remote-code rule forbids in an extension;
  - limits and model availability are Puter's to change.

## 8. Permissions

- **None at install change.** Today: `storage`, `sidePanel`, and per-site
  optional host access.
- **New optional permissions,** each asked only when the user chooses the
  feature:
  - `identity`: for "Sign in with OpenRouter" (if S2 confirms the
    chromiumapp.org callback).
  - Host access for an "Other" endpoint that doesn't allow browser
    requests (CORS). It's asked per origin, through the existing
    `optional_host_permissions: https://*/*`, so no manifest change for
    https.
  - **New manifest entries for local servers** (Ollama, LM Studio, only if
    Q5 is yes): `optional_host_permissions` gains `http://localhost/*` and
    `http://127.0.0.1/*`.
- **Expected to work without any host permission** because they answer
  browser requests (CORS):
  - Gemini (works today);
  - OpenRouter, Anthropic (with the header);
  - Groq and OpenAI: confirmed by spike S1; if not, per-origin access is
    asked at Test connection.
- **Chrome's built-in model** needs no permission.

## 9. Questions for you

1. **Gemini fallback ID:** switch `FALLBACK_GEMINI_MODEL` to
   `gemini-3.5-flash-lite` now (one-line change), or with the provider
   work?
2. **One AI job per company** (research and drafting merged; the rest of
   each email from your template): OK? Drafts become more alike across
   contacts at the same company, but stay personal per company.
3. **Sign in with OpenRouter** needs the optional `identity` permission
   (asked when you click it). OK?
4. **Paid providers** (OpenAI, Anthropic): offer them as presets, or leave
   them to "Other (OpenAI-compatible)" only?
5. **Local servers** (Ollama, LM Studio on your own computer): add the two
   optional `localhost` host permissions?
6. **WebLLM:** skip for now, as proposed?
7. **The 5-company quality test:** pick 5 real companies you're happy to
   use as the fixed test set, or should I choose 5 well-known public
   ones?

## 10. Build order

1. **Provider interface + Gemini behind it**, with the fallback ID fix.
   No behaviour change; tests prove it.
2. **Layer 1:** code facts (snippets) and the one-job-per-company prompt;
   measure tokens per company and quote-check pass rates on the 5-company
   set. Gemini only.
3. **OpenAI-compatible adapter**, presets, Test connection, the chain with
   automatic fallback, the "written by" chip, per-provider learned limits.
   Spike S1 (CORS for Groq and OpenAI).
4. **Provider cards and "Use recommended"** from `shared/aiProviders.ts`;
   run the 5-company test per provider and fill in quality and speed.
5. **Sign in with OpenRouter** (spike S2 first: the identity callback).
6. **Chrome's built-in model** as the on-device step, with the hardware
   check and plain "not available" reasons.
7. Anthropic preset and local servers, if Q4 and Q5 say so.
