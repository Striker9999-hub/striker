# In-app help: plan

Status: **plan only** (8 Dec 2026). It's built with M11, after the guide
pages ([README.md](README.md)) exist. The screenshots are listed in
[screenshots.md](screenshots.md).

Three kinds of help, from lightest to fullest:

| Kind | Where | Used for |
|---|---|---|
| **ⓘ hint** (`InfoTip`) | Next to a field or chip | One sentence: what this is. |
| **Learn more** (`LearnMore`) | Under a step or card | Up to about 5 lines: why, and what to do if it goes wrong. Ends with "Read more in Help", which opens the help panel at that section. |
| **Help panel** | The "?" button | The full guide, searchable, with pictures. |

Steps that happen **outside Striker** (in Google Sheets, the Apps Script
editor, AI Studio, your Google account) also get an annotated screenshot.
Everything inside Striker uses text only: the screen is already there.

## 1. The Help button and panel

- **Button.** A "?" icon button labelled "Help" at the right end of the app
  header, on every screen. The side panel dashboard gets the same button.
  The shortcut is `?` when no text field has focus.
- **Panel.** A drawer on the right of the Striker tab, about 420 px wide
  (full width under 800 px). It sits beside the current screen and doesn't
  cover it, so you can follow the steps while you work. It is *not* a modal:
  the page stays usable, there's no focus trap, `Esc` or × closes it and
  focus goes back to the "?" button. It's a `complementary` landmark
  labelled "Help".
  - In the side panel dashboard, which has no room for a drawer, Help
    replaces the dashboard view, with a "Back" button.
  - Chrome's own side panel is not used for help: it is the dashboard.
- **It opens where you are.** Each route maps to a page, for example
  `#/setup/deploy` → `setup.md#5-deploy-the-sender-as-a-web-app` and
  Send & track → `troubleshooting.md`. "Read more in Help" links open the
  exact section. "All help topics" goes to the guide's index.
- **Search.** A search box at the top of the panel. The pages are split
  into sections at each `##`/`###` heading. Matching is plain and
  client-side: every word must match, title matches rank first, and the
  results show page › section with the matching line. There's no library
  and no network. Typing filters as you go, `Enter` opens the first result,
  and arrow keys move through the list.
- **Remembers** the last page and scroll position while the tab is open
  (not stored).
- **"Open in browser"** opens the same page on GitHub Pages in a new tab,
  for printing or sharing. It's the only network link, and it's an
  ordinary link.

## 2. Content: same files as `docs/guide/`

- The pages are imported at build time (Vite `?raw`) from `docs/guide/*.md`,
  so the panel and the website can't drift apart.
- **Rendering:** a small own renderer for the subset the guide uses:
  - headings, paragraphs, lists, tables, links, `code`, images and
    `<details>`;
  - it builds React elements, never `innerHTML`;
  - any other raw HTML is shown as text.

  The content is bundled and written by us, but rendering it safely keeps
  NFR15 simple. A test renders every page and fails on anything the
  renderer doesn't support. If the subset grows too much, use `marked`
  with HTML off instead; that's decided when it's built.
- **Links:**
  - a relative link to another guide page opens inside the panel;
  - a link into the app (`app:#/settings`) navigates the app;
  - anything else opens a new tab.
- **Bundle size:** the guide text is about 60 KB, and the images are
  covered below. The help code and content load only when the panel first
  opens (dynamic import), like `pdfjs-dist`.

## 3. Annotated screenshots

Used only for steps outside Striker. That's setup (Sheet, Apps Script,
deploy, consent screens), the AI Studio key, stopping and revoking access.
The full list is in [screenshots.md](screenshots.md).

- **Annotation.** One red-orange circle or rounded box around the thing to
  click, with a short arrow if it's small. There's at most one or two marks
  per picture, and no text inside the image, so the caption and alt text
  carry the words.
  - The marks are **baked into the image** by a script
    (`scripts/annotate-screenshots.py`, Pillow, like the icon build). It
    reads the raw capture plus the coordinates from a manifest
    (`docs/guide/img/screenshots.json`).
  - Baking means one file works on GitHub, on Pages and in the panel.
  - Replacing a capture means re-running the script and checking the
    box still sits on the button. Nobody redraws by hand.
- **Colour.** The mark is `#E8590C`, 4 px, with a 2 px white outline, so it
  shows on Google's white screens and on dark mode screens alike.
- **Light and dark.**
  - Google's screens are captured in their default light theme. In
    Striker's dark theme each image sits in a "photo" frame (white
    background, 1 px border, 8 px padding, rounded) so it doesn't glare or
    blend into the page.
  - Screenshots of Striker itself (only in the guide's Quick start) are
    captured in both themes and swapped by the active theme
    (`img/x.light.webp` / `img/x.dark.webp`).
- **Click to enlarge.** A thumbnail at panel width. A click (or `Enter`)
  opens it full size in the app's `Dialog`, with the alt text as the
  caption; `Esc` closes. On Pages, the image links to itself.
- **Alt text** on every image says what's shown *and* what to click
  ("Apps Script editor. The Deploy button, top right, is circled."). The
  caption under the image repeats the action in one line.
- **Format and size.**
  - WebP, quality about 80, at most 1280 px wide; it's displayed at up to
    640 px, so it stays sharp on 2× screens.
  - Target under 80 KB each and under 1.5 MB for all help images.
  - A test checks each file's size, and that every image in a guide page
    exists, is in the screenshot list and has alt text.
- **Bundled, never remote.** Images live in `docs/guide/img/` and are copied
  into the extension at build time. The same test fails on any `http(s):`
  image in the guide. Pages serves the same files.
- **Privacy.**
  - Captured from a dedicated test Google account with made-up data.
    Never the real sending account, consistent with the bounce-test rule.
  - Before committing: crop out the account avatar and address, and
    check the image for names, emails, Sheet IDs, script IDs, deployment
    URLs, keys and the connection code (blur or replace them with
    `XXXX`).
  - Raw captures are not committed, only the annotated, checked WebP.
  - The checklist is in [screenshots.md](screenshots.md).

## 4. Keeping screenshots current

Google changes these screens without notice. [screenshots.md](screenshots.md)
is the single list: id, file, where it's used, what's circled, alt text and
a **last checked** date.

- **Check them** before each store release, and whenever a user reports
  that a screen looks different.
- **If a screen has changed:** recapture, re-run the annotate script,
  update the alt text if needed, and set the date. If only the date
  changes, the picture was checked and is still right.
- **Stale warning:** a test warns when a screenshot hasn't been checked in
  more than 6 months, but it doesn't fail the build.
- **The text must work alone:** every step's text has to make sense
  without its picture. If a picture is out of date, the words still get
  you there.

## 5. Order of work (with M11)

1. Write the guide pages (README.md, order of work).
2. Renderer, help panel, search and route map, with tests (keyboard, focus
   return, links, search ranking).
3. Annotate script, manifest and size/alt/remote tests.
4. Test account, captures, privacy check; fill in [screenshots.md](screenshots.md).
5. Wire "Read more in Help" into the existing Learn more blocks and the
   setup steps (the M11 wizard reuses them).
