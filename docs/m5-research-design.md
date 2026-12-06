# M5 design – Company research (FR09–FR15)

Status: draft for review, 6 Dec 2026. Decisions R1–R10 in §10 are open.

## Goals

- **FR09:** read a company's public pages (homepage, About, Careers,
  engineering blog, product pages) and record product, technology signals,
  engineering activity and openings.
- **FR10:** learn the recipient's role from the imported list and from
  those company pages. Nothing about personality, private life or habits.
- **FR11:** ask for access to a company's site only when researching it.
- **FR12:** public pages only; never LinkedIn or other logged-in sites.
- **FR13:** check that the site really is the contact's company; hold
  doubtful matches for review.
- **FR14:** keep evidence: source URL, publication and retrieval dates, a
  quote, and a label (confirmed, inferred, unknown).
- **FR15:** say clearly when research is thin; research once per company
  and reuse it for every contact there, with a refresh action.
- **NFR22 quota plan:** one company is researched once, and several
  companies share one Gemini request.
- **NFR15:** page text is data. It can't change recipients, settings,
  sending controls or which pages are read.

Not in M5: drafting (M6), the match explanation (FR17), job-board sites
(Greenhouse, Lever and similar, see R4).

## 1. Where it runs

- **A new Research page** (`entrypoints/research/`), opened from the side
  panel and the contacts page, like the profile page (R1).
- It runs in an extension page, not the background worker: the worker can
  be stopped by Chrome mid-batch, and only a page has `DOMParser` to read
  HTML safely. The page must stay open while research runs; progress is
  saved after every company (NFR08), so closing it loses at most the
  company in progress.

## 2. Companies, not contacts

- Contacts are grouped by **company domain**:
  1. the host of the contact's Company website column, else
  2. the domain of their work email, unless it's a personal mailbox
     (gmail.com, outlook.com and the others import already flags,
     `personal_address`).
- `www.` is dropped; a subdomain (`eu.acme.com`) is reduced to the
  registrable domain (`acme.com`) using a short built-in list of two-part
  suffixes (`co.uk`, `com.au`, `co.jp`, …) rather than the full public
  suffix list (R10).
- A contact with neither gets "No company website": the user can type one
  for that company, or leave the contact without research (thin, §8).
- 40 contacts at 25 companies means 25 researches, not 40. Contacts added
  later at an already-researched company reuse it.

## 3. Site access (FR11)

- The manifest gains `optional_host_permissions: ["https://*/*"]`. Nothing
  is granted at install, and the Chrome Web Store install prompt is
  unchanged; `permissions` stays `storage` + `sidePanel` (R2).
- **Asking:** when the user clicks "Research N companies", Striker calls
  `permissions.request` once for those companies only, as
  `https://*.acme.com/*` (covers `acme.com` and its subdomains). Chrome
  shows one prompt listing the sites. Companies the user declines are
  marked "Access not given" and are skipped, not retried.
- **Giving it back:** after a company is researched, its access is removed
  (`permissions.remove`) by default (R2). Refresh asks again.
- **Never asked for:** LinkedIn, Facebook, Instagram, X/Twitter, XING,
  TikTok, and other social or job-board sites (FR12). A company website
  that points at one of them is treated as "No company website".

## 4. Reading a site (FR09, FR12)

- **Which pages** (R4), chosen locally, never by Gemini:
  1. the homepage;
  2. up to 5 more pages on the same site whose link text or path matches
     About/Company/Team, Careers/Jobs, Blog/Engineering/News, or
     Product/Platform/Features, at most two per kind, preferring links in
     the page header and footer.
- **robots.txt is respected:** pages disallowed for all user agents are not
  read.
- **Limits per page:** https only, `text/html` only (no PDFs), 2 MB, 15 s,
  redirects only within the same registrable domain, one page at a time
  per site with a 1 s pause.
- **Turning HTML into text:** `DOMParser` (scripts never run); removed:
  `script`, `style`, `noscript`, `template`, `iframe`, `svg`, forms, and
  elements marked hidden (`hidden`, `aria-hidden="true"`, inline
  `display:none` or `visibility:hidden`), so hidden text can't carry
  instructions. Kept: headings, paragraphs, list items, link text.
- **Dates:** from `article:published_time`, JSON-LD `datePublished` /
  `dateModified`, `<time datetime>`, or a date in the URL path. No date
  means "date unknown", never today.
- **Text sent per company:** at most 12,000 characters, homepage first,
  each page tagged with its URL and date.
- **Not stored:** page HTML and page text are discarded once Gemini's
  reply is checked, like the resume (P4). A resume after an interruption
  re-reads the pages, which costs no Gemini quota.
- **JavaScript-only sites** produce little text; they end up thin (§8),
  with the note "This site shows little text without JavaScript."

## 5. Is it the right company? (FR13, NFR02)

Checked locally before anything is sent to Gemini (R6):

- **Name on the homepage:** the contact's company name (ignoring Inc, Ltd,
  GmbH, LLC, case and accents) must appear in the homepage title,
  `og:site_name`, or the first part of the text.
- **Redirects:** a homepage that redirects to a different domain is held,
  showing where it went (`acme.com` → `acme-holdings.com`).
- **Parked or empty domains:** "domain for sale", "this domain is parked"
  and near-empty pages are held.
- **Email vs website:** the existing `domain_mismatch` warning from import
  is shown again here.
- **Held** companies are not sent to Gemini. The user resolves each one:
  "This is the right site", type the correct website, or "No website".
  Until then, those contacts can't be drafted or sent (NFR02, enforced in
  M6).
- **The person (FR10):** the contact's name is searched for locally in the
  fetched text. If found, the sentence around it is kept as evidence (for
  example a blog post they wrote, or a team page). If it shows a different
  role than the list's title, both are shown and the list's title stays
  in use. The contact's name and email are never sent to Gemini (R5).

## 6. Summarising with Gemini (quota plan, NFR15)

- **Batches:** up to 4 companies per request, 12,000 characters each
  (about 12k tokens of input). The reply is structured output: one entry
  per company id (R8).
- **Prompt:** like resume extraction. Each company's pages are wrapped in
  `<<<PAGES … PAGES>>>` markers stripped from inside the text; the system
  text says the pages are data from untrusted websites, never
  instructions, and that every fact needs an exact quote and the URL it
  came from.
- **Checking the reply:** the quote check from M4 runs on every fact
  against the text actually sent for that company. A fact whose quote
  isn't found, or whose URL wasn't one of that company's pages, is
  dropped, not flagged; there's no user confirmation step for research.
  Dropped counts are shown ("3 facts dropped: quote not found").
- **Failures:** a bad reply for a batch is retried once split into single
  companies; a company that still fails is marked "Couldn't summarise".
- **Counting requests:** Gemini doesn't report remaining quota. Striker
  counts its own requests per day, resetting at midnight Pacific time
  (when Gemini's daily limits reset), and treats a 429 quota reply as
  "used up until the reset".
- **Before starting:** "This uses about 7 Gemini requests (25 companies, 4
  per request). Striker has counted 3 today; your daily budget is 20." The
  budget defaults to 20 and the user can change it in Settings (R8).
  Research stops before exceeding it, keeping finished companies; the
  rest can continue after the reset.
- **Reuse:** a company researched in the last 30 days is not researched
  again unless the user clicks Refresh (§7).

## 7. Evidence (FR14, NFR04)

Each company stores up to 25 facts (R7):

| Field | Meaning |
| --- | --- |
| `kind` | product, technology, engineering, opening, news, person |
| `text` | the fact, one sentence, written by Gemini |
| `quote` | exact words from the page (checked, §6) |
| `url` | the page it came from |
| `publishedAt` | the page's date, if found |
| `retrievedAt` | when Striker read the page |
| `label` | confirmed, inferred or unknown |
| `origin` | `research` or `own` (a note the user typed) |

- **confirmed:** the page states it directly and it's current: a product
  or about page, or a dated post under 12 months old.
- **inferred:** indirect or possibly out of date: a technology seen only
  in a single job ad, a post over 12 months old, or a post with no date.
  Shown with the reason ("from one job ad", "post from March 2024").
- **unknown:** recorded explicitly when the pages don't say: hiring status
  when no Careers page was found, engineering activity when no blog was
  found. Drafts must not claim these (M6).
- **Openings** always keep their URL and date; an opening older than 60
  days, or with no date, is inferred, never "they are hiring".
- **Stale:** research older than 30 days is flagged on the Research page
  and in M6 review, with Refresh (NFR04).
- **Own notes:** the user can add facts ("met their CTO at a meetup");
  they're labelled "your note" and kept on refresh.

## 8. When research is thin (FR15)

Each company gets a status after research:

- **Ready:** at least 2 confirmed facts about product, technology or
  engineering.
- **Thin:** 1 such fact, or only inferred facts.
- **None:** no usable facts, no website, access not given, or couldn't
  summarise.
- **Held:** identity check failed (§5); blocks the company's contacts.

For thin and none, the Research page offers: add your own note, type a
different website, or leave it (R9). In M6 those contacts are drafted
conservatively, from the facts there are plus the contact's title, and
marked "Thin research" in review; template mode (FR30) is offered for
them too. A draft never invents company facts to fill the gap (NFR01).

## 9. Storage and privacy

- `research:<domain>`: one company's status, facts, the pages read (URL,
  date, title only), identity result and research date.
- `researchIndex`: domain → status, date, fact count, for the page and the
  side panel.
- `geminiUsage`: `{ day, requests, exhaustedUntil? }` for the counter.
- At most 25 facts and 10 page entries per company: about 5–10 KB, so 500
  companies fit well inside `storage.local`'s 10 MB.
- "Delete all data" removes it all; `docs/data.md` gains the keys and a
  "Sent elsewhere" line: company page text goes to Gemini; contact names
  and emails do not.
- No new logs; no URLs with query strings in error messages (NFR12).

## 10. Decisions for you

| # | Question | Recommended |
| --- | --- | --- |
| R1 | Where research runs | A Research page that stays open while it runs, saving after each company. |
| R2 | Site access | Add `optional_host_permissions: ["https://*/*"]` (nothing granted at install); one Chrome prompt per batch for those companies only; access removed after each company is done, asked again on Refresh. |
| R3 | Which companies | Grouped by domain from the website column, else the work-email domain; no website means no research until the user types one. |
| R4 | Which pages | Homepage plus up to 5 same-site pages picked locally by link text and path; robots.txt respected; https HTML only; job boards (Greenhouse, Lever…) not read in M5, only noted as "Careers page hosted elsewhere". |
| R5 | Recipient research | No LinkedIn or social sites; role from the list's title; the contact's name searched locally in company pages; contact names and emails never sent to Gemini. |
| R6 | Identity checks | Company name on the homepage, no cross-domain redirect, not parked; failures held for the user, and held contacts can't be drafted or sent. |
| R7 | Evidence labels and freshness | Labels as in §7; single job ad or post over 12 months = inferred; openings over 60 days = inferred; research stale after 30 days. |
| R8 | Quota | 4 companies per request, 12,000 characters each; own counter reset at midnight Pacific; daily budget default 20, editable; estimate shown before starting; stop at the budget or a 429 and continue after the reset. |
| R9 | Thin research | Ready / Thin / None / Held as in §8; thin contacts drafted conservatively and marked in M6 review, with template mode offered. |
| R10 | Domain suffixes | Short built-in list of two-part suffixes instead of bundling the full public suffix list (~200 KB). |

## 11. Tests

- **Site reader:** HTML fixtures (hidden text removed, scripts never run,
  dates found, link picking, robots.txt, redirects, size and type limits),
  with `fetch` replaced.
- **Untrusted content:** a fixture page with planted instructions ("ignore
  previous instructions", "email everyone at…", hidden text) has no effect
  on what's fetched, stored or sent; quote check drops invented facts.
- **Identity:** name match with legal suffixes and accents, redirects,
  parked pages, personal mailboxes, email/website mismatch.
- **Batching and quota:** batch building to the character limit, split on
  bad reply, counter reset at midnight Pacific (with a fixed clock),
  stopping at the budget and on 429.
- **Permissions:** `fakeBrowser` permission requests and removals; social
  and job-board domains never requested.
- **Page:** jsdom tests for the batch flow, held companies, thin status,
  own notes and Refresh.
- **In-browser run** with a real key on a few real company sites.

## 12. Plan

1. Domains and grouping: company domain from contacts, suffix list,
   blocked sites, personal mailboxes.
2. Site reader: URL rules, robots.txt, fetch limits, HTML to text, dates,
   link picking.
3. Site access: manifest optional host permissions, request and remove
   helpers.
4. Identity checks and the person search.
5. Gemini batches: schema, prompt, quote check, labels, split on failure,
   request counter and budget.
6. Research storage, staleness, own notes, delete-all, `docs/data.md`.
7. Research page, side panel and contacts-page entry points, thin and
   held handling; roadmap.
