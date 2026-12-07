# M4 design: contact import

Status: **reviewed 5 Dec 2026, decisions recorded** (§9); steps 1–7 built
and sender 1.3.0 deployed 5 Dec 2026.
Covers FR03 (import contacts), FR04 (validate and map columns) and the import
side of FR26 (do-not-contact list, prior-contact detection, several contacts
at one company); touches NFR09, NFR12–NFR15, NFR22.

The rest of the original M4 (resume extraction FR05–FR06, sample email FR07,
preferences FR08) moves to a later step of M4 with its own design.

## Goals

- The user picks a CSV, sees how its columns were mapped, fixes the mapping
  if needed, previews every row with a clear verdict, and imports the good
  rows into a named contact list.
- Every rejected row has a reason the user can act on, and the rejected rows
  can be downloaded to fix in a spreadsheet.
- Email addresses are kept exactly as written (only trimmed); comparisons
  ignore case. "Name <addr>" and "mailto:addr" give their exact address.
  Striker never guesses, completes, splits or repairs an address (FR04).
- Before importing, the user sees who is on the do-not-contact list, who was
  already emailed or queued, who is already in another list, and where
  several contacts work at the same company.
- No new extension permissions. Contacts stay in this browser and the
  user's own Sheet; nothing goes to the developer (NFR13).

Not in M4: editing contacts after import (beyond include/exclude and
delete), research (M5), drafting and review (M6), campaigns and opt-out handling from
replies (M7).

## 1. Where it lives

- A new extension page, `entrypoints/contacts/`, opened from the side panel
  ("Import contacts" / "Contacts (N)") and the options page. The side panel
  is too narrow for a mapping table; the page is a normal tab, like the
  setup wizard. Opening it uses `tabs.create`/`runtime.getURL`, no
  permission.
- The file is read with `<input type="file" accept=".csv,text/csv">` and
  `File.text()`. Nothing is uploaded anywhere (NFR13). The file's contents
  are data only: no cell can change settings, recipients or sending
  controls (NFR15).

## 2. Reading the file

Pure module `utils/csv.ts` (no dependency; RFC 4180 plus what spreadsheet
exports really produce):

- **Encoding:** decode as UTF-8 with `TextDecoder("utf-8", { fatal: true })`
  and strip a BOM. If that fails, decode as windows-1252 and show "This file
  isn't UTF-8; special characters may look wrong. In Excel, save as
  'CSV UTF-8'."
- **Delimiter:** comma, semicolon (Excel in many European locales) or tab,
  picked by counting each in the first lines outside quotes; the user can
  change it on the mapping screen.
- Quoted fields, doubled quotes, line breaks inside quotes, CRLF/LF/CR, a
  missing final newline, and fully blank lines (skipped, not reported).
- **Header row:** the first non-blank row. Empty header names become
  "Column 3", repeated ones "Email (column 4)", so every column can be
  mapped. Rows are numbered as a spreadsheet shows them.
- **Limits (provisional, NFR22: real targets come after the pilot):** file
  ≤ 5 MB and ≤ 5,000 data rows, cell ≤ 2,000 characters. Over the limit →
  a clear message and nothing imported, never a silent cut.
- An unterminated quote is reported with its row number ("Row 41 opens a
  quote that never closes"), and nothing is imported.

## 3. Column mapping and auto-detection

Fields Striker knows:

| Field | Required | Header names it recognises (case, spaces, `_`, `-` ignored) |
| --- | --- | --- |
| Email | **yes** | email, e-mail, email address, work email, business email, mail |
| First name | no | first name, firstname, given name |
| Last name | no | last name, lastname, surname, family name |
| Full name | no | name, full name, contact name, contact |
| Company | no | company, company name, organisation/organization, employer, account |
| Job title | no | title, job title, position, role, job |
| Company website | no | website, company website, company url, domain, company domain, url, site |
| Profile URL | no | linkedin, linkedin url, profile, profile url, linkedin profile |

Detection, in order:

1. Exact match on the normalised header name against the table (a
   better-ranked name wins, then the leftmost column).
2. Headers that contain "email", "linkedin" or "website" ("Contact Email
   Address", "Person Linkedin Url") for fields still unmapped.
3. If no header matches **Email**, the column whose non-blank values are
   ≥ 80 % valid email formats (sampled from the first 200 rows) is
   suggested, labelled "detected from the values".
4. Each field maps to at most one column; each column to at most one field.
   Unmatched columns are "Ignored".

The mapping screen shows every column header with two sample values and a
dropdown (field or "Ignore"). Import is disabled until Email is mapped. The
last mapping is remembered per header signature (the sorted, normalised
header names), so re-importing the same export needs no clicks.

If First/Last name are mapped, Full name is ignored for display but kept;
if only Full name is mapped it is stored as-is and never split (splitting
names is a guess).

### 3.1 Recipient time zones (added 5 Dec 2026)

Contacts can be anywhere (US, Europe, Australia, …), and the sender sends
only inside the window in each recipient's own time zone (FR23). Optional
columns:

| Field | Header names it recognises |
| --- | --- |
| Location | location, person location, based in, geography |
| City | city, person city, town |
| State / province | state, province, region, state/province |
| Country | country, person country |
| Time zone | time zone, timezone, tz, IANA time zone |

"Company City", "Company Country" and the like are **not** matched: a
company's head office says nothing about where the person works.

Resolution (`utils/timeZones.ts`, data in `utils/tzData.ts`), per contact:

1. **Time zone column** holding a valid IANA name (`Europe/Berlin`, any case)
   wins. Abbreviations and offsets (`PST`, `CET`, `GMT+1`) are not read: they
   are ambiguous or ignore daylight saving.
2. **Location**, or City, State and Country joined in that order ("Austin,
   TX, USA"). An IANA name in the location is accepted too.
   - A **single-zone country** maps from its name alone ("UK", "Germany",
     "Japan", "Kazakhstan").
   - A **multi-zone country** (US, Canada, Australia, Brazil, Mexico, Russia,
     Indonesia, and also Spain, Portugal, Chile, Ecuador, New Zealand, DR
     Congo and Mongolia because of outlying regions) maps only when a
     **state/province whose zones keep the same time today** ("Colorado",
     "Queensland", "Alberta", "SP") or a **known city** ("Austin, TX", "Sydney,
     NSW", "El Paso, Texas", "Madrid, Spain") settles it. States that span
     zones (Texas, Florida, Arizona, NSW, Western Australia, Ontario, BC,
     Pernambuco, Chihuahua, …) need a city.
   - **The country alone** (7 Dec 2026, user decision): a location that
     names only a multi-zone country ("Spain", "USA") gets that country's
     main zone (Spain → Europe/Madrid, Portugal → Europe/Lisbon, US →
     America/New_York, Canada → America/Toronto, Australia →
     Australia/Sydney, Brazil → America/Sao_Paulo, Mexico →
     America/Mexico_City, Russia → Europe/Moscow, Indonesia → Asia/Jakarta,
     New Zealand → Pacific/Auckland, Chile → America/Santiago, Ecuador →
     America/Guayaquil, DR Congo → Africa/Kinshasa, Mongolia →
     Asia/Ulaanbaatar), source `country_main`. The preview labels it
     "<Country>'s main time zone — add a city to be exact". A state or city
     that doesn't settle the zone ("Texas", "Paris, TX") is still not
     guessed.
   - Two-letter codes are read in context: "Boston, MA" is Massachusetts
     (Boston is a known US city), "Belém, PA" is Pará in Brazil, "PA" alone
     is ambiguous. ISO country codes are not read (they clash with US state
     codes), except common forms such as UK, US, USA, UAE, NZ.
   - A city alone resolves only when it is listed in one country and isn't a
     common duplicate name (London → Europe/London; Portland, Cambridge,
     Victoria, Georgia, Washington → ambiguous).
   - "Greater … Area", "… Metropolitan Area", accents and dots are ignored
     ("Greater São Paulo Area" → São Paulo).
3. Otherwise the contact has **no zone of its own**. When a location or time
   zone was given but couldn't be read, the row gets the warning
   `location_unclear` with the reason ("\"Texas\" spans more than one time
   zone; add a city to pin it down."). It is never guessed.

The resolved zone names are long-standing IANA names (`Europe/Kiev`, not
`Europe/Kyiv`) because the sender's Apps Script runtime may have older time
zone data, and an unknown name would silently fall back.

### 3.2 List default time zone

On the mapping screen the user may choose a **default time zone for the
list**, from a searchable list of all IANA zones with common ones first (US
Eastern, Central, Mountain, Mountain without DST (Phoenix), Pacific; London;
Berlin; Paris; Sydney; Melbourne; Perth; Singapore). Contacts without a zone
of their own get it at import (`timeZoneSource: "list_default"`). Left empty,
those contacts have no zone and the sender applies `FALLBACK_TZ`, else the
Sheet's own time zone, as today (the Sheet-wide last resort). An entry that
isn't a valid zone blocks Preview with a message.

### 3.3 In the preview and the list

A "Time zone" column shows, per contact, the zone (by city, e.g. "Berlin"),
why ("from the location", "from the time zone column", "list default",
"Sheet fallback"), and the local send window from the saved send settings,
e.g. "Mon–Fri 09:00–17:00 Berlin". A summary line counts contacts with their
own zone, on the list default or Sheet fallback, and with an unclear
location.

### 3.4 Stored per contact

Each contact stores `location` (as written), `timeZone` (IANA) and
`timeZoneSource`; the list stores `defaultTimeZone`. When a campaign queues
emails (M7), each item carries `recipientTimeZone` = the contact's stored
zone (`recipientTimeZone()` in `utils/contacts.ts`); with none, the field is
left out and the sender's fallback applies. Stored zones are re-validated on
read, so an invalid one never reaches the sender.

## 4. Validation

Each data row gets one verdict: **ready**, **ready with warnings**, or
**rejected**. Rejected rows are never imported. Neutral labels (§4.3) don't
change the verdict. The checks are pure
functions in `utils/contactRules.ts`; the email format rule itself is
`shared/email.ts`, the same code the sender uses.

### 4.1 Rejections (row not imported)

| Check | Reason shown |
| --- | --- |
| Email cell blank | No email address. |
| More than one address in the cell (two `@`, in any form) | More than one address in one cell. Put each contact on its own row. |
| Not a valid format (same strict rule as the sender, `isValidEmail`), including inside `<…>` or after `mailto:` | "bob@acme" isn't a valid email format. |
| A no-reply address (`noreply@`, `no-reply@`, `donotreply@`, …), in any form (D3) | A no-reply address: nobody reads it. |
| Same address earlier in this file (case-insensitive, after trimming, whatever form it was written in) | Duplicate of row 12. |

**Address handling (changed 5 Dec 2026 after review):**

- Spaces are trimmed from both ends, including invisible ones copying can add
  (zero-width space, BOM, non-breaking space). Nothing else is changed.
- The address is **stored as written** (`emailRaw`, e.g. `Ann@Acme.com`) and
  that is what is shown and later used. A lower-cased copy (`email`) is used
  only to compare: duplicates in the file, other lists, and the Sheet check.
- `Name <addr>`, `"Last, First" <addr>`, `<addr>` and `mailto:addr` (a
  `?subject=…` part is dropped) import the exact address inside, with a note
  showing the original cell (§4.3). If every name column is empty, the name
  from `Name <addr>` becomes the full name, as written; it is never split.
- No other change is ever made: no removing dots, no fixing `gmial.com`, no
  "did you mean". Format validity is not proof the mailbox exists, and the
  preview says so once (FR04).

### 4.2 Warnings (imported, flagged)

| Check | Warning shown |
| --- | --- |
| No name | No name: the email can't greet them by name. |
| No company and no website | No company or website: research will be limited. |
| Website not an http(s) URL or bare domain | Website "acme" isn't a web address; it was left out. |
| Profile URL not an https URL | Profile link isn't a web address; it was left out. |
| Generic mailbox (`info@`, `contact@`, `hello@`, `jobs@`, `careers@`, `hr@`, `sales@`, `support@`, `admin@`, `office@`, `team@`, `noreply@`/`no-reply@`) | Shared mailbox, not a person. `noreply@` is **rejected** instead. |
| Email domain ≠ website domain (both present, neither a subdomain of the other, email not personal) | Email domain doesn't match the company website. |
| Cell starts with `=` `+` `-` `@` | Starts with a formula character; stored as plain text. (The sender already escapes cells, §6.) |
| Location or time zone given but no zone could be read (§3.1) | "Texas" spans more than one time zone; add a city to pin it down. The list default applies. |

Websites are normalised to `https://host` (lower-cased, no path) for the
domain checks; the original value is kept for display. URLs are never
fetched in M4.

### 4.3 Neutral labels (imported, not warnings)

Shown in the notes; the row still counts as ready.

| Case | Label shown |
| --- | --- |
| Personal mail domain (gmail.com, outlook.com, yahoo.com, icloud.com, proton.me, …) | Personal address. (Personal addresses often work well, so this is information only, not a warning.) |
| Address taken from `Name <addr>` or `mailto:addr` | Address taken from "Bob Smith <bob@acme.com>". |

## 5. Exclusions, prior contact and same company (FR26)

All three are **flags on the preview**, computed before import and again
whenever the contacts page opens (lists change, the Sheet changes).

### 5.1 Do-not-contact

The source of truth stays the Sheet's **Exclusions** tab (address or
`@domain`), which the sender already enforces at queue and send time. A
contact matching an exclusion is shown "On your do-not-contact list" and is
**imported as excluded**: it can't be selected for a campaign in the
extension, and the sender would skip it anyway.

The contacts page also gets a small "Do-not-contact list" section to add an
address or `@domain` (existing `addExclusion` action). The extension never
downloads the list (decision D1); viewing and removing entries is done in the
Sheet's Exclusions tab, on purpose (a removal re-enables mail to someone who
asked not to be contacted).

### 5.2 Prior contact

Two sources:

1. **Other contact lists in this browser:** same normalised address →
   "Already in list 'Fintech CTOs' (imported 2 Dec)". Imported normally; the
   later campaign step decides what to do with it.
2. **The Sheet's Queue:** any row for that address (§5.4) →
   "Already emailed on 1 Dec" (`sent`), "Already queued" (`queued`,
   `scheduled`, `sending`), or "An earlier email may have gone out"
   (`uncertain`: it may have been sent, NFR09). Rows with any of these are
   imported **not selected** (decision D2: never contact someone twice by
   accident); the user can select them. `failed` and `skipped` rows don't
   count: nothing went out.

### 5.3 Several contacts at one company

Contacts are grouped by a company key: the website host if present, else the
email domain if it isn't a personal domain, else the lower-cased company name
with punctuation and suffixes (Inc, Ltd, LLC, GmbH, …) removed. Groups of 2+
(within the file and across all lists) are flagged "3 contacts at
acme.com" and shown together in the preview. This is information only: all
are imported, nothing is deselected. A per-company limit for campaigns is an
M7 decision.

### 5.4 Reading the Sheet: new sender action (decision D1)

The extension can't read the Exclusions or Queue tabs today. A new
read-only action answers questions about addresses the extension already
has; it never returns the Exclusions or Queue lists themselves (decision D1):

    checkContacts { emails: string[] }       // ≤ 500 per call
    → { matches: [ { email,                  // one of the addresses sent
                     excluded?: true,        // matches an address or @domain exclusion
                     prior?: "sent" | "uncertain" | "queued",
                     at?: string } ] }       // sentAt of the latest sent row,
                                              // else that row's updatedAt

- Only addresses with something to report appear in `matches`; the others
  are simply absent. `prior` looks at **every** Queue row for the address
  and reports the strongest: `sent`, then `uncertain`, then `queued` (for
  queued, scheduled or sending). So an earlier send isn't hidden by a later
  row that was cancelled. Failed and skipped rows report nothing.
- The extension sends the imported addresses in **batches of 500** (5,000
  rows → at most 10 calls), one after another, and merges the matches. A
  batch that fails stops the check; batches already answered are kept, and
  the list shows "Checked 1,500 of 2,300 against your Sheet" with Retry.
- The sender validates the payload (`invalid_emails` when it isn't an array
  of strings or has more than 500 entries; entries that aren't valid
  addresses are ignored), compares normalised addresses, takes no lock
  (it writes nothing, like `getStatus`), and logs only counts.
- Secret-protected like every action (`handleRequest` checks the secret
  before dispatch). The extension may retry it (read-only).

It changes nothing in the Sheet. This means **sender 1.3.0 and a redeploy** (`clasp push` +
new deployment version), with an `INTENDED_FIXES` entry until the reference is
reset. `MIN_SENDER_VERSION` stays 1.1.0: with an older sender, or when the
sender can't be reached, import still works and the preview says "Couldn't
check your Sheet for exclusions and earlier emails" with a Retry button.
Rows aren't treated as safe because the check failed; the warning stays on
the list until a check succeeds.

## 6. Storage

In `chrome.storage.local` (this device only, like the Gemini key), through
`utils/contacts.ts`:

    contactLists: ContactList[]
      { id, name, fileName, importedAt, defaultTimeZone?,
        counts: { imported, warned, rejected },
        sheetCheck: { state: "never" | "partial" | "done" | "unsupported",
                      checked: number, at?: string } }
    contacts:<listId>: Contact[]
      { id, row,
        email,                              // lower-cased, for comparing only
        emailRaw,                           // as written, trimmed: shown and used
        emailCell?,                         // the whole cell, for "Name <addr>"/mailto:
        firstName?, lastName?, fullName?,
        company?, title?, website?, profileUrl?, selected: boolean,
        location?, timeZone?, timeZoneSource?,   // §3.1–§3.4
        timeZoneIssue?,                     // why the location gave no zone
        warnings: WarningCode[],            // §4.2 codes, not text
        info: InfoCode[],                   // §4.3 codes
        sheet?: { excluded?: true, prior?: "sent" | "queued" | "uncertain",
                  at?: string } }           // §5, from checkContacts
    importMappings: { [headerSignature]: Mapping }

- One key per list keeps writes small and lets a list be deleted alone. A
  list and the index are written in one `storage.local.set` call, so a failed
  write changes nothing. Stored entries are re-validated on read; an excluded
  contact is never read back as selected.
- Other-list matches (§5.2) and same-company groups (§5.3) are computed when
  shown, not stored, so they stay right after a list is deleted.
- Rejected rows are **not stored**. The import report offers "Download
  rejected rows (CSV)" with the original cells plus a `reason` column,
  generated in the page as a Blob (no `downloads` permission needed).
- Unmapped columns are not stored (NFR16: only the data each email needs).
- `chrome.storage.local` allows 10 MB without `unlimitedStorage` (which we
  won't request). 5,000 contacts are roughly 1.5 MB. A write that fails on
  quota shows "Your browser's storage for Striker is full. Delete an old
  contact list and try again." and leaves the previous data intact.
- Delete-all already clears `storage.local` (NFR14). Each list also gets
  "Delete list". `docs/` gains a short "What Striker stores" note listing
  these keys (NFR14), finished in M7 with outcomes.
- IndexedDB was considered; not needed at these sizes. M5's research evidence
  may move there, decided then.

Contacts are not written to the Sheet in M4. The Sheet receives an address
only when a campaign starts and its approved emails are queued (M7), as
today. Drafting and batch approval (M6) happen in the browser.

## 7. The contacts page

1. **Choose a file** (or drag it in). Name the list (defaults to the file
   name without `.csv`).
2. **Map columns:** the table from §3, the delimiter choice, and the
   encoding notice if any.
3. **Preview:** counts at the top ("212 ready · 18 with warnings · 6
   rejected · 3 on your do-not-contact list · 4 already emailed"), filter
   chips for each, then a table: row number, verdict, email, name, company,
   title, and the reasons. Same-company groups are marked. Rows emailed
   before start unselected, excluded rows can't be selected. Keyboard
   accessible, reasons as text (not colour only).
4. **Import:** saves the list and shows the report, with "Download rejected
   rows" when there are any.
5. **Lists:** each list with its counts, date, "Recheck against Sheet",
   "Delete list". Opening a list shows the same table with the
   select/unselect controls.

The side panel shows "Contacts: 236 in 2 lists" and "Import contacts".

## 8. Tests

- **Unit:** CSV parser (quotes, embedded newlines, CRLF, BOM, semicolons,
  tabs, unterminated quote, limits, windows-1252 fallback); header
  normalisation and detection, value-based email detection, one-to-one
  mapping; every rejection, warning and label in §4 including "never
  repaired" cases (`bob@gmial.com` accepted as written, `Bob <Bob@x.com>`
  imported as `Bob@x.com` with a note, `a@x.com; b@y.com` rejected),
  case-insensitive duplicates across forms; company keys and grouping; prior-contact
  and exclusion merge; storage round trip and quota failure.
- **Component:** the contacts page from file to import with a fake sender
  (`tests/utils/fakeSender.ts`), including an unreachable sender.
- **Sender (1.3.0):** `checkContacts` validation (non-array, > 500, bad
  entries ignored), secret required, only matches returned, latest-row
  selection, `@domain` exclusions, nothing written; equivalence test with
  the new `INTENDED_FIXES` entries and a test against the raw 1.2.0
  reference (`unknown_action`).
- **Live:** `check-contacts` in `scripts/live-test.mjs` after deploying.

## 9. Decisions (5 Dec 2026)

- **D1 – Sender update:** yes, a read-only `checkContacts` action (sender
  1.3.0). The extension sends the imported addresses in batches; the sender
  returns only which of them are excluded, already sent or queued (plus
  uncertain, which may have been sent), never the whole Exclusions or Queue
  lists. Secret-protected as usual.
- **D2 – Already emailed:** imported, not selected.
- **D3 – Shared mailboxes** (`info@`, `jobs@`, `careers@`, …): warning.
  `noreply@` / `no-reply@`: rejected.
- **D4 – Limits:** 5,000 rows / 5 MB per file until the pilot sets real
  targets (NFR22).

Changed after the first review of the built import (5 Dec 2026):

- **Personal addresses:** no longer a warning; a neutral "Personal address."
  label (§4.3).
- **`Name <addr>` and `mailto:addr`:** imported as their exact address with
  a note showing the original text, instead of rejected; the name fills in
  when the name columns are empty (§4.1).
- **Still rejected:** several addresses in one cell, `noreply@`, invalid
  formats.
- **Case:** addresses are stored as written and compared case-insensitively
  for duplicates and the Sheet check.
- **"Possibly sent":** kept (`uncertain` in §5.2 and §5.4).

## Backlog

- **Edit rejected rows in the preview:** fix a rejected row's cells in place
  (e.g. correct a typo the user knows about) and re-validate it, instead of
  downloading the rejected rows and importing them as a new list. The fix is
  typed by the user, never suggested by Striker (FR04).

## 10. Plan

Each step: tests, typecheck, both builds, commit, push.

1. `utils/csv.ts` parser + tests.
2. `utils/contactRules.ts`: validation, flags, company keys + tests. The email
   rules move from `apps-script/src/logic/email.ts` to `shared/email.ts` so
   the extension and the sender apply exactly the same format check. The
   bundle's behaviour is unchanged; only its module comment moves, recorded
   as an `INTENDED_FIXES` entry that ships with 1.3.0.
3. Mapping detection + tests.
4. `utils/contacts.ts` storage + tests.
5. Contacts page (choose, map, preview, import, lists) + side-panel entry.
6. Sender 1.3.0 `checkContacts` + `INTENDED_FIXES` + tests; extension
   batching and merge of the result; live test once deployed.
7. Do-not-contact section; docs ("What Striker stores"), roadmap.
