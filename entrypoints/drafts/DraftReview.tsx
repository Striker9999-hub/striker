/**
 * One draft in the review list (M6 design §9; FR17, FR19; D12): recipient
 * and sender, label, flags (blocking first, unsupported terms accepted one
 * by one), subject and text editable in place, the full email as it will
 * be sent, the evidence and match explanation, and the actions.
 */
import { formatFullDate } from "@/utils/dates";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useConfirm } from "@/components/Dialog";
import { finalBody, type EmailFlag } from "@/utils/emailAssembly";
import { TEMPLATE_REASON_LABELS } from "@/utils/draftRouting";
import {
  acceptTerm,
  DRAFT_STATE_LABELS,
  editDraft,
  fillMissing,
  includeAgain,
  refillTemplate,
  researchLater,
  skipDraft,
  switchToTemplate,
  updateBatchDraft,
  useHello,
  type Draft,
  type DraftBatch,
  signatureFor,
} from "@/utils/draftStore";
import { FACT_KIND_LABELS } from "@/utils/researchSummary";
import { TEMPLATE_FIELD_LABELS, type EmailTemplate } from "@/utils/template";
import { saveFirstName } from "@/utils/contacts";
import { NO_NAME_GREETING } from "@/utils/emailAssembly";

export function draftLabel(d: Draft): string {
  if (d.mode === "ai") return d.staleSince ? "AI draft · research over 30 days old" : "AI draft";
  return d.templateReason ? TEMPLATE_REASON_LABELS[d.templateReason] : "Template";
}

const WEAK = new Set(["thin", "none", "failed"]);
const shortDate = formatFullDate;

export function DraftReview(props: {
  batchId: string;
  draft: Draft;
  flags: EmailFlag[];
  sender: string;
  signature: string;
  /** The user's opt-out line (Profile); the default when absent. */
  optOutLine?: string;
  template: EmailTemplate | null;
  disabled: boolean;
  canRegenerate: boolean;
  onBatch: (b: DraftBatch) => void;
  onRegenerate: (id: string) => void;
  /** AI drafts that can switch to the template: ticked for the bulk action (undefined: no checkbox). */
  selected?: boolean | undefined;
  onSelect?: (on: boolean) => void;
  /** Review step (M9): a change starts editing, for the E shortcut. */
  editSignal?: number;
  /** Review step: the actions row shows these first (Approve). */
  actions?: ReactNode;
}) {
  const d = props.draft;
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [ask, confirmDialog] = useConfirm();
  const [subject, setSubject] = useState(d.subject);
  const [text, setText] = useState(d.text);
  useEffect(() => {
    if (props.editSignal && d.state === "drafted") {
      setSubject(d.subject);
      setText(d.text);
      setEditing(true);
    }
  }, [props.editSignal]);
  const name = [d.fields.firstName, d.fields.lastName].filter(Boolean).join(" ") || d.email;
  const [missingValue, setMissingValue] = useState("");
  const [missingError, setMissingError] = useState<string | null>(null);
  const missingInput = useRef<HTMLInputElement>(null);
  const askingMissing = d.mode === "template" && d.state === "skipped" && !!d.missing && !!props.template;
  /** Fills the missing value typed inline; for a first name it's saved on the contact too. */
  const fillTyped = async () => {
    const v = missingValue.trim();
    if (!v || !d.missing) {
      setMissingError(`Type the ${d.missing ? TEMPLATE_FIELD_LABELS[d.missing] : "value"} first${d.missing === "first_name" ? `, or use “${NO_NAME_GREETING}” instead` : ""}.`);
      missingInput.current?.focus();
      return;
    }
    setMissingError(null);
    if (d.missing === "first_name") await saveFirstName(d.listId, d.contactId, v).catch(() => false);
    await change((x) => fillMissing(x, props.template, d.missing!, v));
  };
  const change = async (f: (x: Draft) => Draft) => {
    const b = await updateBatchDraft(props.batchId, d.id, f);
    if (b) props.onBatch(b);
  };
  const blocking = props.flags.filter((f) => f.severity === "block");
  const warnings = props.flags.filter((f) => f.severity === "warn");
  const out = d.state === "skipped" || d.state === "research_later";
  const usedFacts = d.ai ? d.ai.connections.map((c) => ({ c, fact: d.ai!.facts.find((f) => f.id === c.factId) })).filter((x) => x.fact) : [];

  return (
    <li aria-label={`Draft for ${name}`} className={out ? "muted" : undefined}>
      {confirmDialog}
      <div className="company-head">
        {props.selected !== undefined && (
          <input
            type="checkbox"
            aria-label={`Select ${name}`}
            checked={props.selected}
            disabled={props.disabled}
            onChange={(e) => props.onSelect?.(e.target.checked)}
          />
        )}{" "}
        <strong>{name}</strong> <span className="muted">{d.email}</span>
        {d.fields.title && <span className="muted"> · {d.fields.title}</span>} <span className="tag">{draftLabel(d)}</span>{" "}
        <span className="tag">{DRAFT_STATE_LABELS[d.state]}</span>
        {d.edited && <span className="tag">Edited</span>}
      </div>
      {d.note && !askingMissing && <p className="muted">{d.note}</p>}
      {askingMissing && (
        <div className="notice fix-inline" role="group" aria-label={`Fix the missing ${TEMPLATE_FIELD_LABELS[d.missing!]}`}>
          <p>
            Your template needs a {TEMPLATE_FIELD_LABELS[d.missing!]}, and {d.email} has none. Type it{d.missing === "first_name" ? `, or start with “${NO_NAME_GREETING}”` : ""}.
          </p>
          <form
            className="hstack"
            onSubmit={(e) => {
              e.preventDefault();
              void fillTyped();
            }}
          >
            <label htmlFor={`${id}-missing`} className="sr-only">
              {TEMPLATE_FIELD_LABELS[d.missing!][0]!.toUpperCase() + TEMPLATE_FIELD_LABELS[d.missing!].slice(1)} for {d.email}
            </label>
            <input
              ref={missingInput}
              id={`${id}-missing`}
              type="text"
              placeholder={TEMPLATE_FIELD_LABELS[d.missing!][0]!.toUpperCase() + TEMPLATE_FIELD_LABELS[d.missing!].slice(1)}
              value={missingValue}
              disabled={props.disabled}
              onChange={(e) => setMissingValue(e.target.value)}
            />
            <button type="submit" className="primary" disabled={props.disabled}>
              Use this {d.missing === "first_name" ? "name" : TEMPLATE_FIELD_LABELS[d.missing!]}
            </button>
            {d.missing === "first_name" && !d.hello && (
              <button type="button" disabled={props.disabled} onClick={() => void change((x) => useHello(x, props.template))}>
                Use “{NO_NAME_GREETING}” instead
              </button>
            )}
          </form>
          {d.hello && d.note && <p className="warning">{d.note}</p>}
          {missingError && (
            <p className="error" role="alert">
              {missingError}
            </p>
          )}
        </div>
      )}

      {d.state === "drafted" && props.flags.length > 0 && (
        <ul className="warnings" aria-label={`Checks for ${name}`}>
          {blocking.map((f, i) => (
            <li key={`b${i}`} className="error">
              <strong>Must fix:</strong> {f.message}{" "}
              {f.code === "unsupported" && f.term && (
                <button type="button" className="link" disabled={props.disabled} onClick={() => void change((x) => acceptTerm(x, f.term!))}>
                  Accept “{f.term}”: it's true
                </button>
              )}
            </li>
          ))}
          {warnings.map((f, i) => (
            <li key={`w${i}`} className="warning">
              {f.message}
            </li>
          ))}
        </ul>
      )}

      {(d.state === "drafted" || d.state === "failed") && d.text && !editing && (
        <>
          <p>
            <span className="muted">From:</span> {props.sender} · <span className="muted">To:</span> {name} &lt;{d.email}&gt;
          </p>
          <p>
            <strong>Subject:</strong> {d.subject}
          </p>
          <pre className="preview" aria-label={`Email to ${name}`}>
            {d.text}
          </pre>
          <details>
            <summary>Full email as it will be sent</summary>
            <pre className="preview">{finalBody(d.text, signatureFor(d, props.signature), props.optOutLine)}</pre>
          </details>
        </>
      )}

      {editing && (
        <div>
          <label htmlFor={`${id}-subject`}>Subject for {name}</label>
          <input id={`${id}-subject`} type="text" value={subject} onChange={(e) => setSubject(e.target.value)} />
          <label htmlFor={`${id}-text`}>Email to {name} (greeting to closing)</label>
          <textarea id={`${id}-text`} rows={10} value={text} onChange={(e) => setText(e.target.value)} />
          <p className="muted">Your signature and the opt-out line are added when it's queued.</p>
          <div className="row">
            <button
              type="button"
              className="primary"
              onClick={() =>
                void change((x) => editDraft(x, subject, text)).then(() => {
                  setEditing(false);
                })
              }
            >
              Save changes
            </button>
            <button
              type="button"
              onClick={() => {
                setSubject(d.subject);
                setText(d.text);
                setEditing(false);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {d.mode === "ai" && d.ai && d.state === "drafted" && (
        <details>
          <summary>Why this email (evidence)</summary>
          <h4>Connections</h4>
          {usedFacts.length === 0 ? (
            <p className="muted">No connection to a saved fact.</p>
          ) : (
            <ul>
              {usedFacts.map(({ c, fact }) => (
                <li key={c.factId}>
                  <span className="tag">{FACT_KIND_LABELS[fact!.kind]}</span> {fact!.text}{" "}
                  {fact!.label !== "confirmed" && <span className="muted">(inferred{fact!.reason ? `: ${fact!.reason}` : ""})</span>}
                  {fact!.quote && <blockquote>“{fact!.quote}”</blockquote>}
                  <span className="muted">
                    {fact!.url && (
                      <a href={fact!.url} target="_blank" rel="noreferrer noopener">
                        {fact!.url}
                      </a>
                    )}
                    {fact!.publishedAt && ` · page date ${fact!.publishedAt}`}
                    {fact!.retrievedAt && ` · read ${shortDate(fact!.retrievedAt)}`}
                    {fact!.origin === "own" && " · your note"}
                  </span>
                  <div>
                    Your experience: {c.profileIds.map((pid) => d.ai!.profile.find((p) => p.id === pid)?.text).filter(Boolean).join("; ") || "none named"}
                  </div>
                  {c.why && <div className="muted">{c.why}</div>}
                </li>
              ))}
            </ul>
          )}
          <h4>Match</h4>
          <ul>
            {d.ai.match.relevance && <li>Why this person: {d.ai.match.relevance}</li>}
            {d.ai.match.location && <li>Location: {d.ai.match.location}</li>}
            {d.ai.match.unknowns.length > 0 && <li>Unknown: {d.ai.match.unknowns.join("; ")}</li>}
          </ul>
          <p className="muted">Drafted by {d.ai.model}.</p>
        </details>
      )}
      {d.mode === "template" && d.personalLine && d.state === "drafted" && <p className="muted">Personal line drafted by Gemini from the company's research.</p>}

      <div className="row">
        {!editing && props.actions}
        {d.state === "drafted" && !editing && (
          <button
            type="button"
            disabled={props.disabled}
            onClick={() => {
              setSubject(d.subject);
              setText(d.text);
              setEditing(true);
            }}
          >
            Edit
          </button>
        )}
        {d.mode === "ai" && (d.state === "drafted" || d.state === "failed") && (
          <button
            type="button"
            disabled={props.disabled || !props.canRegenerate}
            onClick={async () => {
              if (!d.edited || (await ask({ title: "Regenerate this email?", body: "Your edits to it will be replaced.", confirmLabel: "Regenerate · 1 request" }))) props.onRegenerate(d.id);
            }}
          >
            Regenerate · 1 request
          </button>
        )}
        {d.mode === "ai" && !out && d.state !== "queued" && (
          <button type="button" disabled={props.disabled} onClick={() => void change((x) => switchToTemplate(x, props.template))}>
            Use template instead
          </button>
        )}
        {d.mode === "template" && (d.state === "needs_template" || (d.state === "skipped" && !d.edited)) && props.template && (
          <button type="button" disabled={props.disabled} onClick={() => void (askingMissing ? fillTyped() : change((x) => refillTemplate(x, props.template)))}>
            Fill from template
          </button>
        )}
        {d.mode === "template" && d.templateReason && WEAK.has(d.templateReason) && !out && (
          <button type="button" disabled={props.disabled} onClick={() => void change(researchLater)}>
            Retry research later
          </button>
        )}
        {!out && d.state !== "queued" && (
          <button type="button" disabled={props.disabled} onClick={() => void change(skipDraft)}>
            Skip
          </button>
        )}
        {out && (
          <button type="button" disabled={props.disabled} onClick={() => void change((x) => includeAgain(x, props.template))}>
            Include again
          </button>
        )}
      </div>
    </li>
  );
}
