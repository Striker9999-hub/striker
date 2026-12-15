import { Chip, EmptyState, Icon, InfoTip, type ChipTone, PageHeader } from "@/components/ui";
import { Dialog } from "@/components/Dialog";
import { RowMenu } from "@/components/RowMenu";
import { Avatar } from "@/components/Avatar";
import { loadNotNowDays, NOT_NOW_DAYS } from "@/utils/notNow";
import { openApp, ROUTES } from "@/utils/appNav";
import { startReadyBatch } from "@/screens/campaign/campaignData";
import { FOLLOW_UP_DAYS, loadFollowUpDays, refreshFollowUpFacts } from "@/utils/followUps";
import { campaignStep } from "@/utils/campaignPlan";
import { followContacts, loadCurrentBatch, saveBatch, type DraftBatch } from "@/utils/draftStore";
import { loadTemplate } from "@/utils/profileStore";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { CONTACT_FIELDS, type ContactField, type ValidContact, groupByCompany, infoMessage, locationNote, warningMessage } from "@/utils/contactRules";
import { countryMainLabel, ianaZone, localWindowText, zoneChoices, zoneCity, zoneLine } from "@/utils/timeZones";
import { loadSendSettings } from "@/utils/settings";
import type { SendWindow } from "@/shared/limits";
import { FIELD_LABELS, ROLE_LABELS, type ColumnRole, type Mapping, detectMapping, headerSignature, roleOf, setRole, withRequired } from "@/utils/columnMapping";
import { suggestMapping } from "@/utils/columnSuggest";
import { firstFinishedEmail } from "@/utils/readyPreview";
import { loadFirstEmailSignature, loadPreferences } from "@/utils/profileStore";
import { optOutLineOf } from "@/utils/preferences";
import { loadGeminiKey } from "@/utils/settings";
import type { EmailTemplate } from "@/utils/template";
import {
  type Preview,
  type PreviewRow,
  buildPreview,
  contactsToImport,
  displayName,
  formatShortDate,
  rejectedRows,
  rowNotes,
  sheetNotes,
  UPDATABLE_LABELS,
  withSheetResults,
  fixFor,
  fixRow,
  type RowFix,
} from "@/utils/contactImport";
import { DropZone } from "@/components/DropZone";
import {
  type Contact,
  type ContactList,
  StorageFullError,
  deleteList,
  KEPT_LIST_NAME,
  listCsvRows,
  listsByEmail,
  onlyInList,
  renameList,
  loadAllContacts,
  loadContacts,
  loadLists,
  loadRememberedMapping,
  rememberMapping,
  saveImport,
  type ImportResult,
  saveSheetCheck,
  setSelected,
  startCampaignWithList,
  withDefaultZone,
} from "@/utils/contacts";
import { NOT_CONNECTED_MESSAGE, type SheetCheckOutcome, UNSUPPORTED_MESSAGE, checkAgainstSheet } from "@/utils/sheetCheck";
import { SenderErrorMessage } from "@/components/SenderErrorMessage";
import { type AddExclusionOutcome, addDoNotContact } from "@/utils/exclusions";
import { CSV_LIMITS, DELIMITERS, type Delimiter, ENCODING_NOTICE, type CsvTable, parseCsv, readCsvFile, toCsv } from "@/utils/csv";

/** M4 design §7: choose a file, map columns, preview, import; then manage lists. */

interface Draft {
  fileName: string;
  name: string;
  text: string;
  encoding: "utf-8" | "windows-1252";
  table: CsvTable;
  mapping: Mapping;
  emailFromValues: boolean;
  /** Text in the default time zone box; "" = Sheet fallback (§3.2). */
  defaultTimeZone: string;
  size: number;
  /** The file's own headers (a column added by an inline fix isn't remembered). */
  fileHeaders: string[];
  /** Code matching was sure; otherwise the AI is asked once for a suggestion (flexible files). */
  confident: boolean;
  /** "asking" while the AI works; "suggested" when its mapping is shown; "failed" with a message. */
  ai?: { state: "asking" } | { state: "suggested" } | { state: "failed"; message: string };
  /** Import option for ready-made emails: the bodies already end with your signature. */
  ownSignature: boolean;
  /** Import option: these ready-made emails are follow-ups to people already emailed (utils/followUps.ts). */
  followUp: boolean;
  /** Import option: these ready-made emails are warm weekend notes (sender 1.14.0). */
  weekendNote: boolean;
}

type Stage = { kind: "lists" } | { kind: "map"; draft: Draft } | { kind: "preview"; draft: Draft; preview: Preview } | { kind: "done"; result: ImportResult; rejected: string[][] } | { kind: "list"; listId: string };

const DELIMITER_LABELS: Record<Delimiter, string> = { ",": "Comma (,)", ";": "Semicolon (;)", "\t": "Tab" };
const PAGE = 200;

export function ContactsApp() {
  const [stage, setStage] = useState<Stage>({ kind: "lists" });
  const [lists, setLists] = useState<ContactList[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => setLists(await loadLists()), []);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const onListsChanged = async (deleted?: string) => {
    await refresh();
    if (deleted && stage.kind === "list" && stage.listId === deleted) setStage({ kind: "lists" });
  };

  // Not sure about the columns: ask the AI once for a suggestion; the user confirms it (or changes it) like any other.
  const mapDraft = stage.kind === "map" ? stage.draft : null;
  useEffect(() => {
    if (!mapDraft || mapDraft.confident || mapDraft.ai) return;
    const { table, mapping } = mapDraft;
    setStage({ kind: "map", draft: { ...mapDraft, ai: { state: "asking" } } });
    void (async () => {
      const failed = { ok: false as const, message: "Couldn't get a suggestion from the AI: match the columns yourself." };
      const r = await suggestMapping(table.headers, table.rows.map((x) => x.cells), (await loadGeminiKey().catch(() => "")) || undefined).catch(() => failed);
      setStage((now) => {
        if (now.kind !== "map" || now.draft.table !== table || now.draft.ai?.state !== "asking") return now;
        // A column the user already changed wins over the suggestion.
        if (r.ok && now.draft.mapping === mapping) return { kind: "map", draft: { ...now.draft, mapping: r.mapping, emailFromValues: false, ai: { state: "suggested" } } };
        return { kind: "map", draft: { ...now.draft, ai: r.ok ? { state: "suggested" } : { state: "failed", message: r.message } } };
      });
    })();
  }, [mapDraft]);

  const goHome = () => {
    setError(null);
    setStage({ kind: "lists" });
    void refresh();
  };

  return (
    <main className="wide">
      <PageHeader title="Contacts" hint="Your lists stay in this browser." />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {stage.kind === "lists" && (
        <>
          <Lists lists={lists} onOpen={(listId) => setStage({ kind: "list", listId })} onChanged={onListsChanged} />
          <ChooseFile
            onReady={(draft) => {
              setError(null);
              setStage({ kind: "map", draft });
            }}
            onError={setError}
          />
          <DoNotContact />
        </>
      )}
      {stage.kind === "map" && (
        <MapColumns
          draft={stage.draft}
          onBack={goHome}
          onReplace={(draft) => setStage({ kind: "map", draft })}
          onError={setError}
          onChange={(draft) => setStage({ kind: "map", draft })}
          onPreview={async (draft) => {
            const preview = buildPreview(draft.table, draft.mapping, await loadAllContacts());
            setStage({ kind: "preview", draft, preview });
          }}
        />
      )}
      {stage.kind === "preview" && (
        <PreviewStep
          draft={stage.draft}
          preview={stage.preview}
          onBack={() => setStage({ kind: "map", draft: stage.draft })}
          onFix={async (row, field, value) => {
            const fixed = fixRow(stage.draft.table, stage.draft.mapping, row, field, value);
            const draft = { ...stage.draft, ...fixed };
            setStage({ kind: "preview", draft, preview: buildPreview(draft.table, draft.mapping, await loadAllContacts()) });
          }}
          onImport={async (preview, outcome, ownSignature, followUp, weekendNote) => {
            setError(null);
            const { draft } = stage;
            try {
              const result = await saveImport({
                name: draft.name,
                fileName: draft.fileName,
                contacts: contactsToImport(preview),
                rejected: preview.counts.rejected,
                ...(ownSignature ? { ownSignature: true } : {}),
                ...(followUp ? { followUp: true } : {}),
                ...(weekendNote ? { weekendNote: true } : {}),
                ...(ianaZone(draft.defaultTimeZone) ? { defaultTimeZone: ianaZone(draft.defaultTimeZone)! } : {}),
                ...(outcome && {
                  sheet: outcome.matches,
                  sheetCheck: { state: outcome.state, checked: outcome.checked.size, ...(outcome.state === "never" ? {} : { at: new Date().toISOString() }) },
                }),
              });
              await rememberMapping(headerSignature(draft.fileHeaders), draft.mapping, draft.fileHeaders).catch(() => undefined);
              // Follow-ups: read who was emailed when, so the campaign can tell who's due (best effort; checked again before queueing).
              if (followUp || weekendNote) await refreshFollowUpFacts().catch(() => null);
              if (result.moved.length) {
                // Drafts in preparation follow the updated contacts.
                const [batch, template] = await Promise.all([loadCurrentBatch(), loadTemplate()]);
                if (batch) {
                  const next = followContacts(batch, result.moved, template);
                  if (next !== batch) await saveBatch(next);
                }
              }
              setStage({ kind: "done", result, rejected: rejectedRows(draft.table, preview) });
              await refresh();
            } catch (e) {
              setError(e instanceof StorageFullError ? e.message : "Couldn't save the contacts. Try again.");
            }
          }}
        />
      )}
      {stage.kind === "done" && <Done result={stage.result} rejected={stage.rejected} onHome={goHome} onOpen={() => setStage({ kind: "list", listId: stage.result.list.id })} />}
      {stage.kind === "list" && (
        <div className="panes">
          <div className="pane-list">
            <Lists lists={lists} selected={stage.listId} onOpen={(listId) => setStage({ kind: "list", listId })} onChanged={onListsChanged} />
          </div>
          <div className="pane-detail">
            <ListView key={stage.listId} listId={stage.listId} onBack={goHome} />
          </div>
        </div>
      )}
    </main>
  );
}

const IMPORT_STEPS = ["File", "Match columns", "Check", "Done"];

/** Import as four steps (UX redesign §4): file → match columns → check → done. */
function ImportSteps({ at }: { at: number }) {
  return <Stepper label="Import steps" steps={IMPORT_STEPS.map((title, i) => ({ title, hint: "", state: i < at ? "done" : i === at ? "current" : "todo" }))} />;
}

const TEMPLATE_HINT = (
  <>
    CSV, up to {CSV_LIMITS.maxBytes / (1024 * 1024)} MB · Download template:{" "}
    <a href="/contacts-template.csv" download="striker-contacts-template.csv">
      Contacts only
    </a>{" "}
    ·{" "}
    <a href="/ready-emails-template.csv" download="striker-ready-emails-template.csv">
      Ready-made emails
    </a>
  </>
);

/** Reads a CSV into an import draft (remembered or detected column matches). */
async function readDraft(file: File): Promise<{ ok: true; draft: Draft } | { ok: false; message: string }> {
  const r = await readCsvFile(file);
  if (!r.ok) return { ok: false, message: r.error.message };
  if (!("table" in r) || !r.text || !r.encoding) return { ok: false, message: "Couldn't read this file." };
  const remembered = await loadRememberedMapping(headerSignature(r.table.headers), r.table.headers);
  const detected = detectMapping(r.table.headers, r.table.rows.map((x) => x.cells));
  return {
    ok: true,
    draft: {
      fileName: file.name,
      name: file.name.replace(/\.csv$/i, ""),
      text: r.text,
      encoding: r.encoding,
      table: r.table,
      mapping: remembered ? withRequired(remembered, detected.mapping) : detected.mapping,
      emailFromValues: remembered ? false : detected.emailFromValues,
      defaultTimeZone: "",
      size: file.size,
      fileHeaders: r.table.headers,
      confident: !!remembered || detected.confident,
      ownSignature: false,
      followUp: false,
      weekendNote: false,
    },
  };
}

function ChooseFile({ onReady, onError }: { onReady: (d: Draft) => void; onError: (m: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  const choose = async (file: File) => {
    setBusy(true);
    onError(null);
    try {
      const r = await readDraft(file);
      if (r.ok) onReady(r.draft);
      else onError(r.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-labelledby="import-h">
      <h2 id="import-h">Import contacts</h2>
      <ImportSteps at={0} />
      <p>Choose a CSV file with an email address and a first name on each row.</p>
      <DropZone label="CSV file" kind="CSV" accept=".csv,text/csv" hint={TEMPLATE_HINT} busy={busy} disabled={busy} onFile={(f) => void choose(f)} />
    </section>
  );
}

function MapColumns({
  draft,
  onBack,
  onChange,
  onPreview,
  onReplace,
  onError,
}: {
  draft: Draft;
  onBack: () => void;
  onChange: (d: Draft) => void;
  onPreview: (d: Draft) => Promise<void>;
  onReplace: (d: Draft) => void;
  onError: (m: string | null) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const { table, mapping } = draft;
  const samples = (col: number) =>
    table.rows
      .map((r) => r.cells[col]?.trim() ?? "")
      .filter(Boolean)
      .slice(0, 2);

  const changeDelimiter = (d: Delimiter) => {
    const r = parseCsv(draft.text, d);
    if (!r.ok) return setError(r.error.message);
    setError(null);
    const detected = detectMapping(r.table.headers, r.table.rows.map((x) => x.cells));
    const { ai: _ai, ...rest } = draft;
    onChange({ ...rest, table: r.table, mapping: detected.mapping, emailFromValues: detected.emailFromValues, fileHeaders: r.table.headers, confident: detected.confident });
  };
  const writing = useWritingContext();
  const finished = writing ? firstFinishedEmail(table, mapping, { ...writing, ownSignature: draft.ownSignature }) : null;
  const readyRows = mapping.subject !== undefined || mapping.body !== undefined;


  const badZone = draft.defaultTimeZone.trim() !== "" && !ianaZone(draft.defaultTimeZone);
  const noName = mapping.firstName === undefined && mapping.fullName === undefined;

  return (
    <section aria-labelledby="map-h">
      <h2 id="map-h">Match the columns</h2>
      <ImportSteps at={1} />
      <DropZone
        label="CSV file"
        kind="CSV"
        accept=".csv,text/csv"
        hint={TEMPLATE_HINT}
        chosen={{ name: draft.fileName, size: draft.size, detail: `${table.rows.length.toLocaleString("en-US")} ${table.rows.length === 1 ? "row" : "rows"}` }}
        onFile={(f) =>
          void readDraft(f).then((r) => {
            if (r.ok) {
              onError(null);
              onReplace(r.draft);
            } else onError(r.message);
          })
        }
        onRemove={onBack}
      />
      <p>Check that each column went to the right place. Email and First name are needed.</p>
      {draft.encoding === "windows-1252" && (
        <div className="notice" role="note">
          {ENCODING_NOTICE}
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {draft.ai?.state === "asking" && (
        <p className="muted" role="status" aria-busy="true">
          Some columns aren't clear: asking the AI to suggest a match…
        </p>
      )}
      {draft.ai?.state === "suggested" && (
        <div className="notice" role="note" aria-label="AI suggestion">
          Suggested by the AI from your headers and first rows. Check it, and change any column below.
        </div>
      )}
      {draft.ai?.state === "failed" && <p className="muted">{draft.ai.message}</p>}
      <table className="grid">
        <thead>
          <tr>
            <th scope="col">Your column</th>
            <th scope="col">First rows</th>
            <th scope="col">Goes to</th>
          </tr>
        </thead>
        <tbody>
          {table.headers.map((h, col) => {
            const field = roleOf(mapping, col);
            return (
              <tr key={col}>
                <th scope="row">{h}</th>
                <td className="muted">{samples(col).join(", ")}</td>
                <td>
                  <select
                    aria-label={`Field for column ${h}`}
                    value={field ?? ""}
                    onChange={(e) => {
                      const next = setRole(mapping, col, (e.target.value || null) as ColumnRole | null);
                      onChange({ ...draft, mapping: next, emailFromValues: draft.emailFromValues && next.email === mapping.email });
                    }}
                  >
                    <option value="">Don't import</option>
                    {CONTACT_FIELDS.map((f) => (
                      <option key={f} value={f}>
                        {FIELD_LABELS[f]}
                        {REQUIRED_FIELDS.includes(f) ? " (needed)" : ""}
                      </option>
                    ))}
                    <option value="bodyMore">{ROLE_LABELS.bodyMore}</option>
                    <option value="keep">{ROLE_LABELS.keep}</option>
                  </select>
                  {field === "email" && draft.emailFromValues && <span className="muted"> found from the values</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {mapping.email === undefined && <p className="warning">Choose the column with email addresses.</p>}
      {noName && <p className="warning">No column goes to First name. You can type names in the next step; without one an email starts with “Hello,”.</p>}
      {mapping.fullName !== undefined && mapping.firstName === undefined && mapping.lastName === undefined && (
        <p className="muted">Full names are kept as written; Striker doesn't split them.</p>
      )}
      {readyRows && (
        <section className="card" aria-labelledby="first-email-h">
          <h3 id="first-email-h">First email, exactly as it will be sent</h3>
          {finished ? (
            <>
              <p className="muted small">
                Row {finished.row} · to {finished.to}
              </p>
              <p>
                <strong>Subject:</strong> {finished.subject}
              </p>
              <pre className="preview" aria-label="First email">
                {finished.body}
              </pre>
              {finished.problem && <p className="warning">{finished.problem}</p>}
              {finished.formatted && <p className="muted small">Its body was one block: Striker split it into paragraphs without changing a word. You can undo this per email in Review.</p>}
            </>
          ) : (
            <p className="muted">No row has both a subject and a body with these columns yet: rows without them get an email written by Striker.</p>
          )}
          <label className="check">
            <input type="checkbox" checked={draft.ownSignature} onChange={(e) => onChange({ ...draft, ownSignature: e.target.checked })} /> My bodies already include my signature
          </label>
          <label className="check">
            <input type="checkbox" checked={draft.followUp} onChange={(e) => onChange({ ...draft, followUp: e.target.checked, weekendNote: e.target.checked ? false : draft.weekendNote })} /> These are follow-ups to people I've already emailed
          </label>
          {draft.followUp && <FollowUpWaitNote />}
          <label className="check">
            <input type="checkbox" checked={draft.weekendNote} onChange={(e) => onChange({ ...draft, weekendNote: e.target.checked, followUp: e.target.checked ? false : draft.followUp })} /> These are warm weekend notes
          </label>
          {draft.weekendNote && (
            <p className="muted small">
              For people you've already emailed. Each goes only on Saturday or Sunday, 10:00–16:00 in their time zone, at least 2 business days after their last email; if a weekend passes, it waits for the next one (you can cancel it). Nobody gets more than 3 emails, and people who replied, opted out, bounced or are “Not now” are left out.
            </p>
          )}
          <p className="muted small">Nothing is sent from here: every email still waits for your approval in Review.</p>
        </section>
      )}
      <details>
        <summary>Details</summary>
        <label htmlFor="list-name">List name</label>
        <input id="list-name" type="text" value={draft.name} onChange={(e) => onChange({ ...draft, name: e.target.value })} />
        <label htmlFor="delimiter">Columns are separated by</label>
        <select id="delimiter" value={table.delimiter} onChange={(e) => changeDelimiter(e.target.value as Delimiter)}>
          {DELIMITERS.map((d) => (
            <option key={d} value={d}>
              {DELIMITER_LABELS[d]}
            </option>
          ))}
        </select>
        <DefaultZonePicker value={draft.defaultTimeZone} onChange={(defaultTimeZone) => onChange({ ...draft, defaultTimeZone })} />
      </details>
      <StepFooter
        back={{ onClick: onBack, label: "Cancel" }}
        next={{
          label: `Next: Check ${table.rows.length.toLocaleString("en-US")} ${table.rows.length === 1 ? "row" : "rows"}`,
          onClick: () => void onPreview(draft),
          ...(draft.ai?.state === "asking" ? { blocked: "Waiting for the AI's suggestion…" } : mapping.email === undefined ? { blocked: "Choose the column with email addresses first." } : badZone ? { blocked: "The default time zone under Details isn't one Striker knows: pick one from the list or clear it." } : {}),
        }}
      />
    </section>
  );
}

type Check = { kind: "checking"; checked: number; total: number } | { kind: "finished"; outcome: SheetCheckOutcome };

/** Runs checkContacts for the valid rows and keeps the progress (§5.4). */
function useSheetCheck(emails: readonly string[]) {
  const [check, setCheck] = useState<Check | null>(null);
  const run = useCallback(async () => {
    if (emails.length === 0) return setCheck(null);
    setCheck({ kind: "checking", checked: 0, total: new Set(emails).size });
    const outcome = await checkAgainstSheet(emails, (checked, total) => setCheck({ kind: "checking", checked, total }));
    setCheck({ kind: "finished", outcome });
  }, [emails]);
  return { check, run };
}

function SheetCheckStatus({ check, onRetry }: { check: Check | null; onRetry: () => void }) {
  if (check === null) return null;
  if (check.kind === "checking") {
    return (
      <p className="muted" role="status" aria-busy="true">
        Checking against your Sheet… {check.checked.toLocaleString("en-US")} of {check.total.toLocaleString("en-US")}
      </p>
    );
  }
  const o = check.outcome;
  if (o.notConnected) return <p className="warning">{NOT_CONNECTED_MESSAGE}</p>;
  if (o.state === "unsupported") return <p className="warning">{UNSUPPORTED_MESSAGE}</p>;
  if (o.state === "done") return <p className="status">Checked against your Sheet: do-not-contact list and earlier emails.</p>;
  return (
    <div className="warning">
      <p>
        {o.checked.size > 0
          ? `Checked ${o.checked.size.toLocaleString("en-US")} of ${o.total.toLocaleString("en-US")} against your Sheet. The rest weren't checked for the do-not-contact list and earlier emails.`
          : "Couldn't check these contacts against your Sheet for the do-not-contact list and earlier emails."}
      </p>
      {o.error && <SenderErrorMessage error={o.error} />}
      <button type="button" onClick={onRetry}>
        Check again
      </button>
    </div>
  );
}

/** One row that needs a fix, with the fix right there (UX redesign §4). */
function FixRowItem({ r, onFix }: { r: PreviewRow; onFix: (row: number, field: RowFix["field"], value: string) => Promise<void> }) {
  const field = fixFor(r);
  const [value, setValue] = useState(field === "email" ? (r.input.email ?? "").trim() : "");
  const why = !r.verdict.ok ? rejectMessage(r.verdict.reject, r.input.email ?? "") : "No first name.";
  const label = field === "email" ? `Email for row ${r.row}` : `First name for row ${r.row}`;
  return (
    <li>
      <span className="muted">Row {r.row}</span> <strong className="wrap">{r.input.email?.trim() || "(no email)"}</strong> <span className="warning">{why}</span>
      {field ? (
        <form
          className="hstack"
          onSubmit={(e) => {
            e.preventDefault();
            if (value.trim()) void onFix(r.row, field, value);
          }}
        >
          <label htmlFor={`fix-${r.row}`} className="sr-only">
            {label}
          </label>
          <input id={`fix-${r.row}`} type="text" placeholder={field === "email" ? "name@company.com" : "First name"} value={value} onChange={(e) => setValue(e.target.value)} />
          <button type="submit" className="sm">
            Save
          </button>
          {field === "firstName" && <span className="muted small">or leave it: the email starts with “Hello,”.</span>}
        </form>
      ) : (
        <span className="muted"> Won't be imported.</span>
      )}
    </li>
  );
}

function PreviewStep({
  draft,
  preview: base,
  onBack,
  onFix,
  onImport,
}: {
  draft: Draft;
  preview: Preview;
  onBack: () => void;
  onFix: (row: number, field: RowFix["field"], value: string) => Promise<void>;
  onImport: (preview: Preview, outcome: SheetCheckOutcome | null, ownSignature: boolean, followUp: boolean, weekendNote: boolean) => Promise<void>;
}) {
  const [shown, setShown] = useState(PAGE);
  const [busy, setBusy] = useState(false);
  const emails = useMemo(() => contactsToImport(base).map((c) => c.email), [base]);
  const { check, run } = useSheetCheck(emails);
  useEffect(() => {
    void run();
  }, [run]);
  const outcome = check?.kind === "finished" ? check.outcome : null;
  const preview = useMemo(() => (outcome ? withSheetResults(base, outcome.matches) : base), [base, outcome]);
  const c = preview.counts;
  const importable = c.ready + c.warned;
  const fresh = importable - c.updated - c.unchanged;
  const updates = preview.rows.filter((r) => r.update?.changes.length);
  const fixes = preview.rows.filter((r) => !r.verdict.ok || fixFor(r) !== null);
  const checking = check?.kind === "checking";
  const ctx = useZoneContext();
  const into = draft.name.trim() || "Contacts";
  const valid = preview.rows.flatMap((r) => (r.verdict.ok ? [r.verdict.contact] : []));
  const readyCount = valid.filter((v) => v.ready).length;
  const halfReady = valid.filter((v) => v.readyMissing).length;
  return (
    <section aria-labelledby="preview-h">
      <h2 id="preview-h">Check</h2>
      <ImportSteps at={2} />
      <p>{fixes.length ? "Fix the rows marked below, or import without them." : "Everything looks right: import when you're ready."}</p>
      <p className="status-line">
        {importable} ready
        {fixes.length > 0 && ` · ${fixes.length} need a fix`}
        {c.updated > 0 && ` · ${c.updated} ${c.updated === 1 ? "contact" : "contacts"} will be updated`}
        {outcome && outcome.checked.size > 0 && (c.excluded > 0 || c.prior > 0) && ` · ${c.excluded} on your do-not-contact list · ${c.prior} already contacted`}
      </p>
      {c.updated > 0 && (
        <div className="notice" role="note" aria-label="Updates">
          <strong>
            {c.updated} {c.updated === 1 ? "contact" : "contacts"} will be updated
          </strong>{" "}
          with the data in this file{c.unchanged ? `; ${c.unchanged} already saved with nothing new` : ""}. They're added to this list too and keep their ticks.
          <ul>
            {updates.slice(0, 5).map((r) => (
              <li key={r.row}>
                {r.verdict.ok && r.verdict.contact.emailRaw}:{" "}
                {r.update!.changes.map((ch) => `${UPDATABLE_LABELS[ch.field]} ${ch.from ? `"${ch.from}"` : "blank"} → ${ch.to ? `"${ch.to}"` : "blank"}`).join("; ")}
              </li>
            ))}
          </ul>
          {updates.length > 5 && <p className="muted">and {updates.length - 5} more (see Details).</p>}
        </div>
      )}
      {(readyCount > 0 || halfReady > 0) && (
        <div className="notice" role="note" aria-label="Ready-made emails">
          {readyCount > 0 && (
            <strong>
              {readyCount} ready-made {readyCount === 1 ? "email" : "emails"} found
            </strong>
          )}
          {readyCount > 0 && <span> (Subject and Body columns). A campaign with this list skips Write and opens Review with them; {"{first_name}"} and other placeholders are still filled in.</span>}
          {halfReady > 0 && (
            <p className="muted">
              {halfReady} {halfReady === 1 ? "row has" : "rows have"} only a subject or only a body: Striker writes {halfReady === 1 ? "that email" : "those emails"}, and Review says which.
            </p>
          )}
          {readyCount > 0 && <p className="muted small">{draft.ownSignature ? "Your bodies already include your signature: Striker doesn't add it." : "Your signature is added after each body."}</p>}
        </div>
      )}
      <SheetCheckStatus check={check} onRetry={() => void run()} />
      {(draft.followUp || draft.weekendNote) && readyCount > 0 ? (
        <p className="muted">{draft.weekendNote ? "Weekend notes" : "Follow-ups"}: people you've already emailed stay ticked, and their first emails stay as they were. People on your do-not-contact list can't be selected.</p>
      ) : (
        (c.excluded > 0 || c.prior > 0) && <p className="muted">People on your do-not-contact list are imported but can't be selected. People already contacted are imported unselected.</p>
      )}
      {fixes.length > 0 && (
        <ul className="fix-rows" aria-label="Rows that need a fix">
          {fixes.slice(0, shown).map((r) => (
            <FixRowItem key={`${r.row}-${r.input.email ?? ""}-${r.input.firstName ?? ""}`} r={r} onFix={onFix} />
          ))}
        </ul>
      )}
      <details>
        <summary>Details</summary>
        <ZoneSummary rows={preview.rows} defaultZone={ianaZone(draft.defaultTimeZone) ?? undefined} ctx={ctx} />
        <PreviewTable rows={preview.rows.slice(0, shown)} defaultZone={ianaZone(draft.defaultTimeZone) ?? undefined} ctx={ctx} />
        {preview.rows.length > shown && (
          <button type="button" onClick={() => setShown(shown + PAGE)}>
            Show more ({preview.rows.length - shown} left)
          </button>
        )}
      </details>
      <StepFooter
        back={{ onClick: onBack }}
        next={{
          label: c.updated + c.unchanged > 0 && !draft.followUp && !draft.weekendNote ? `Next: Import ${fresh}, update ${c.updated + c.unchanged}` : `Next: Import ${importable} ${importable === 1 ? "contact" : "contacts"}`,
          busy: busy || checking,
          onClick: async () => {
            setBusy(true);
            try {
              await onImport(preview, outcome, draft.ownSignature && readyCount > 0, draft.followUp && readyCount > 0, draft.weekendNote && readyCount > 0);
            } finally {
              setBusy(false);
            }
          },
          ...(importable === 0 ? { blocked: "No row can be imported yet: fix the rows marked above." } : {}),
        }}
      />
      <p className="muted small">Into the list “{into}”.</p>
    </section>
  );
}

function PreviewTable({ rows, defaultZone, ctx }: { rows: PreviewRow[]; defaultZone?: string; ctx: ZoneContext | null }) {
  return (
    <table className="grid">
      <thead>
        <tr>
          <th scope="col">Row</th>
          <th scope="col">Result</th>
          <th scope="col">Email</th>
          <th scope="col">Name</th>
          <th scope="col">Company</th>
          <th scope="col">Time zone</th>
          <th scope="col">Notes</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const v = r.verdict;
          const verdict = !v.ok ? "Rejected" : v.contact.warnings.length ? "Warning" : "Ready";
          return (
            <tr key={r.row} className={v.ok ? undefined : "rejected"}>
              <td>{r.row}</td>
              <td>{verdict}</td>
              <td className="wrap">{r.input.email?.trim()}</td>
              <td>{v.ok ? displayName(v.contact) : ""}</td>
              <td>{v.ok ? v.contact.company ?? "" : ""}</td>
              <td>{v.ok && <ZoneCell contact={withDefaultZone(v.contact, defaultZone)} ctx={ctx} />}</td>
              <td>
                <Notes notes={rowNotes(r)} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Notes({ notes }: { notes: string[] }) {
  if (notes.length === 0) return null;
  if (notes.length === 1) return <>{notes[0]}</>;
  return (
    <ul className="notes">
      {notes.map((n) => (
        <li key={n}>{n}</li>
      ))}
    </ul>
  );
}

function downloadCsv(rows: string[][], fileName: string) {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/**
 * The next step after importing or opening a list: a new campaign with only
 * this list ticked, opened on step 2 (Write), or on Review when everyone
 * picked has a ready-made email from the file. While another campaign is in
 * preparation, it opens that one instead, since only one is prepared at a time.
 */
export function StartCampaignButton({ listId }: { listId: string }) {
  const [batch, setBatch] = useState<DraftBatch | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    void loadCurrentBatch().then(setBatch);
  }, []);
  if (batch === undefined) return null;
  if (batch) {
    return (
      <>
        <button type="button" className="primary" onClick={() => void openApp(ROUTES.current(campaignStep(batch)))}>
          Open the campaign in preparation
        </button>
        <span className="muted">Finish or delete it to start one with this list.</span>
      </>
    );
  }
  return (
    <>
      <button
        type="button"
        className="primary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const picked = await startCampaignWithList(listId);
            if (picked === 0) setNote("Nobody in this list can get an email yet: they're on your do-not-contact list or already contacted. Open the list to pick contacts.");
            // Ready-made emails for everyone picked: straight to Review with them.
            else if (await startReadyBatch()) await openApp(ROUTES.current("review"));
            // Follow-ups nobody is due for yet: the Contacts step says who and from when.
            else await openApp(ROUTES.current((await loadLists()).find((l) => l.id === listId && (l.followUp || l.weekendNote)) ? "recipients" : "write"));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Icon name="send" /> Start a campaign with this list
      </button>
      {note && (
        <p className="warning" role="status">
          {note}
        </p>
      )}
    </>
  );
}

function Done({ result, rejected, onHome, onOpen }: { result: ImportResult; rejected: string[][]; onHome: () => void; onOpen: () => void }) {
  const { list, added, updated } = result;
  const n = (k: number) => `${k} ${k === 1 ? "contact" : "contacts"}`;
  return (
    <section aria-labelledby="done-h">
      <h2 id="done-h">Done</h2>
      <ImportSteps at={4} />
      <p className="status" role="status">
        {updated
          ? `${n(list.counts.imported)} in "${list.name}": ${added} new, ${updated} already in other lists (updated there too).`
          : `${n(added)} imported into "${list.name}".`}
        {list.counts.rejected > 0 && ` ${list.counts.rejected} rejected rows were not imported.`}
      </p>
      <div className="hstack" style={{ marginTop: 12 }}>
        <StartCampaignButton listId={list.id} />
        <button type="button" onClick={onOpen}>
          Open the list
        </button>
        <button type="button" onClick={onHome}>
          All lists
        </button>
      </div>
      {rejected.length > 1 && (
        <details>
          <summary>Details</summary>
          <p>Fix the rejected rows in a spreadsheet and import them as a new list.</p>
          <button type="button" onClick={() => downloadCsv(rejected, `${list.name} - rejected rows.csv`)}>
            Download rejected rows (CSV)
          </button>
        </details>
      )}
    </section>
  );
}

function sheetState(list: ContactList): [ChipTone, string] {
  switch (list.sheetCheck.state) {
    case "never":
      return ["gray", "Not checked against your Sheet yet"];
    case "partial":
      return ["yellow", `Checked ${list.sheetCheck.checked} of ${list.counts.imported} against your Sheet`];
    case "done":
      return ["green", `Checked against your Sheet on ${formatShortDate(list.sheetCheck.at)}`];
    case "unsupported":
      return ["yellow", "Not checked: update your sender to check against your Sheet"];
  }
}


function Lists({ lists, onOpen, onChanged, selected }: { lists: ContactList[] | null; onOpen: (id: string) => void; onChanged: (deleted?: string) => Promise<void>; selected?: string }) {
  const [renaming, setRenaming] = useState<ContactList | null>(null);
  const [deleting, setDeleting] = useState<{ list: ContactList; onlyHere: number } | null>(null);
  if (lists === null) return <p aria-busy="true">Loading…</p>;
  if (lists.length === 0) return <EmptyState title="No contacts yet." text="Import a CSV to start." />;
  const total = lists.reduce((n, l) => n + l.counts.imported, 0);
  return (
    <section aria-labelledby="lists-h">
      <div className="hstack">
        <h2 id="lists-h">Your lists</h2>
        <span className="muted">
          {lists.length} {lists.length === 1 ? "list" : "lists"} · {total} {total === 1 ? "contact" : "contacts"}
        </span>
      </div>
      <ul className="rows lists" aria-label="Your lists">
        {lists.map((l) => (
          <li key={l.id} className={`clickable${selected === l.id ? " is-selected" : ""}`} onClick={() => onOpen(l.id)}>
            <button type="button" className="row-open" aria-current={selected === l.id ? "true" : undefined} onClick={(e) => (e.stopPropagation(), onOpen(l.id))}>
              <Avatar name={l.name} />
              <span className="row-main">
                <strong>{l.name}</strong>
                <span className="cell-sub">
                  {l.counts.imported} {l.counts.imported === 1 ? "contact" : "contacts"} · {formatShortDate(l.importedAt)}
                </span>
              </span>
            </button>
            <RowMenu
              label={`Actions for ${l.name}`}
              items={[
                { label: "Rename", onSelect: () => setRenaming(l) },
                { label: "Export CSV", onSelect: () => void loadContacts(l.id).then((cs) => downloadCsv(listCsvRows(cs), `${l.name}.csv`)) },
                { label: "Delete list", danger: true, onSelect: () => void onlyInList(l.id).then((onlyHere) => setDeleting({ list: l, onlyHere })) },
              ]}
            />
          </li>
        ))}
      </ul>
      {renaming && (
        <RenameDialog
          list={renaming}
          onClose={() => setRenaming(null)}
          onSaved={async () => {
            setRenaming(null);
            await onChanged();
          }}
        />
      )}
      {deleting && (
        <DeleteListDialog
          list={deleting.list}
          onlyHere={deleting.onlyHere}
          onClose={() => setDeleting(null)}
          onDeleted={async () => {
            const id = deleting.list.id;
            setDeleting(null);
            await onChanged(id);
          }}
        />
      )}
    </section>
  );
}

function RenameDialog({ list, onClose, onSaved }: { list: ContactList; onClose: () => void; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(list.name);
  const id = useId();
  const save = async () => {
    if (await renameList(list.id, name)) await onSaved();
  };
  return (
    <Dialog
      title="Rename list"
      onClose={onClose}
      actions={
        <>
          <button type="button" className="primary" disabled={!name.trim()} onClick={() => void save()}>
            Save name
          </button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </>
      }
    >
      <label htmlFor={id}>List name</label>
      <input id={id} type="text" value={name} maxLength={80} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void save()} />
    </Dialog>
  );
}

function DeleteListDialog({ list, onlyHere, onClose, onDeleted }: { list: ContactList; onlyHere: number; onClose: () => void; onDeleted: () => Promise<void> }) {
  const [removeOnlyHere, setRemoveOnlyHere] = useState(false);
  const [busy, setBusy] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      title={`Delete "${list.name}"?`}
      busy={busy}
      initialFocus={cancel}
      onClose={onClose}
      actions={
        <>
          <button
            type="button"
            className="danger solid"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await deleteList(list.id, { removeOnlyHere });
                await onDeleted();
              } finally {
                setBusy(false);
              }
            }}
          >
            Delete list
          </button>
          <button type="button" ref={cancel} onClick={onClose}>
            Cancel
          </button>
        </>
      }
    >
      <p>The list goes from this browser. Your Sheet's do-not-contact and already-contacted records don't change.</p>
      {onlyHere > 0 ? (
        <>
          <label className="check">
            <input type="checkbox" checked={removeOnlyHere} onChange={(e) => setRemoveOnlyHere(e.target.checked)} /> Also remove contacts that aren't in any other list
          </label>
          <p className="muted">
            {onlyHere} {onlyHere === 1 ? "contact is" : "contacts are"} only in this list.{" "}
            {removeOnlyHere ? "They'll be removed." : `They'll be kept in "${KEPT_LIST_NAME}".`}
          </p>
        </>
      ) : (
        <p className="muted">Everyone in it is also in another list, so no contact is removed.</p>
      )}
    </Dialog>
  );
}

/** Sheet facts and the personal-address note as short chips. */
function statusChips(c: Contact, notNowDays: number): [ChipTone, string, string][] {
  const out: [ChipTone, string, string][] = [];
  if (c.sheet?.excluded) out.push(["red", "Do not contact", "On your do-not-contact list."]);
  if (c.sheet?.prior === "sent") out.push(["gray", "Already emailed", sheetNotes(c.sheet, notNowDays).find((n) => n.startsWith("Already emailed")) ?? "Already emailed."]);
  if (c.sheet?.prior === "queued") out.push(["blue", "Queued", "Already queued in your Sheet."]);
  if (c.sheet?.prior === "uncertain") out.push(["yellow", "Check Gmail", "An earlier email may have gone out: check Gmail Sent."]);
  if (c.info.includes("personal_address")) out.push(["gray", "Personal address", infoMessage("personal_address", c)]);
  return out;
}

function ListView({ listId, onBack }: { listId: string; onBack: () => void }) {
  const [list, setList] = useState<ContactList | null>(null);
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [others, setOthers] = useState<Map<string, ContactList[]>>(new Map());
  const [companies, setCompanies] = useState<Map<string, { label: string; size: number }>>(new Map());
  const [shown, setShown] = useState(PAGE);
  const [check, setCheck] = useState<Check | null>(null);
  const [notNowDays, setNotNowDays] = useState<number>(NOT_NOW_DAYS.default);
  const ctx = useZoneContext();

  useEffect(() => {
    void (async () => {
      setNotNowDays(await loadNotNowDays());
      const lists = await loadLists();
      setList(lists.find((l) => l.id === listId) ?? null);
      const own = await loadContacts(listId);
      setContacts(own);
      const all = await loadAllContacts();
      setOthers(listsByEmail(all, listId));
      const unique = new Map(all.map(({ contact }) => [contact.email, contact]));
      const everyone = [...unique.values()];
      const groups = new Map<string, { label: string; size: number }>();
      for (const g of groupByCompany(everyone)) for (const m of g.members) groups.set(everyone[m]!.email, { label: g.label, size: g.members.length });
      setCompanies(groups);
    })();
  }, [listId]);

  if (contacts === null) return <p aria-busy="true">Loading…</p>;
  if (list === null) {
    return (
      <section>
        <p>This list no longer exists.</p>
        <button type="button" onClick={onBack}>
          All lists
        </button>
      </section>
    );
  }
  const selectedCount = contacts.filter((c) => c.selected).length;
  const select = async (ids: string[], on: boolean) => setContacts(await setSelected(listId, ids, on));
  const recheck = async () => {
    setCheck({ kind: "checking", checked: 0, total: contacts.length });
    const outcome = await checkAgainstSheet(
      contacts.map((c) => c.email),
      (checked, total) => setCheck({ kind: "checking", checked, total }),
    );
    setCheck({ kind: "finished", outcome });
    if (outcome.checked.size === 0 && outcome.state !== "unsupported") return;
    const sheetCheck = { state: outcome.state, checked: outcome.checked.size, at: new Date().toISOString() };
    const saved = await saveSheetCheck(listId, outcome.checked, outcome.matches, sheetCheck);
    if (saved) {
      setList(saved.list);
      setContacts(saved.contacts);
    }
  };
  return (
    <section aria-labelledby="list-h">
      <div className="card-head">
        <h2 id="list-h">{list.name}</h2>
        <div className="card-action">
          <StartCampaignButton listId={listId} />
        </div>
      </div>
      <p>
        {contacts.length} contacts · {selectedCount} selected for campaigns{list.leftOut ? " (list left out of the current campaign; ticks kept)" : ""} · imported{" "}
        {formatShortDate(list.importedAt)}
        {list.fileName && ` from ${list.fileName}`}
      </p>
      <p className="muted">{sheetState(list)[1]}.</p>
      <SheetCheckStatus check={check} onRetry={() => void recheck()} />
      <span className="with-tip">
        <button type="button" disabled={check?.kind === "checking"} onClick={() => void recheck()}>
          {list.sheetCheck.state === "never" ? "Check against Sheet" : "Check against Sheet again"}
        </button>
        <InfoTip label="Check against Sheet">Marks people you already emailed or who asked not to be contacted.</InfoTip>
      </span>
      <button type="button" onClick={() => void select(contacts.map((c) => c.id), true)}>
        Select all
      </button>
      <button type="button" onClick={() => void select(contacts.map((c) => c.id), false)}>
        Select none
      </button>
      <table className="grid">
        <thead>
          <tr>
            <th scope="col">Use</th>
            <th scope="col">Email</th>
            <th scope="col">First name</th>
            <th scope="col">Last name</th>
            <th scope="col">Company</th>
            <th scope="col">Job title</th>
            <th scope="col">Time zone</th>
            <th scope="col">Status</th>
            <th scope="col">Notes</th>
          </tr>
        </thead>
        <tbody>
          {contacts.slice(0, shown).map((c) => {
            const chips = statusChips(c, notNowDays);
            const notes = [
              ...sheetNotes(c.sheet, notNowDays).filter((n) => !chips.some(([, , t]) => t === n)),
              ...c.warnings.map((w) => (w === "location_unclear" ? locationNote(c) : warningMessage(w))),
              ...c.info.filter((i) => i !== "personal_address").map((i) => infoMessage(i, c)),
              ...(others.get(c.email) ?? []).map((l) => `Also in list "${l.name}".`),
              ...(c.extra ?? []).map(([k, v]) => `${k}: ${v}`),
            ];
            const company = companies.get(c.email);
            if (company) notes.push(`${company.size} contacts at ${company.label}.`);
            return (
              <tr key={c.id}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Use ${c.emailRaw}`}
                    checked={c.selected}
                    disabled={c.sheet?.excluded === true}
                    onChange={(e) => void select([c.id], e.target.checked)}
                  />
                </td>
                <td className="wrap">{c.emailRaw}</td>
                <td>{c.firstName ?? (c.fullName && !c.lastName ? c.fullName.split(/\s+/)[0] : "")}</td>
                <td>{c.lastName ?? (c.fullName && !c.firstName ? c.fullName.split(/\s+/).slice(1).join(" ") : "")}</td>
                <td>{c.company ?? ""}</td>
                <td>{c.title ?? ""}</td>
                <td className="nowrap">
                  <ZoneLine contact={c} ctx={ctx} />
                </td>
                <td>
                  {chips.map(([tone, text, title]) => (
                    <span key={text} title={title}>
                      <Chip tone={tone}>{text}</Chip>{" "}
                    </span>
                  ))}
                </td>
                <td>
                  <Notes notes={notes} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {contacts.length > shown && (
        <button type="button" onClick={() => setShown(shown + PAGE)}>
          Show more ({contacts.length - shown} left)
        </button>
      )}
      <div>
        <button type="button" onClick={onBack}>
          All lists
        </button>
      </div>
    </section>
  );
}

/** FR26: add someone to the Sheet's do-not-contact list (M4 design §5.1). */
function DoNotContact() {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AddExclusionOutcome | null>(null);
  const add = async () => {
    setBusy(true);
    try {
      const r = await addDoNotContact(value);
      setResult(r);
      if (r.ok) setValue("");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-labelledby="dnc-h">
      <h2 id="dnc-h">Do-not-contact list</h2>
      <p className="muted">
        Striker never emails anyone on this list. It lives in your Sheet's Exclusions tab: open the Sheet to see or remove entries.
      </p>
      <label htmlFor="dnc-value">Email address or @domain</label>
      <div className="row">
        <div>
          <input
            id="dnc-value"
            type="text"
            value={value}
            placeholder="name@example.com or @example.com"
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && value.trim()) void add();
            }}
          />
        </div>
      </div>
      <button type="button" disabled={busy || value.trim() === ""} onClick={() => void add()}>
        {busy ? "Adding…" : "Add to do-not-contact list"}
      </button>
      {result && "notConnected" in result && (
        <p className="warning">
          Connect your sender first: the list lives in your Sheet.{" "}
          <button type="button" className="sm" onClick={() => void openApp(ROUTES.settings)}>
            Connect your sender
          </button>
        </p>
      )}
      {result && !("notConnected" in result) && !result.ok && <SenderErrorMessage error={result.error} />}
      {result?.ok && (
        <p className="status" role="status">
          Added {result.data.value}.
          {result.data.skipped > 0 && ` ${result.data.skipped} queued ${result.data.skipped === 1 ? "email" : "emails"} to them won't be sent.`}
          {result.data.marked > 0 && ` ${result.data.marked} ${result.data.marked === 1 ? "contact is" : "contacts are"} now excluded in your lists.`}
        </p>
      )}
    </section>
  );
}

interface ZoneContext {
  window: SendWindow;
  /** FALLBACK_TZ as last pushed to the Sheet; null = the Sheet's own time zone. */
  fallback: string | null;
}

/** The send window and Sheet fallback as saved in this browser's settings. */
function useZoneContext(): ZoneContext | null {
  const [ctx, setCtx] = useState<ZoneContext | null>(null);
  useEffect(() => {
    void loadSendSettings().then((s) => setCtx({ window: s.sendWindow, fallback: s.sendWindow.fallbackTimeZone ?? null }));
  }, []);
  return ctx;
}

const ZONE_SOURCE_LABELS = { time_zone: "from the time zone column", location: "from the location", country_main: "the country's main time zone", list_default: "list default", chosen: "chosen by you" } as const;

const zoneSourceLabel = (contact: Pick<ValidContact, "timeZoneSource" | "location">): string =>
  contact.timeZoneSource === "country_main" ? countryMainLabel(contact.location) : ZONE_SOURCE_LABELS[contact.timeZoneSource ?? "location"];

/** §3.3: the zone, why, and the local send window. */
function ZoneCell({ contact, ctx }: { contact: Pick<ValidContact, "timeZone" | "timeZoneSource" | "location">; ctx: ZoneContext | null }) {
  const zone = contact.timeZone;
  if (zone) {
    return (
      <>
        <span title={zone}>{zoneCity(zone)}</span>
        <div className="muted">{zoneSourceLabel(contact)}</div>
        {ctx && <div className="muted">{localWindowText(ctx.window, zone)}</div>}
      </>
    );
  }
  return (
    <>
      <span>Sheet fallback</span>
      <div className="muted">{ctx?.fallback ? zoneCity(ctx.fallback) : "the Sheet's time zone"}</div>
      {ctx?.fallback && <div className="muted">{localWindowText(ctx.window, ctx.fallback)}</div>}
    </>
  );
}

/** The list table's time zone: one line, "New York, Mon–Fri 9–17"; where it came from on hover. */
function ZoneLine({ contact, ctx }: { contact: Pick<ValidContact, "timeZone" | "timeZoneSource" | "location">; ctx: ZoneContext | null }) {
  const zone = contact.timeZone ?? ctx?.fallback;
  if (!zone) return <span title="Your Sheet's time zone">Sheet's time zone</span>;
  const source = contact.timeZone ? zoneSourceLabel(contact) : "your Sheet's time zone";
  return <span title={`${zone}, ${source}`}>{ctx ? zoneLine(ctx.window, zone) : zoneCity(zone)}</span>;
}

function ZoneSummary({ rows, defaultZone, ctx }: { rows: PreviewRow[]; defaultZone?: string; ctx: ZoneContext | null }) {
  let own = 0;
  let unclear = 0;
  let rest = 0;
  for (const r of rows) {
    if (!r.verdict.ok) continue;
    if (r.verdict.contact.timeZone) own++;
    else {
      rest++;
      if (r.verdict.contact.warnings.includes("location_unclear")) unclear++;
    }
  }
  const fallbackName = ctx?.fallback ? zoneCity(ctx.fallback) : "the Sheet's time zone";
  return (
    <p className="muted">
      Time zones: {own} from their own columns · {rest} {defaultZone ? `on the list default (${zoneCity(defaultZone)})` : `on the Sheet fallback (${fallbackName})`}
      {unclear > 0 && ` · ${unclear} with a location that doesn't settle a time zone`}
    </p>
  );
}

/** §3.2: searchable list of IANA zones, common ones first. */
function DefaultZonePicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const choices = useMemo(() => zoneChoices(), []);
  const invalid = value.trim() !== "" && !ianaZone(value);
  return (
    <>
      <label htmlFor="default-tz">Default time zone for this list</label>
      <input
        id="default-tz"
        type="text"
        list="tz-choices"
        value={value}
        placeholder="Type to search, e.g. America/New_York or Europe/Berlin"
        aria-invalid={invalid}
        onChange={(e) => onChange(e.target.value)}
      />
      <datalist id="tz-choices">
        {choices.map((c) => (
          <option key={c.zone} value={c.zone}>
            {c.label}
          </option>
        ))}
      </datalist>
      <p className="muted">For contacts whose location or time zone column doesn't settle one. Leave it empty to use your Sheet's fallback (FALLBACK_TZ, else the Sheet's own time zone).</p>
      {invalid && <p className="error">Choose a time zone from the list, like Europe/Berlin.</p>}
    </>
  );
}

/** Your signature, opt-out line and template fallbacks, for the first-email preview. */
function useWritingContext(): { template: Pick<EmailTemplate, "fallbacks"> | null; signature: string; optOutLine?: string } | null {
  const [ctx, setCtx] = useState<{ template: Pick<EmailTemplate, "fallbacks"> | null; signature: string; optOutLine?: string } | null>(null);
  useEffect(() => {
    void (async () => {
      const [prefs, template] = await Promise.all([loadPreferences(), loadTemplate()]);
      const signature = await loadFirstEmailSignature(prefs);
      setCtx({ template, signature, optOutLine: optOutLineOf(prefs) });
    })().catch(() => setCtx({ template: null, signature: "" }));
  }, []);
  return ctx;
}

/** The follow-up import hint, with the wait from Settings → Follow-ups. */
function FollowUpWaitNote() {
  const [days, setDays] = useState<number>(FOLLOW_UP_DAYS.default);
  useEffect(() => {
    void loadFollowUpDays().then(setDays);
  }, []);
  return (
    <p className="muted small">
      Each goes out as a new email with its own subject, at least {days} business days (Mon–Fri) after that person's first email{days === 2 ? ": a Friday email's follow-up is due Tuesday" : ""}. Change the wait in Settings → Follow-ups. People who replied, opted out, bounced or are “Not now” are left out.
    </p>
  );
}
