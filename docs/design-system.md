# Striker design system

One set of tokens and components for every screen: the app tab, the side
panel and the older pages it still renders. Built as M11's visual pass and
must-fix polish (8 Dec 2026, `docs/m11-polish-design.md` §4.1).

- Tokens: `components/striker.css`.
- Components: `components/ui.tsx` and `components/Dialog.tsx`.
- Shared cards: `components/HomeCards.tsx` (Next step, Sending) and
  `components/UpdateBanner.tsx`.

When a screen needs something that isn't here, add it here first, then use
it.

## 1. Rules

1. **One layout.** Title, a one-line hint, the primary action top right
   (`PageHeader`), then content in cards.
2. **At most one primary button per screen.** It is cyan (`primary`;
   `accent` is an alias). Everything else is a neutral grey secondary.
3. **Half the words.** One short hint per screen or card. Longer
   explanations go behind `LearnMore` ("Learn more") or `InfoTip` (ⓘ).
4. **Buttons say exactly what happens:** "Send 6 now", "Approve 2 emails",
   "Skip 3 emails", "Delete campaign". Never "OK" or "Yes".
5. **Plain words.**
   - Never a cell or code name: "Test mode", not DEV_MODE; "your test
     addresses", not the allowlist.
   - Never a raw error code. A message says what happened and the one
     thing to do; the code goes behind "Details for support".
   - The one exception is the setup page. Until the setup wizard (M11 §2)
     replaces it, it names the Sheet rows (WEBAPP_URL, DEV_MODE) the
     person has to edit.
6. **Updates are an action, not a version number.** Show one banner: "A
   sender update is ready. It adds …" with **Update sender**. Where a
   feature is missing, say "Needs the latest sender."
7. **Status is always a Chip with words.** Colour is never the only
   signal.
8. **Numbers** in tables and counts are right-aligned with tabular figures
   (`.num`).
9. **One date format** (`utils/dates.ts`): "8 Dec, 14:05", 24-hour, with
   the year only outside the current year; "8 Dec 2026" for dates that
   stand alone.
10. **Destructive actions** (delete, skip, disconnect, mark bounced) are
    red and always go through a `Dialog`. Focus starts on the safe button.
    Never use the browser's `confirm()`.

## 2. Tokens

Dark (default for new installs), Light or Follow system (Settings → Appearance); every
colour token is one `light-dark()` value, and
`tests/components/contrast.test.ts` checks WCAG AA for both themes.

| Group | Tokens | Use |
|---|---|---|
| Surface | `--bg`, `--sidebar`, `--card`, `--line`, `--line-strong`, `--ink`, `--muted` | page, menu, cards, borders, text |
| Primary | `--primary` (Light #0E7490 / Dark #67E8F9), `--on-primary` (white / near-black) | the one primary button and the focus ring only |
| Neutral | `--secondary`, `--secondary-hover`, `--primary-ink` (links, ink-coloured) | secondary buttons, links |
| Cyan state | `--cyan`, `--cyan-soft`, `--nav-current` | current menu item, current step, "in progress" chips |
| Status | `--green`/`--green-soft`, `--yellow`/`--yellow-soft`/`--yellow-ink`, `--red`/`--red-soft`, `--gray-soft`/`--gray-ink` | see §2.3 |
| Avatars | `--av1-bg`/`--av1-fg` … `--av8-…` | company and recipient avatars |
| Spacing | `--space-1` … `--space-6` = 4, 8, 12, 16, 24, 32 px | gaps and padding |
| Type | `--text-xs` 12, `--text-sm` 13, `--text-md` 14 (body), `--text-lg` 16 (h2), `--text-xl` 24 (h1) | |
| Radius | `--radius-sm` 6, `--radius-md` 8, `--radius` 12 (cards), `--radius-pill` | |
| Shadow | `--shadow-2` (dialogs, menus, tips) | |
| Focus | `--focus` (cyan ring) | the ring on every focusable element |

### 2.3 Where colour is allowed

Colour always means something. Anywhere not listed here stays neutral.

| Colour | Allowed for |
|---|---|
| Cyan, filled (`--primary`) | The one primary button per screen; focus rings. |
| Cyan, tint + text (`--cyan`, `--cyan-soft`) | Inline text links (thin underline); the active menu item (soft tint, cyan icon); the current campaign or import step; "Writing", "In progress" chips (`Chip tone="blue"`); the Emails sent stat icon. |
| Green | Done steps (✓); Ready, Sent, Connected chips; the Replies stat icon; success lines. |
| Amber | Waiting, Paused, needs-you chips and warnings. |
| Red | Problem chips, errors, destructive actions. |
| Grey | Upcoming steps, neutral chips, secondary buttons. |
| Avatar palette (8 tints) | The first-letter circle on company, recipient and list rows (`Avatar`); the tint comes from the name, so a company keeps its colour everywhere. |
| Cyan → pink gradient | Only the thin line under the sidebar logo (and the logo itself). |

Status colours are never accents, and the accent is never a status, except
cyan "in progress", which is a tint, never a filled button.

### 2.3a Underlines and focus

- Inline text links (`<a>` in a sentence, `button.link`): accent colour
  (`--cyan`) with a thin underline (1px, 2px on hover). Cyan passes 4.5:1
  on every surface (contrast test), so the underline is always there.
- Never underlined: buttons (`.btn`, `button`), cards (`a.card-link`),
  menu items, tabs, steps and clickable rows (`.rows a`, `a.row-link`).
  They show a hover background or colour, and the focus ring.
- Every focusable element shows the cyan focus ring (`--focus`); never
  remove it without a replacement.

### 2.4 Layout

- The page fills the window up to 1600px; no narrow fixed column.
  Paragraphs, notices and email previews keep about 720px reading width;
  tables, lists and panes stretch.
- At 1280px and wider, list-and-detail screens use two panes (`.panes`
  with `.pane-list` and `.pane-detail`): Review (emails + preview), Write
  (companies + the selected company), Contacts (lists + the open list).
  Below 1280px the panes stack.
- Below 1024px the menu collapses to icons (labels stay for screen
  readers and as tooltips).
- `node scripts/layout-check.mjs <seed.json> [shots]` checks 1280×720,
  1440×900, 1920×1080, 2560×1440 and 125%/150% zoom in Dark and Light
  for cut-off buttons, overlapping controls and sideways scrolling.

### 2.5 Navigation

- Every page and campaign step is a hash route, so it is a browser history
  entry: Back/Forward, the mouse's back/forward buttons and Alt+←/→ move
  between them. Never keep a page or step only in component state.
- Backspace never navigates.
- An editor with unsaved changes calls `useDirty` or `useUnsaved`
  (`hooks/useUnsaved.ts`); leaving the page then asks "Leave without
  saving?" (Stay / Leave without saving), and closing the tab asks too.
- `npm run e2e` (Playwright, after `npm run build`) checks all of this in
  `e2e/navigation.spec.ts`.

## 3. Components

| Component | Where | Notes |
|---|---|---|
| `Button` | ui.tsx | `variant`: `primary`, `accent`, `secondary` (default), `danger`, `ghost`; `size`: `sm`, `lg`. Plain `<button className=…>` with the same classes is fine. `danger solid` is the red-filled confirm inside a Dialog. |
| `PageHeader` | ui.tsx | `title`, `hint` (one line), `action` (top right). |
| `Card` | ui.tsx | `title`, optional `action` at the right of the heading. `section.card` / `.card-head` for hand-built cards. |
| `Chip` | ui.tsx | `tone`: green, blue (cyan, in progress), yellow (amber, needs you), red, gray. Always has text; `dot` for live states. |
| Table | CSS `table.grid` | `th.num`/`td.num` right-aligned; `.cell-sub` for a second line (company under recipient, reason under status); `td.actions` right-aligned. Two row actions at most as buttons; more go in a `details.menu` "⋯" (CampaignApp `RowActions`). |
| `Dialog` | Dialog.tsx | Rendered into `document.body`. Everything else becomes `inert` while it's open; focus goes to `initialFocus` (the safe button) and back on close; Escape closes unless busy. Actions are listed with the safest last. |
| `useConfirm` | Dialog.tsx | `const [ask, dialog] = useConfirm()`, render `{dialog}`, then `if (!(await ask({ title, body, confirmLabel, danger }))) return;`. `dialogOpen()` pauses page-wide keyboard shortcuts. |
| `EmptyState` | ui.tsx | Title, one line, one action. Used wherever a list can be empty. |
| `Field` | ui.tsx | Label, control, one-line hint, error, with `aria-describedby` and `aria-invalid` wired. |
| `InfoTip` | ui.tsx | ⓘ button with a short tooltip on hover, focus or click; `label` names what it explains ("About Sent"). |
| `LearnMore` | ui.tsx | A closed `<details>` for the longer explanation. |
| `ProgressBar`, `Stepper`, `Icon` | ui.tsx | Unchanged from M9. |
| `SendingView` / `SendingHeading` | HomeCards.tsx | The one Sending card: Home, the side panel and a campaign's Send & track. |
| `UpdateBanner` | UpdateBanner.tsx | "A sender update is ready". On Settings it shows the steps; elsewhere its button opens Settings. `LATEST_SENDER_VERSION` and `SENDER_CHANGES` in `utils/connection.ts`; a test keeps the version equal to the sender's. |
| `Section` | Section.tsx | A page section whose title line toggles it (button with ▸/▾, `aria-expanded`, `aria-controls`). Unfinished sections are open. `done` with a `summary` shows one line, "✓ Title · summary", with no Edit button: the whole row opens it (the toggle is stretched over the row; pointer cursor and hover highlight on the full row; focusable, Enter or Space opens). Wrap each section's editor in `SectionScope`: a successful save (`useDirty`'s `markSaved`, or `useSectionSaved()`) collapses it back to its line with the new summary; a failed save stays open with its error. An open finished section has Cancel; Cancel, Escape or the title closes it without saving, asking "Discard your changes?" first when its editors are unsaved (`useUnsaved`), and then the editor starts again from the saved values. A section that stops being `done` opens by itself. Nothing is remembered between visits; no Expand all. A link to its `id` (`#id` or `#/page/id`) opens it. |
| `Avatar` | Avatar.tsx | First letter in a round tint from the 8-colour palette, chosen from the name (`avatarTone`). Decorative (`aria-hidden`): the name is always written next to it. |
| `SenderErrorMessage` | SenderErrorMessage.tsx | A message, an optional checklist, and "Details for support" with the code. |
| `DropZone` | DropZone.tsx | The one file upload (CSV import, resume). A dashed card with an upload icon, "Drop your {kind} here or browse" and a small hint line ("CSV, up to 5 MB · Download template"); the border and fill turn the primary colour while a file is dragged over. After choosing: name, size and `detail` (row count) with Replace and Remove. The real input is visually hidden but keeps its label (`label`, e.g. "CSV file"); the card is a `role=button` that opens the picker on click, Enter or Space and has the focus ring. Uses only tokens, so it works in both themes. |
| `StepFooter` | ui.tsx | Sticky footer of a step: Back on the left, the one "Next: …" button on the right. A `blocked` Next stays clickable and shows why (role=alert). Used in the campaign steps and the import wizard (File → Match columns → Check → Done). |

## 4. Checking a change

- Every screen in light and dark. The screenshot harness used for M11
  shoots Home, Campaign Review, Send & track, Settings and the side panel.
- Text contrast on any new tint must pass WCAG AA.
- No `confirm(`, `DEV_MODE`, `allowlist` or raw error code in UI text.
  Tests assert the wording.
