# M5 design – Company research (FR09–FR15)

Status: decided 6 Dec 2026 (R1–R10 accepted as recommended, with the
adjustments to R4, R6 and R8 noted in §10).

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
- Companies are listed in CSV order: lists in import order, then row
  order, each company where its first contact is (7 Dec 2026; before that
  by number of contacts, then name). The Research page can also order by
  company name or status.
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
- **Turning HTML into text:** `DOMParser` (scripts never run; the HTML is
  never inserted into a Striker page). Inline handler attributes (`onclick`,
  `onerror`, …) are renamed first, because Chrome reports each one it parses
  as a blocked inline handler on the extension's Errors page. Removed:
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

- **Name on the homepage:** the company name from the list must match a
  name the homepage gives itself (title segments, `og:site_name`,
  `application-name`, a JSON-LD organisation name) or appear near the top
  of its text. Compared ignoring legal suffixes (Inc, Ltd, LLC, LLP, PLC,
  GmbH, AG, Co, Corp, Pty, SA, BV and others), case, accents, punctuation
  and spaces. **A shorter form counts:** the homepage's name may be the
  leading words of the list's name ("Acme" for "Acme Robotics
  International"), as long as it has at least 3 letters.
- **Redirects:** a homepage that redirects to a different domain is held,
  showing where it went (`acme.com` → `acme-holdings.com`).
- **Parked or empty domains:** "domain for sale", "this domain is parked"
  and near-empty pages are held.
- **Email vs website:** the existing `domain_mismatch` warning from import
  is shown again here.
- **Held** companies are not sent to Gemini. The user resolves each one:
  "This is the right site", type the correct website, or "No website".
  **"Confirm all checked"** confirms every held company the user has
  ticked in one go; confirmed companies are researched on the next run.
  Until then, those contacts get the template (FR30) with nothing from the
  site (M5.1 W7, 7 Dec 2026; before that they were left out).
- **The person (FR10):** the contact's name is searched for locally in the
  fetched text. If found, the sentence around it is kept as evidence (for
  example a blog post they wrote, or a team page). If it shows a different
  role than the list's title, both are shown and the list's title stays
  in use. The contact's name and email are never sent to Gemini (R5):
  before page text is sent, the company's contacts' full names and email
  addresses in it are replaced with `[contact]`.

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
  Added after the second Chrome run (6 Dec 2026):
  - Numbers: only standalone numbers count ("40", "2004", "10x"); digits
    inside a name ("37signals", "S3", "Web3") don't.
  - The claim must stay within its quote. Gemini is told so, and Striker
    checks the names, acronyms and other capitalised terms in the text: a
    term that isn't on the page at all drops the fact; a term on the page
    but not in the quote labels it inferred ("names AGPL, SaaS, which its
    quote doesn't"). Text whose ordinary words mostly aren't in the quote
    is labelled inferred too.
  - If every fact Gemini gave for a company is dropped, that company is
    asked once more with a stricter prompt; if that still yields nothing,
    it's **Failed — try again**, not "None".
  - After a run, the summary says how many requests it used and why
    (batches, splits after timeouts, shorter retries, stricter retries).
  Added after the third Chrome run (6 Dec 2026; Tailscale timed out even
  with half its text). Its pages gave 37 characters of homepage (a
  JavaScript site) and a long, repetitive feature list ("See feature",
  the same banner on every page), so the cause is likely Gemini's answer
  running on, not the input size:
  - Research uses the newest stable `flash-lite` model the key offers
    (faster, lighter), falling back to `flash`.
  - Output is capped at 2,048 + 3,072 tokens per company, so an answer
    that runs on stops at the cap instead of the timeout.
  - Before sending, lines already seen (banners, menus, footers) and short
    scraps that don't head a description are removed; a page over its
    share keeps full sentences first.
  - The retry after a timeout sends at most 4,000 characters, rebuilt the
    same way; quotes are checked against that shorter text.
  - The run summary adds the model and how long each request took.
- **Failures** (changed 6 Dec 2026 after the first Chrome run, where every
  request timed out on a slow connection):
  - Each request may take 90 s plus 30 s per company (1 → 2 min,
    4 → 3.5 min).
  - A timed-out batch is split in halves (4 → 2 + 2 → 1 + 1) rather than
    sent again at the same size; a single company that times out is tried
    once more with half its text. Each try counts toward the budget.
  - A bad reply, an over-long answer or a blocked answer: the batch is
    retried as single companies.
  - A company that still fails is marked **Failed — try again** (§8), not
    "None". Its pages are kept in session memory (§9), so the next run
    asks Gemini again without reading the site or asking for access.
- **One shared counter (R8):** Gemini doesn't report remaining quota, so
  Striker counts its own requests per day in one counter shared by
  research (M5), drafting (M6) and reading a resume (M4), resetting at
  midnight Pacific time (when Gemini's daily limits reset). A 429 reply
  that names a per-day quota means "used up until the reset"; any other
  429 waits a minute and retries once. Requests are spaced at least 12 s
  apart to stay under per-minute limits.
- **Before starting**, the estimate shows both parts and today's usage:
  "Research: about 7 requests (25 companies, 4 per request). Drafting
  these 40 contacts later (M6): about 8 requests (estimate). Used today:
  3 of your 20." The drafting part uses a provisional 5 contacts per
  request until the M6 design sets it. The budget defaults to 20 and the
  user can change it in Settings. Research stops before exceeding it,
  keeping finished companies; the rest can continue after the reset.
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
- **None:** the pages were read but had nothing usable, or there's nothing
  Striker may read (robots.txt, not a web page, a 404, a redirect elsewhere
  the user already confirmed).
- **Failed — try again:** something went wrong on the way: Gemini timed out
  or gave no usable answer, the site was unreachable, slow or answered with
  a server error, or Chrome access wasn't given. The company stays ticked
  for the next run; own notes are kept.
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
- `researchPages:<domain>` in `chrome.storage.session` (memory only): the
  page text of a company whose summary failed, saved only after its
  identity check passed. Deleted once the company is summarised, ignored
  after 24 hours, gone when Chrome closes.

## 10. Decisions (accepted 6 Dec 2026)

| # | Question | Decided |
| --- | --- | --- |
| R1 | Where research runs | A Research page that stays open while it runs, saving after each company. |
| R2 | Site access | Add `optional_host_permissions: ["https://*/*"]` (nothing granted at install); one Chrome prompt per batch for those companies only; access removed after each company is done, asked again on Refresh. |
| R3 | Which companies | Grouped by domain from the website column, else the work-email domain; no website means no research until the user types one. |
| R4 | Which pages | Homepage plus up to 5 same-site pages picked locally by link text and path; robots.txt respected; https HTML only; job boards (Greenhouse, Lever…) not read in M5, only noted as "Careers page hosted elsewhere". Reading the company's own Greenhouse/Lever board page is in the backlog. |
| R5 | Recipient research | No LinkedIn or social sites; role from the list's title; the contact's name searched locally in company pages; contact names and emails never sent to Gemini. |
| R6 | Identity checks | Company name on the homepage (legal suffixes, case and punctuation ignored; a shorter form of the list's name accepted), no cross-domain redirect, not parked; failures held for the user, with "Confirm all checked"; held contacts can't be drafted or sent. |
| R7 | Evidence labels and freshness | Labels as in §7; single job ad or post over 12 months = inferred; openings over 60 days = inferred; research stale after 30 days. |
| R8 | Quota | 4 companies per request, 12,000 characters each; one counter shared by research, drafting (and resume reading), reset at midnight Pacific; daily budget default 20, editable; the estimate shows research, drafting and today's usage; stop at the budget or a daily-quota 429 and continue after the reset. |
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
