# What Striker stores

Status: covers M0–M7 (7 Dec 2026).

Striker has no server. Your data lives in two places you control: **this
browser** and **your own Google Sheet** (with its Apps Script). The developer
receives none of it (NFR13).

## In this browser

All of it is in `chrome.storage.local` on this device only. Nothing is synced
to other devices.

| Key | What | Why |
| --- | --- | --- |
| `geminiApiKey` | Your Gemini API key | Drafting (M6). Sent only to Google's Gemini API. |
| `sendSettings` | Daily limit, gap, sending window | Pushed to your Sheet's Settings tab. |
| `sender` | Your web app URL, the setup secret, when you connected, the last check | To call your own sender. The secret is never shown in full or logged. |
| `setupProgress`, `startingCap` | Setup wizard progress; the starting daily cap and its date | Resume setup; the later cap ramp-up (M8). |
| `contactLists` | Each imported list: name, file name, date, counts, its default time zone, when it was last checked against your Sheet | The contacts page. |
| `contacts:<list id>` | The imported contacts: email (as written, plus a lower-cased copy for comparing, plus the original cell when it was a "Name <addr>" or "mailto:" form), name, company, job title, company website, profile link, location and time zone (only the columns you matched), the row number, warnings, whether they're selected, and what your Sheet said about them | Research and drafting (M5–M6). |
| `profile` | Your confirmed profile (name, headline, skills, jobs and their highlights, projects, achievements, education), plus a draft from a newer resume until you confirm it. Each item records whether it came from your resume (with the short quote that supports it) or was added by you | Drafting (M6) uses only the confirmed profile. |
| `sampleEmail` | Your sample email, its greeting, closing and call to action, the tone you picked, and an optional example subject | Drafting guidance (M6): structure only, never its facts or words. |
| `emailTemplate` | Your email template: subject and text with placeholders, and what to do when a contact lacks a field (skip, or the text to use instead) | Template mode (M6, FR30): filled per contact in this browser. Never sent to Gemini. |
| `preferences` | Your name, target roles, seniority, opportunity type, where you can work, remote preference, availability, portfolio and resume links, signature | Drafting (M6). |
| `profileConsent` | The date you agreed to send resume text to Gemini | So the notice is shown once. |
| `research:<company>` | One company's research: its status (ready, thin, none, held, failed), the facts found (each with the page URL, a short quote, the page's date, when Striker read it, and a label: confirmed, inferred or unknown), the list of pages read (URL, kind, title, date), the identity check result, and notes you typed. Mentions of a contact's name on the company's pages are kept with that contact's email | Drafting (M6) uses only these facts. |
| `researchIndex` | Per company: name, status, date, number of facts | The Research page and side panel. |
| `researchOverrides` | Websites you typed for a company, or "No website" | Research uses your choice instead of the list's. |
| `websiteFinds` | Per company without a website (M5.1): when Striker looked, the possible websites it tried and what each gave (exact match, uncertain, not this company, no site), the exact match's domain, the name it showed and its page title, and whether you confirmed, the setting used it, or you unticked it. No page text | Reused for 30 days so a run doesn't look again; "Found websites" list. |
| `useExactWebsiteMatches` | "Use exact matches without asking" (on or off; off unless you turn it on) | Settings → Finding company websites. |
| `geminiUsage`, `geminiBudget` | Today's count of Gemini requests (research, drafting, resume) and your daily budget | Estimates and stopping at the budget. Counts only, no text. |
| `draftBatch:<id>` | One batch of drafts: per contact the email address, first and last name, company and job title from your list, whether it's an AI or template draft and why, its state, the subject and text (greeting to closing), whether you edited it, the personal line, and for AI drafts the facts and profile items it could use, the connections and match explanation, and the terms you accepted. After approval: when you approved it and what your Sheet answered | Review and approval (M6). The signature and opt-out line are added when queued. |
| `draftBatches`, `draftCurrent`, `draftUseTemplate` | Per batch: dates and counts by state; which batch is open; companies you sent to the template although not researched | The Drafts page and side panel. |
| `alwaysTemplateUnresearched` | "Always use my template for companies that aren't researched" (on or off; off unless you turn it on) | Settings → Drafting. |
| `importMappings` | Which column held which field, per set of CSV headers | Re-importing the same export needs no clicks. Holds header names only, no contact data. |

Not stored: rejected CSV rows (you can download them right after the import),
columns you didn't match, the CSV file itself, your resume file, the text
read from it, company pages' HTML, and Gemini's raw replies.

Held in memory only: when a company's summary fails, the text read from its
pages is kept in `chrome.storage.session` (`researchPages:<company>`) so
trying again doesn't fetch the site again. It is never written to disk, is
deleted as soon as the company is summarised, is ignored after 24 hours, and
is gone when Chrome closes.

## In your Google Sheet

| Where | What |
| --- | --- |
| Queue tab | Each approved email: recipient, subject, body (with your signature and the opt-out line), the recipient's time zone, status, times. Written when you approve a batch on the Drafts page (M6). |
| SendLog tab | One line per send attempt: time, queue id, recipient, status, code. From M7 also your changes from the Campaign page (removed, restored, edited, retry, resolved) and pause alerts to you (`pause_alert`). |
| Exclusions tab | Your do-not-contact list (addresses and @domains), with where each came from (extension, opt-out, bounce). |
| Outcomes tab (M7) | What you marked per address: replied, positive, interview, opted out, and bounces found in Gmail's delivery notices. One line per change (time, address, campaign, outcome, add or remove, you or automatic); never message text. |
| Settings tab | Send settings, DEV_MODE, the allowlist, your web app URL, and ALERT_EMAIL (M7: whether the sender emails you when it pauses itself). |
| Script properties | The setup secret, pause state and when it paused, whether that pause was alerted, next send time. |

The Campaign page (M7) reads the Queue list (without email bodies) and the
Outcomes tab from **your own** sender each time it opens and every minute
while it's visible; it keeps them in memory only. Opening one email to edit
it reads that email's text. Nothing new is stored in this browser, except
that an edit also updates the batch copy (`draftBatch:<id>`).

To check contacts against your do-not-contact list and earlier emails, the
extension sends the imported addresses to **your own** sender in batches of
500 (`checkContacts`). The sender answers only about those addresses and
never sends back the Exclusions or Queue lists.

## Sent elsewhere

- **Google Gemini** (from M4): your resume text, once per resume you read,
  to build your profile. Before it is sent, obvious contact details (email
  addresses, phone numbers, street addresses, date of birth) are replaced
  with `[removed]`, and you see the list. From M5, the text of company
  pages Striker read (up to 12,000 characters per company) with the
  company's name and domain; contact names and emails are **not** sent.
  From M6, for AI drafts: your confirmed profile, the preferences drafting
  needs (target roles, seniority, opportunity type, locations, remote
  preference, availability), your sample email's tone, length, call to
  action and example subject (not its text), the saved facts of each
  company, and each contact's job title. Never contact names, email
  addresses, your template or your sample's text. Personal lines for
  template emails use the same data. All of it uses your own key under Google's
  terms for the free tier, which allow Google to use the text to improve
  its products.
- **Company websites** (from M5): ordinary page requests (homepage,
  robots.txt and up to 5 more pages) when you research a company, after you
  allow that site in Chrome's prompt. No cookies are sent, and Striker gives
  the site access back when the company is done. From M5.1, for companies whose
  contacts have only personal addresses and no website: a homepage request
  (and robots.txt) to each of up to 8 possible websites built from the
  company name, after the same Chrome prompt. Only the homepage is read.

## Deleting it

- **One contact list:** Contacts → Delete list.
- **Everything in this browser:** Settings → Delete all data. This clears all
  the keys above.
- **Your Sheet:** delete the Sheet in Google Drive. Keep a copy of the
  Exclusions tab if you want opt-outs to stay honoured.
