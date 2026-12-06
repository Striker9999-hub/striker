# M4 (rest) design: resume, sample email, preferences

Status: **decided 6 Dec 2026** (P1–P6 as recommended, plus §3.1 contact-detail
removal). Covers FR05–FR08.

## Goals

- **FR05:** read a PDF or DOCX resume in the browser and pull out skills,
  employment history, projects and achievements.
- **FR06:** show that profile for correction. Drafts (M6) use only the
  confirmed profile (NFR01).
- **FR07:** take one sample email and record its structure: greeting,
  length, paragraphs, call to action, closing and tone. M6 uses these as
  guidance for drafting.
- **FR08:** preferences: target role and seniority, opportunity type,
  location eligibility, remote preference, availability, portfolio and
  resume links, signature.
- Nothing leaves the browser except the call to Gemini, which uses the
  user's own key (P1). No new extension permissions.

## 1. Where it lives

- **A new extension page, `entrypoints/profile/`** ("Your profile"), in the
  same style as the contacts page. It has three sections: Resume, Sample
  email and Preferences.
- **Side panel:** a "Ready to draft" checklist with three items: profile
  confirmed, sample email saved, preferences saved. Each item links to its
  section. M6 refuses to draft until all three are done.
- **Settings:** "Delete all data" also clears the profile, the sample email
  and the preferences.

## 2. Resume → text (in the browser)

- **DOCX:** a small reader of our own, with no new dependency.
  - It reads the zip with Chrome's built-in `DecompressionStream("deflate-raw")`
    and pulls the text out of `word/document.xml`.
  - It keeps paragraphs, line breaks, tabs and list items.
  - Headers, footers, comments and tracked deletions are ignored.
- **PDF:** `pdfjs-dist`, bundled into the extension (P2). Mozilla's pdf.js is
  the only dependable way to read PDF text.
  - Its worker ships inside the extension. Chrome bans code loaded from
    elsewhere, and pdf.js runs with `isEvalSupported: false` so it fits the
    extension's security policy.
  - Text items are put back into lines by position.
- **Limits:**
  - Files up to 5 MB.
  - PDFs up to 10 pages.
  - Text up to 30,000 characters. Above that, the user is told the resume
    is too long to read in one go.
- **Scanned PDFs (images only, no text):** the user is told the PDF has no
  readable text and is offered "paste your resume text instead". There is
  no text recognition (OCR) in v1.
- **Paste text:** always available as a third way in, for any file type.
- **The file itself is never stored** (P4).

## 3. Text → profile (Gemini, P1)

- **One Gemini call with structured output**, using a fixed JSON schema:

      { name, headline,
        skills: [{ name, evidence }],
        experience: [{ title, company, start, end, location,
                       highlights: [{ text, evidence }] }],
        projects: [{ name, description, link?, evidence }],
        achievements: [{ text, evidence }],
        education: [{ degree, institution, year }] }

- **`evidence` is a short exact quote from the resume.** Striker checks each
  quote against the extracted text, ignoring spacing and letter case.
  - If a quote isn't found, the item is flagged "Not found in your resume:
    check or remove". It is not dropped silently.
  - This is how NFR01 is enforced at the source.
- **The prompt treats the resume as data (NFR15).** It says to copy facts
  only and never invent, merge or reword achievements. The resume text goes
  in its own delimited block.
- **The output is validated against the schema.** Lists are capped (60
  skills, 20 jobs, 30 projects…), and every field is trimmed and limited in
  length. Anything that doesn't fit is reported, not kept.
- **Errors use the existing Gemini error messages:** no key, invalid key,
  free-tier limit, offline, blocked. A failure keeps the extracted text, so
  "Try again" doesn't re-read the file.
- **Model:** a current Gemini Flash model on the free tier. It is chosen in
  the code in one place, `utils/gemini.ts`.
- **Before the first call, the user sees one notice:** "Your resume text is
  sent to Google Gemini with your own key. On the free tier, Google may use
  it to improve its products." The user must agree before it is sent. The
  agreement is stored (`profileConsent`, with its date), so it is asked once;
  Delete all data clears it.

### 3.1 Contact details removed before Gemini (added 6 Dec 2026)

Before the resume text is sent, Striker removes obvious personal contact
details. Gemini doesn't need them and drafts never use them.

- **Removed:**
  - email addresses
  - phone numbers: international (`+44 20 7946 0958`), with brackets,
    dots or dashes, and at least 7 digits. Years and date ranges such as
    "2019–2023" are left alone.
  - street addresses: a house number with a street word ("12 Baker Street",
    "221B Baker St.", "Hauptstraße 5"), postcodes after them, and lines
    starting with "Address:"
  - dates of birth: a line or phrase labelled "Date of birth", "DOB",
    "Born" or "Geburtsdatum", with its date
- **Kept:** links (LinkedIn, GitHub, portfolio), because projects can cite
  them; city and country on their own ("Berlin, Germany"); dates of jobs and
  education.
- **Shown to the user:** each removal appears in a "Removed before sending"
  list, by kind and value, e.g. "Phone: +44 20 7946 0958". The list is
  shown in the consent step before anything is sent. The text actually sent
  holds `[removed]` where each detail was.
- **Not perfect, and the page says so:** the user can also edit the text
  before sending (the paste box shows the text after removal).
- **Quote check:** the check runs against the text that was sent, so
  `[removed]` can't produce false "not found" flags.

## 4. Confirming the profile (FR06)

- **The form is editable**, one section per list.
  - Each item can be edited, deleted or added; reordering is by drag or
    up/down buttons.
  - Items flagged "Not found in your resume" are highlighted.
- **Items the user adds or edits are marked as their own.** They aren't
  quote-checked; the user is the source.
- **"Confirm profile"** saves it with `confirmedAt`.
  - Any later edit is saved straight away, and the profile stays
    confirmed.
  - Re-extracting from a new resume creates a new unconfirmed draft. The
    confirmed profile stays in use until the new one is confirmed.
- **Drafting (M6) reads only the confirmed profile**, never the draft or the
  resume text.

## 5. Sample email (FR07)

- **The user pastes one plain-text email** they have written or like (P5).
  Up to 3,000 characters.
- **Striker records its structure locally**, without AI:
  - greeting line, stored as a pattern: the sample's name becomes
    `{first_name}` ("Dear Rahul," → "Dear {first_name},"), two names or a
    title become `{first_name} {last_name}` (the title is dropped, since
    Striker doesn't know each contact's), and greetings without a name
    ("Hi there,") stay as written. Applied on save too, so a typed name is
    never stored.
  - closing line ("Best,")
  - word count and paragraph count
  - average sentence length
  - call-to-action line (the last question, or a line with "chat", "call"
    or "would you be open")
  - number of links
- **The user reviews and corrects these, and picks a tone** from Formal,
  Friendly professional or Direct (P5).
- **Warnings, which don't block saving:**
  - more than two links (NFR06 allows one or two per email)
  - longer than 250 words (outreach emails do better short)
  - an opt-out line already in the sample (Striker adds its own)
  - placeholders such as `[Name]` or `{{company}}`
- **The sample's facts are never reused.** M6 passes only the structure,
  plus the sample text marked "style reference only, do not copy facts,
  names or companies". FR19's repeated-content flag catches leaks.

## 6. Preferences (FR08)

| Field | Input | Notes |
| --- | --- | --- |
| Target roles | Up to 5 short titles | At least one is required. |
| Seniority | Pick one: Entry, Mid, Senior, Lead/Principal, Manager, Director+ | |
| Opportunity type | Advertised jobs / Speculative outreach / Both | Speculative emails never claim the company is hiring (FR17). |
| Location eligibility | Countries or regions where the user can work, plus "open to relocation" | Free text per entry. M6 uses it for the location fit in FR17. |
| Remote preference | Remote / Hybrid / On-site / Any | |
| Availability | "Available now", "From [date]" or "Notice period: N weeks" | |
| Portfolio link | One URL (https only) | Counts toward the 1–2 links per email (NFR06). |
| Resume link | One URL (https only) | Optional. Attachments stay off (NFR06). |
| Signature | Plain text, up to 6 lines | Must contain the user's name (NFR16, truthful identity). At most 1 link. |

- **Links are checked when entered:**
  - https only
  - no link shorteners (bit.ly, tinyurl and similar; NFR06)
  - no tracking parameters (`utm_…` are removed, and the user is told)
- **The link budget (P6):**
  - the signature has at most 1 link
  - M6 drafts have at most 2 links in total, counting the signature
  - the sender's existing format check stays the final guard

## 7. Storage (`chrome.storage.local`)

| Key | Holds |
| --- | --- |
| `profile` | `{ confirmed?: Profile & { confirmedAt }, draft?: Profile & { extractedAt, fileName } }` |
| `sampleEmail` | `{ text, structure, tone, savedAt }` |
| `preferences` | The FR08 fields above, `savedAt` |
| `profileConsent` | `{ at }`: when the user agreed to the Gemini notice (P3) |

- **Stored:** the confirmed profile, the draft profile, the sample email and
  the preferences.
- **Not stored:** the resume file, its full extracted text (P4), and
  Gemini's raw reply.
- **Loaders re-validate on read**, as contacts do.
- **`docs/data.md` gains these three rows**, and "Sent elsewhere" mentions
  the resume text sent to Gemini.

## 8. Tests

- **DOCX reader:** built from small DOCX fixtures created in the test
  (zip + XML): paragraphs, tables, lists, tracked deletions, a damaged zip.
- **PDF:**
  - Line rebuilding from pdf.js text items is unit-tested.
  - One small real PDF fixture tests the end-to-end text extraction.
  - A scanned or empty PDF gets the "no readable text" message.
- **Profile:**
  - schema validation and caps
  - the quote check (found, spacing differences, not found)
  - instruction-like text in the resume changes nothing
  - Gemini errors, run through the existing fake transport
- **Sample email:** greeting, closing and call-to-action detection; counts;
  warnings.
- **Preferences:** clamping, the link rules, the signature name rule.
- **Page tests** (React Testing Library, as for contacts): upload → notice →
  extract → edit → confirm; the readiness checklist.

## 9. Decisions (6 Dec 2026: all as recommended)

- **P1: How the profile is extracted.** *Recommended:* text is read locally
  and Gemini (the user's key) turns it into the profile, with the quote check
  and the user's confirmation. *Alternative:* local rules only, with no AI.
  That is private, but resumes vary too much and the user would retype
  most of it.
- **P2: PDF library.** *Recommended:* bundle `pdfjs-dist`. The extension
  grows by about 1.5 MB, loaded only on the profile page. *Alternative:*
  DOCX and pasted text only, with no PDF.
- **P3: Notice before sending the resume to Gemini.** *Recommended:* a
  one-time notice that must be agreed to, mentioning the free-tier terms,
  plus paste-text as a way in. *Alternative:* the existing note in Settings
  is enough.
- **P4: What is kept.** *Recommended:* only the profile; the resume file and
  its text are thrown away after extraction. *Alternative:* keep the text so
  M6 can check claims against the original. The quote check at extraction
  makes that mostly unnecessary.
- **P5: Sample email.** *Recommended:* one sample, structure detected
  locally, tone picked by the user. *Alternative:* up to 3 samples, or
  Gemini describes the tone.
- **P6: Link budget.** *Recommended:* the signature has at most 1 link and a
  draft has at most 2 including the signature. Portfolio and resume links
  are stored, and M6 picks at most one per email. *Alternative:* the
  signature may hold 2 links and drafts then add none.

Also decided 6 Dec 2026: Sending days in Settings shows Saturday and Sunday
disabled with "Weekend sending is only for warm weekend notes (FR29, coming
in M8). Regular emails send Mon–Fri." No change to the sending rules.

## 10. Plan

1. DOCX and PDF text readers, paste fallback, limits (`utils/resumeText.ts`).
2. Profile schema, Gemini extraction, quote check (`utils/profile.ts`,
   `utils/gemini.ts`).
3. Sample email analysis (`utils/sampleEmail.ts`).
4. Preferences and link rules (`utils/preferences.ts`).
5. Storage and loaders; delete-all; `docs/data.md`.
6. Profile page (three sections) and the side-panel readiness checklist.
7. Requirements and roadmap updates; an in-browser run with a real resume.
