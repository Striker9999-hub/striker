# AI providers: design

Status: **decided 8 Dec 2026; being built now, before M8** (changed 8 Dec
2026: "Build AI providers now, before M8"). The research design is in
§12 (Readers, Checker, Writer and depth levels), speed in §13, choosing and
transparency in §14, the test set in §15, provider resilience in §16,
verified free providers in §17 (which overrides earlier mentions of an
"Other" endpoint: there is none). Decisions are in §9, the build
order in §10, the Connect AI screen in §11.

**Priority (decided 8 Dec 2026):** research depth first, speed second.
Speed may never skip a quality step: every fact is quote-checked by code at
every depth, and a job that runs out of time moves to another provider
instead of being dropped.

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
- **Switched (8 Dec 2026, Q1 = yes):** the fallback is now
  **`models/gemini-3.5-flash-lite`**. It's Google's named replacement and
  is on the free tier, so it's known to exist. A newer Flash was not used
  as the fallback because its ID is only confirmed by third-party pages,
  and a wrong fixed ID would fail outright.
- **The primary model is current.** The model list picks the newest stable
  Flash the key offers. Google's Dec 2026 list, per the pricing guides
  below, includes 3.8 Flash and 3.6 Flash (stable), 3 Flash Preview,
  3.5 and 3.1 Flash-Lite, and Gemini 4 Hydrogen. With that list, Striker
  uses:
  - **gemini-3.8-flash** for drafting and resume reading;
  - **gemini-3.5-flash-lite** for research.

  Previews, `-latest` aliases and the differently named Gemini 4 models are
  skipped. A test pins this with today's names.
- **Keys:** AI Studio has issued `AQ.` "auth" keys by default since about
  May 2026, as well as the older `AIza` keys. Striker's format check and
  header already accept both.
- **Free-tier limits** of the 3.x models weren't confirmed on Google's own
  pages in this check. Striker already learns the real daily limit from
  errors (the "learned limit" in Settings).
- Sources: [Gemini API pricing guide, Dec 2026](https://costgoat.com/pricing/gemini-api);
  [free-tier overview](https://agentdeals.dev/vendor/google-gemini-api);
  [the `AQ.` key format](https://dev.to/fujikophd/gemini-api-keys-starting-with-aq-are-not-broken-ai-studios-new-key-format-explained-5blg).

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
   - **Exception:** "Full AI draft" (Q2) writes the whole email by AI for
     a contact you mark top priority. It uses more requests and is marked
     on the draft.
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

**Size of one company job** (estimate, to be measured with the §10 step 2 bench):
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
  - local servers such as Ollama or LM Studio, later (Q5: not now).
- **Anthropic (optional, paid):** the Messages API with the
  `anthropic-dangerous-direct-browser-access` header, which lets an
  extension holding the user's own key call it directly
  ([Willison](https://simonwillison.net/2024/Aug/23/anthropic-dangerous-direct-browser-access)).
- **Presets** fill in the base URL, a default model and the key page link:
  - Gemini, Groq, OpenRouter (free models and paid);
  - Mistral, Cerebras (both marked "trial or paid");
  - OpenAI and Anthropic (paid);
  - ~~"Other (OpenAI-compatible)"~~ **removed (§17): no free-form base
    URLs.**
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
- **WebLLM is skipped (decided, Q6):** big downloads, GPU memory, the
  bundling work for the store, and no clear quality gain. It's a later
  option only if Chrome's model disappoints on the test bench.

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
  - **Local servers** (Ollama, LM Studio): not now (Q5). A later option
    would add `http://localhost/*` and `http://127.0.0.1/*` to
    `optional_host_permissions`.
- **Expected to work without any host permission** because they answer
  browser requests (CORS):
  - Gemini (works today);
  - OpenRouter, Anthropic (with the header);
  - Groq and OpenAI: confirmed by spike S1; if not, per-origin access is
    asked at Test connection.
- **Chrome's built-in model** needs no permission.

## 9. Decisions (answered 8 Dec 2026)

1. **Gemini fallback ID:** switched now to `gemini-3.5-flash-lite` (§0).
2. **One AI step per company: yes** (§2), **superseded 8 Dec 2026 by the
   job design in §12:** research is split into Readers, a Checker and a
   Writer, possibly on different providers, so depth comes first. Only the
   Writer gets the user's profile. The rest of each email still comes from
   the template.
   - **Plus an optional "Full AI draft" per contact**, for top-priority
     targets. The whole email is written by AI for that one person, as
     drafting does today.
   - It's off by default and turned on per contact (Review or Contacts).
   - It costs about one extra request per contact. The estimate before a
     run says so, and the draft carries a "Full AI draft" chip next to
     "Written by …".
   - The same checks apply.
3. **`identity` permission for Sign in with OpenRouter: yes,** asked only
   when the user clicks Sign in (§3.2, §8).
4. **Paid AIs (OpenAI, Anthropic) as ready-made choices, marked "Paid":
   yes** (§3.1, §11.5).
5. **Ollama / LM Studio: not now.** A later option. The `localhost`
   host permissions are not added (§8).
6. **Skip WebLLM: yes.** Chrome's built-in model is the on-device option
   (§4).
7. **Test set:** 3 well-known public companies plus 2 small startups from
   the user's shortlist. Drafting only: nothing is queued or sent.
   - The startups' names are kept out of this public repository, in a
     local gitignored file (`tests/fixtures/ai-test-set.local.json`, built
     with step 2).
   - The 3 public companies are chosen when that step is built.
8. **"Paste from clipboard": dropped.** Ctrl+V into the key box is enough,
   so no clipboard permission and no spike S3 (§11.3).

## 10. Build order (now, before M8; decided 8 Dec 2026)

Each step ships on its own with passing checks, is committed and pushed,
and none changes the sender.

0. **Done:** the Gemini fallback model (§0).
1. **Done (8 Dec 2026): groundwork** (§3.1, §6, §16): the provider interface and its adapters
   (Gemini, OpenAI-compatible, Anthropic), the provider data file
   `shared/aiProviders.ts` with "checked on" dates (and the 90-day
   warning), the provider store in `chrome.storage.local` (removed by
   "Delete all data"), the error classes with their actions and messages,
   and per-provider health (disabled, held until tomorrow, backoff). A
   test per error type. No behaviour change yet.
2. **Done (8 Dec 2026): test set** (§15): the 3 public companies, the local shortlist file,
   and a bench that compares providers and depth levels on confirmed
   facts, invented facts, a quality rating and time. It never queues or
   sends.
3. **Done (8 Dec 2026): providers and fallback** (§3.3): jobs run on an ordered provider list;
   on a limit, timeout, server error, missing model or bad key the job
   moves to the next provider; finished jobs are never redone; a retired
   model is replaced by the closest current one and the change is shown;
   when every provider fails, the template is used and the run says so.
   Settings gets an "AI providers" section (preset, key, model, Test
   connection, status dot, spending-limit reminder for paid providers).
4. **Jobs and depth** (§12): Readers per page in parallel, the Checker on a
   different provider, the Writer; Deep (default), Standard and Quick;
   more pages read automatically when too few facts are confirmed.
5. **Speed** (§13): 3–5 companies at once spread across providers within
   their rate limits, drafts appearing as companies finish, per-call
   timeouts handing the job over, research reused for 30 days.
6. **Choosing and transparency** (§14): "Use recommended", per-job
   providers in Settings, provider cards; each draft shows who did which
   job and how long research took; the estimate shows calls per provider
   and the expected time. Plus the daily health check and the quality
   monitor (§16.3, §16.4).
7. **"Full AI draft" per contact** (Q2).
8. **Connect AI screen** (§11), shared by Settings and the M11 wizard.
9. **Sign in with OpenRouter** (§3.2, Q3), after spike S2.
10. **Chrome's built-in model** (§4, Q6).

**Later, not planned:** local servers (Ollama, LM Studio, Q5); WebLLM
(Q6).

**Dependencies:**
- The M11 wizard uses the screen from step 8. If the wizard comes first,
  its AI step keeps today's Gemini key box until step 8 lands.

## 11. The "Connect AI" screen

One screen for connecting any AI. It's used in **Settings → AI** and as
the AI step of the M11 setup wizard (`docs/m11-polish-design.md` §2, step
5); both render the same component. It can always be skipped: the template
works with no AI.

### 11.1 Layout

Following `docs/design-system.md`:
- **Title:** "Connect AI".
- **Hint:** "Choose one. You can add more later."
- **Three big option cards**, then a quiet link, **"I have a key"**.

The first card is the primary action (one per screen). Each card shows:
- one line of what it is;
- the cost ("Free" / "Free, limited" / "Paid");
- the privacy line from the provider card (§5);
- one button.

| Card | Button | One line |
| --- | --- | --- |
| **Sign in with OpenRouter** (primary) | Sign in | "One click. Free models included; no key to copy." |
| **Get a Gemini key** | Get a key | "Free from Google. Takes about a minute." |
| **Use AI on this computer** | Use it | "No key, nothing leaves your computer. Slower." Shown only when supported (§11.4). |

When a provider connects, its card turns into a status card: "Connected ·
model · Test again · Disconnect". The screen then offers **Continue** (in
the wizard) or adds the provider to the fallback chain (in Settings, §3.3).

### 11.2 Sign in with OpenRouter (primary)

- One click: OAuth with PKCE, as in §3.2. The browser opens OpenRouter's
  consent page, and the key comes back to Striker with no copying.
- **Asks first:** the optional `identity` permission, at that click
  (Q3 below).
- **Spike S2 still decides the redirect.** If OpenRouter doesn't accept
  the `chromiumapp.org` callback, the fallback is OpenRouter's own key
  page plus the paste flow of §11.3.
- **After sign-in:** Test connection runs at once, and the card says which
  free model will be used.

### 11.3 Get a Gemini key

1. **Get a key** opens `https://aistudio.google.com/apikey` in a new tab.
   Three screenshots show Create API key → choose the default project →
   Copy.
2. Back on the Striker tab, the card shows a key box, focused, with the
   hint "Paste your key (Ctrl+V)". Striker never reads the clipboard
   itself (Q8), so it needs no clipboard permission.
3. **Format check** (`geminiKeyWarning`, already built). It accepts
   `AIza…` (39 characters) and `AQ.…` keys and flags:
   - spaces;
   - odd characters;
   - wrong length;
   - text that doesn't look like a key.

   A warning never blocks saving.
4. **Test:** one tiny request (the existing Test key) before saving, with
   the existing plain messages. Then the free-tier privacy notice, shown
   once, with "I understand".

**Why Striker doesn't create the Gemini key automatically:** it would be
possible in principle, but:
- **Broad Google sign-in.** Striker would need Google OAuth with Cloud
  scopes (create a project, turn on the Gemini API, create a key, or since
  2026 a service account for an auth key). Those are sensitive scopes:
  Google's app verification and possibly a security assessment, plus the
  `identity` permission and a Google OAuth client registered to Striker.
- **Too much power.** That access would let Striker change the user's
  Google Cloud projects. That's far more than one key needs, against the
  least-permission promise (NFR12) and the Web Store's
  minimum-permissions rule (NFR18).
- **Terms.** The user still has to accept Google's Gemini API terms
  themselves in AI Studio the first time, so it wouldn't save the visit.
- **Fragile.** Google changed key types this year (`AIza` → `AQ.`
  auth keys); an automatic flow would break whenever the console changes,
  while "open the page, copy, paste" keeps working.

So Striker opens the right page, the user pastes the key, and Striker
checks the format and tests it. That's about a minute, with no new access
to the user's Google account.

### 11.4 Use AI on this computer

- Chrome's built-in model (§4). The card appears only if Chrome has the
  Prompt API (`LanguageModel` exists) and `availability()` isn't
  `"unavailable"`.
  - **`"downloadable"`:** the button says "Download (about 22 GB free
    space needed; Chrome downloads it once)", and the download starts only
    on that click.
  - **`"downloading"`:** progress is shown.
  - **`"available"`:** "Ready".
- **Not supported:** the card isn't shown in the wizard. In Settings it
  shows greyed out with the plain reason ("This computer doesn't meet
  Chrome's requirements for on-device AI"), so people know it exists.
- No key and no permission. The card says it's slower and best at short
  lines, and is used as a backup in the chain.

### 11.5 "I have a key"

- A link under the cards opens a small form:
  - **Provider:** a verified free provider, or a paid one from the
    separate Paid section (§17); no "Other" and no base URL box;
  - **Key**;
  - a **Model** choice from the preset's list.
- **Test** runs §3.5's Test connection and answers in plain words
  (connected · model · time, key not accepted, no access to this model,
  limit reached, couldn't reach, blocked by the site).
- **Save** is enabled after a successful test, or after "Save anyway" once
  a test failed for a network reason.
- Each preset links to its key page and says "Paid" where it is. Keys stay
  in `chrome.storage.local` like the Gemini key (§3.1).

### 11.6 In the M11 wizard

- Wizard step 5 ("AI key") becomes **Connect AI**, using this component.
- It stays skippable (M11 decision 4): "Skip: use my template for now".
- **The step's check:** at least one provider passed Test, or the user
  skipped.
- The privacy notice of whichever provider was chosen shows before
  Continue.

### 11.7 Build

This is §10 step 7 (the Gemini card and "I have a key"). OpenRouter's
card comes with step 8 and the on-device card with step 9.

## 12. Research jobs: Readers, Checker, Writer (decided 8 Dec 2026)

Page fetching stays in normal code (`utils/siteReader.ts`): only the
company's own site and public pages it links to; never LinkedIn or other
login-walled sites. AI only reads text code already fetched.

### 12.1 Jobs

| Job | Input | Output | Gets the profile? |
| --- | --- | --- | --- |
| **Reader** | one page's text (contacts' names and emails already replaced by `[contact]`) | facts, each with an exact quote and the page URL | no |
| **Checker** | the facts that passed code checks, each with its quote | per fact: `supported` / `not_supported` / `partly` | no |
| **Writer** | the checked facts of one company, the contact's role, the user's confirmed profile and preferences | the personal line (or the whole email for a Full AI draft, step 7) | **yes, only this job** |

- **Code checks always run, at every depth** (they are free and fast): the
  quote must exist on the page it names (normalised match), numbers and
  distinctive terms in a fact must be in its quote, duplicates go, at most
  12 facts per company. That's today's `checkFacts`, unchanged.
- **The Checker adds an AI read** of each surviving fact against its quote,
  by **a different provider than the Readers** (a second opinion is worth
  little from the same model). `not_supported` drops the fact;
  `partly` keeps it as "inferred" with the Checker's reason. If no other
  provider is available, the Checker runs on the same provider with a
  stricter prompt, and the research record says so.
- **The Writer** uses only facts that passed both checks. Its line is
  checked as today (`checkLine`: no terms beyond the fact, no links, no
  invented hiring).

### 12.2 Depth levels

| Depth | Readers | Checker | Writer |
| --- | --- | --- | --- |
| **Deep (default)** | 3 or more pages, in parallel: About, news/blog, product or careers (the homepage when one is missing) | yes | yes |
| **Standard** | 1–2 pages (About, then product or news) | no (code checks only) | yes |
| **Quick** | one call reads all pages together (today's research prompt) | no (code checks only) | same provider, next call |

- **Read more automatically:** when a company ends with fewer than 2
  confirmed facts about product, technology or engineering (the "Ready"
  rule), Readers run on the pages read but not yet used, in the depth's
  order, until it's Ready or no pages are left. That happens at every
  depth. Each extra page is one Reader call (plus Checker at Deep).
- The depth is a setting (Settings → AI → Research depth), saved with each
  company's research, so a later run knows what was done.

### 12.3 What's saved

`CompanyResearch` gains a `run` record: depth, pages read by Readers,
`jobs: [{ job, provider, model, ms, result }]`, Checker verdict counts and
the total research time. No page text and no AI reply text is saved, as
today.

## 13. Speed (decided 8 Dec 2026)

- **Readers of one company run in parallel.**
- **3–5 companies at once,** spread across providers. Each provider has a
  concurrency and spacing limit from its data entry (Gemini free: 1 at a
  time, 12 s apart as today; Groq: 3 at a time; paid: 5), so parallel work
  never trips per-minute limits on purpose.
- **Drafts appear as companies finish:** on the Prepare step a company's
  Writer starts as soon as its research is saved; the user sees drafts
  arrive while other companies are still being read.
- **Per-call timeouts** (Reader 45 s, Checker 30 s, Writer 45 s, Quick
  90 s plus 20 s per page) hand the job to the next provider instead of
  waiting.
- **Research is reused for 30 days** per company (`STALE_DAYS`, as today);
  re-researching is a choice on the Prepare step.
- **Finished jobs aren't redone:** a company whose Readers finished but
  whose Checker failed resumes at the Checker on the next provider.

## 14. Choosing and transparency (decided 8 Dec 2026)

- **"Use recommended"** assigns a provider list to each job (Reader,
  Checker, Writer) from the test set's results (§15) among the providers
  the user connected: the most accurate for the Checker and the Writer,
  the fastest accurate one for Readers, and a different provider for the
  Checker than for the Readers.
- **Advanced:** Settings → AI → "Choose per job" shows one ordered list per
  job.
- **Provider cards** (Settings): cost, free limit, quality and speed from
  the test set, privacy (may the free plan use inputs?), card needed, how
  to get a key (steps and link), and "checked on" with the date.
- **On each draft:** "Research: Reader Groq ×3 · Checker Gemini · Writer
  Gemini · 24 s". Template drafts without a line say so.
- **Before a run:** "About 18 calls: Groq 12, Gemini 6 · about 3 minutes".

## 15. Test set (decided 8 Dec 2026)

- **Companies:** 3 public companies in the repository
  (`tests/fixtures/ai-test-set.json`) plus 2 from the user's shortlist in
  the gitignored `tests/fixtures/ai-test-set.local.json` (name and domain;
  never committed).
- **Bench** (`npm run bench:ai`): for each company, each connected
  provider and each depth, it reads the site once (cached for the bench
  run), runs the jobs, and records:
  - **confirmed facts** (passed code checks and the Checker);
  - **invented facts** (dropped by code checks or rejected by the
    Checker), per provider;
  - **time** per job and per company;
  - a **quality rating** column (1–5) the user fills in after reading the
    lines, in `bench-results.local.json`.
- Keys come from `.env.test` (`STRIKER_AI_<PROVIDER>_KEY`), never printed.
  It never queues or sends anything and never uses the user's real
  profile: the Writer gets a fixed sample profile.
- The results feed `quality` and `speed` in `shared/aiProviders.ts`, which
  "Use recommended" reads.
- Built (step 2): `bench/ai.bench-ai.ts`, how-to in `bench/README.md`.
  Until the jobs exist (step 4) it measures the Quick depth (one provider
  reads, then writes); step 4 adds the Checker and the depth levels.

## 16. Provider resilience (decided 8 Dec 2026)

### 16.1 Error classes

Every adapter maps a failure to one class. Each class has one action and
one plain message, with a fix button where one helps.

| Class | Typical signal | Action | Message (example) | Fix button |
| --- | --- | --- | --- | --- |
| `bad_key` | 401, 403, Google `API_KEY_INVALID` | **Disable** the provider, notify, next provider | "Groq didn't accept your key (it may have expired). Groq is turned off until you fix it." | **Check key** (Settings card) |
| `quota_today` | 429 naming a daily limit, or a 429 after the per-minute retry | **Hold until tomorrow** (the provider's reset time when it says, else midnight UTC), next provider | "Gemini's free limit for today is used up. Back tomorrow; other providers take over." | – |
| `rate_limited` | 429 per minute | wait the `Retry-After` (at most 60 s) once, then treat as `quota_today` for this run | – | – |
| `payment` | 402, "insufficient credits", "billing", "free tier ended" | **Disable**, notify, next provider | "OpenRouter needs credit now (its free plan ended or ran out). Turned off until you add credit." | **Open billing** (provider page) |
| `model_gone` | 404, "model not found", "decommissioned" | **List the provider's models, switch to the closest current one** (same family, newest stable), retry once, notify | "Groq retired llama-x; Striker switched to llama-y." | **Choose model** |
| `outage` | 5xx | **Back off** (1, 5, 15, 60 minutes), next provider meanwhile | "Mistral is having problems; trying again in 5 minutes." | – |
| `timeout` | no answer within the job's time | back off like `outage`, next provider | "Gemini was slow; another provider took this job." | – |
| `blocked` | fetch fails but the host answers a no-cors probe (CORS, an ad blocker) | next provider; for "Other" endpoints offer site access | "The browser blocked replies from api.example.com." | **Allow access** (per-origin, from the click) |
| `offline` | fetch and the probe both fail | stop the run's AI part (every provider is affected) | "You seem to be offline." | **Try again** |
| `unreadable` | not JSON, cut off, safety block, wrong shape | retry once on the same provider (smaller or stricter), then next provider | "Groq's answer couldn't be read; another provider took over." | – |

- **Never silently a different model:** a model switch is saved on the
  provider ("model changed from … to … on …"), shown once as a notice,
  and every job records the model it used, which the draft shows.
- **Disabled providers** stay in the list, greyed, with the reason and
  the fix button; re-enabling runs Test connection first.
- **Backoff** state is per provider, in `chrome.storage.local`, cleared on
  a success.

### 16.2 When everything fails

If no provider can do a job, the company's contacts get **template**
drafts (FR30) and the run says so ("AI wasn't available: 6 drafts use
your template"). **AI problems never stop sending:** the sender in the
Sheet has no AI in it, and drafting never blocks queueing already
approved emails.

### 16.3 Daily health check

- Once a day per enabled provider, when the user opens Striker (Home,
  Settings or the side panel; there is no background timer, so no
  `alarms` permission), Striker sends a tiny test call (Gemini: the free
  model list; others: one-token request or the model list).
- Shown as a dot: **green** (works), **amber** (held for today, backing
  off, or model changed), **red** (disabled: bad key, payment, or the
  check failed). Home shows a notice when any provider is red.

### 16.4 Quality monitor

- Per provider and job, Striker counts facts given and facts dropped by
  the code checks or rejected by the Checker, per day, for 30 days.
- **Warning** when the last 7 days' failure rate is at least 20 points
  higher than the 30-day rate and is over 30%, with at least 20 facts in
  the window: "Groq's facts fail the quote check much more often lately
  (45% this week, 12% before). Consider moving it down the list."

### 16.5 Presets and money

- All presets (base URL, models, links, limits, "checked on") live in
  `shared/aiProviders.ts`. When an entry is more than 90 days old,
  Settings shows "Details last checked over 90 days ago" on its card, and
  a unit test prints a warning (it doesn't fail) so the data gets
  refreshed before a release.
- **Never spend money silently:** a paid provider (OpenAI, Anthropic,
  paid OpenRouter models, Mistral, Cerebras after trial) shows "Set a
  spending limit at <provider> first" with a link, when added and on its
  card; Striker shows the paid calls a run will make in the estimate.

## 17. Verified free providers only (decided 8 Dec 2026)

### 17.1 What "verified" means

A provider is **verified** when all of these hold, and the entry records
**who checked it and when** (`verified: { by, on }`):

1. **Well-known company** with official API documentation.
2. **Official, documented free plan** (a page on the provider's own site
   that states it).
3. **Clear privacy / data-use policy**, linked and summarised on its card
   (whether free inputs may be used for training or human review).
4. **Works from the extension:** the API answers browser requests from an
   extension page (CORS) without a proxy, and the key format is checked.
5. **Passes our test set** (§15): no invented facts kept after the code
   checks, and confirmed facts on at least 3 of the 5 companies.

Until point 5 is measured the entry says "verified: pending test set" and
"Use recommended" still uses it, ranked after measured providers.

### 17.2 The lists

- **Free (the default; "Use recommended" uses only these):**
  - Google Gemini (free tier);
  - Groq;
  - Mistral (its free "Experiment" plan; see §17.5 for training);
  - Cloudflare Workers AI (added 8 Dec 2026, §17.7);
  - OpenRouter, **free models only, and only from approved labs**:
    Google, Meta, Mistral, Qwen, DeepSeek (the `:free` variants of their
    models; the random `openrouter/free` router is not used, because it
    may pick any lab);
  - Chrome's built-in AI (on device, step 10).
- **Paid (opt-in, a separate section in Settings, collapsed by default):**
  OpenAI, Anthropic, Gemini paid (the same Gemini API with billing on the
  key's project), Cerebras (moved here 8 Dec 2026, §17.5). Each shows **"Set a monthly spending limit at <provider>
  first"** with a link, when added and on its card, and the estimate
  counts paid calls separately.
- **No custom provider:** no "Other", no free-form base URL. Every base
  URL comes from the curated list.

### 17.3 "Check for new AI options"

- A button in Settings → AI fetches the curated list from the project's
  GitHub Pages site (`https://striker9999-hub.github.io/striker/ai-providers.json`,
  published from `docs/guide/ai-providers.json`). JSON data only, no
  code; it is validated against a fixed schema (ids, kinds, https base
  URLs on an allow-listed set of API hosts, model names, verification
  record), and any entry that fails validation or isn't marked
  `verified` is ignored.
- It only **offers** new providers or models: nothing changes until the
  user adds one. The bundled list (`shared/aiProviders.ts`) is the
  offline fallback and the starting point.
- Allowed API hosts are fixed in the code, so the remote list can never
  point the extension at an arbitrary server.

### 17.4 Checklist to verify and add a provider

1. **Docs:** find the official API docs and the OpenAI-compatible (or
   native) base URL on the provider's own site.
2. **Free plan:** find the official page stating the free plan and its
   limits; note requests/tokens per day and minute, and whether a card is
   needed.
3. **Privacy:** read the data-use policy; write the one-line summary for
   the card (training or human review on free inputs?) and link it.
4. **Extension test:** create a key, add the provider in a development
   build, run Test connection from Settings (checks CORS and the key
   format), and one research run.
5. **Test set:** run `npm run bench:ai` with the key in `.env.test`; the
   provider must keep no invented facts and confirm facts on ≥3 of 5
   companies. Record the pass rate and speed in the entry.
6. **Entry:** add it to `shared/aiProviders.ts` and
   `docs/guide/ai-providers.json` with `checkedOn`, `verified: { by, on }`,
   `sources` (a provider-page link and date for every limit, price and
   privacy line), any training opt-out steps,
   models, limits text, privacy line, key steps, concurrency and
   spacing; for OpenRouter models, only approved labs.
7. **Allow-list:** add the API host to the fixed host list in the code
   (a code change, reviewed like any other).
8. **Re-check** every 90 days (Settings flags stale entries; §16.5).

### 17.5 Corrections from the providers' own pages (8 Dec 2026, checked by the user)

Each preset now carries `sources`: every limit, price and privacy line on
a card links to the provider page that states it, with its own "checked
on" date.

- **Cerebras is paid, not free.** No standing free tier: a one-time $5
  trial credit that expires after 30 days, and a payment method is
  required. It moves to the Paid section (spending-limit reminder
  included). Privacy: inputs and outputs are not retained, and service
  content is not used for training.
- **Mistral's free Experiment plan may train on API data by default.**
  Phone verification is required. Its card says so and gives the opt-out:
  Admin Console → Privacy → disable training.
- **Mistral never gets the Writer job unless the user confirms the
  opt-out.** The Writer is the only job that receives the user's profile
  (§12). Mistral's card has an "I turned off training" tick
  (`trainingOptOutConfirmed`); until it is ticked, "Use recommended",
  the per-job choice in Settings and the fallback router all skip Mistral
  for the Writer (`canDoJob` in `shared/aiProviders.ts`). Readers and the
  Checker see only public pages, so Mistral may do them.
- **Sources** (checked 8 Dec 2026):
  - Mistral free plan and training default: https://help.mistral.ai/en/articles/450104-how-can-i-try-the-api-for-free-with-the-experiment-plan
  - Mistral opt-out steps: https://help.mistral.ai/en/articles/455207-can-i-opt-out-of-my-input-or-output-data-being-used-for-training
  - Cerebras data retention (official help centre): https://cerebras-inference.help.usepylon.com/articles/1811589793-does-cerebras-retain-my-data
  - Cerebras Free Trial ($5, 30 days, payment method) and its limits:
    the "Limits by Tier" section of https://inference-docs.cerebras.ai/support/rate-limits
    (the older "Free" tier still shown on Cerebras's pricing page is out
    of date). Trial limits are 5 requests a minute for gpt-oss-120b, so
    Striker spaces Cerebras calls 12 seconds apart.

### 17.6 Evaluated, not added (8 Dec 2026)

Checked against §17.1 on the providers' own pages (checked on
2026-12-08, by Claude for the user):

- **GitHub Models: fails point 2 (no free plan, no API).** "As of July
  30, 2026, GitHub Models has been fully retired … The playground, model
  catalog, inference API, and bring your own key (BYOK) are no longer
  available to any customer."
  Source: https://docs.github.com/en/github-models/use-github-models/prototyping-with-ai-models
- **Cloudflare Workers AI: passes points 1–3, fails point 4 as written;
  test set not run.**
  - Free plan: 10,000 Neurons a day at no charge, reset at 00:00 UTC;
    some models need a paid billing method. Whether a card is needed to
    sign up isn't stated.
    https://developers.cloudflare.com/workers-ai/platform/pricing/
  - Limits: text generation 300 requests a minute (paid-only models 20).
    https://developers.cloudflare.com/workers-ai/platform/limits/
  - Privacy: "Cloudflare does not use Customer Content processed by
    Workers AI to train AI models"; inputs and outputs aren't retained
    after the request (zero data retention, with stated exceptions for
    stateful features and AI Gateway logging).
    https://developers.cloudflare.com/workers-ai/platform/data-usage/
  - OpenAI-compatible endpoint:
    `https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1`,
    Bearer token. https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/
  - **Fails "works from the extension":** api.cloudflare.com sends no
    CORS headers (an extension-origin preflight got 405 and a POST got
    401, both without `Access-Control-Allow-Origin`), so a page in the
    extension can't read its replies. It would work only with optional
    site access to api.cloudflare.com granted at runtime (FR11 allows
    that, per site, from a click), plus an account ID typed by the user
    (a fixed host with a validated 32-character ID in the path, not a
    free-form URL). That is a design decision for the user, so it is not
    added until decided.

### 17.7 Cloudflare Workers AI added (decided 8 Dec 2026)

- In the free list, and it may take **any job, the Writer included** (no
  training, no retention).
- **Site access on click:** adding it asks Chrome for optional access to
  `api.cloudflare.com` from that click (`siteAccessHost`, FR11); without
  it the provider can't be saved. Permissions stay `storage` +
  `sidePanel`.
- **Account ID, never an address:** the user types only the 32-character
  hex account ID (`cleanAccountId`); the base URL is the fixed
  `https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1`.
  An invalid ID sends nothing.
- A model that needs Cloudflare's paid plan answers 403 (error 5035): that
  switches to the closest free model instead of turning Cloudflare off.
- Sources (checked 2026-12-08): pricing, limits, data usage and OpenAI
  compatibility pages listed in §17.6. Test set: pending (bench needs
  `STRIKER_AI_CLOUDFLARE_KEY` and `STRIKER_AI_CLOUDFLARE_ACCOUNT_ID`).

## 18. Writer claims about the user (decided 8 Dec 2026)

- **Now (before step 4):** the personal-line writer doesn't get the
  profile, so any line that claims something about the user ("I use",
  "my background in", "my experience with", "the frameworks I use",
  "I built", "in my current role" …, `selfClaims` in `utils/drafting.ts`)
  gets a **review warning** on the draft (`self_claim`), until the user
  edits it. Generic filler fails the line outright (`fillerPhrases`).
- **Step 4:** the Writer gets the profile, and each such claim is checked
  against it: a claim whose terms aren't in the profile is flagged like
  an unsupported term.

## 19. Step 3 notes (8 Dec 2026)

- `utils/ai/router.ts` (`routeGenerate`, `routedGenerate`) now runs every
  AI call in the app: research summaries (Reader), full drafts and
  personal lines (Writer), résumé reading (treated as Writer: it sees the
  profile). Order: "Use recommended" free providers (Gemini, Groq,
  Cloudflare, Mistral, OpenRouter, the ones set up and on), then paid
  providers the user turned on.
- Changes from §16.1 found while wiring it in: a **timeout** and an
  **unreadable** answer only move on to the next provider (no backoff, no
  same-provider retry), because the research and drafting code already
  retries those smaller, stricter or on Flash-Lite; a **per-minute limit**
  skips the provider until it frees up (its Retry-After, else a minute)
  instead of waiting, and when every provider is limited the caller waits
  and retries as it did for Gemini. Gemini "auto" drops to Flash-Lite
  only on a 503 overload.
- Gemini calls still count toward the daily Gemini counter and budget; a
  used-up budget skips Gemini so the next provider takes over.
- The screens still ask for a Gemini key before starting research or
  drafting; step 8 (Connect AI screen) lets any provider start them.
- Settings → AI providers (`entrypoints/options/AiProvidersSection.tsx`):
  free cards first in the recommended order, paid cards in a closed
  "Paid providers (opt-in)" list (a spending-limit tick is required to
  add one; on means "use when free providers can't"); Test connection;
  status chip from health (working, back at …, off: check the key / needs
  payment, model changed); Mistral's training opt-out tick; Cloudflare's
  account ID and site access from the click; sources with "checked on"
  dates and the 90-day flag; "Check for new AI options" (`remoteList.ts`).
  The free Gemini key stays in its own "Gemini API key" section.
- `docs/guide/ai-providers.json` is generated from the bundled list
  (`UPDATE_AI_LIST=1 npx vitest run tests/ai/remoteList.test.ts`) and
  published by `.github/workflows/pages.yml` (needs Settings → Pages →
  Source: GitHub Actions).
