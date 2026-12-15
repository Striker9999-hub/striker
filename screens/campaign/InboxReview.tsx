/**
 * Review, one email at a time (UX redesign §5.3): only the finished email,
 * exactly as the recipient will see it: To, Subject, and one preview with
 * greeting, body, signature and opt-out line together. Edit, Skip, Approve,
 * Previous/Next. A warning shows only when something is wrong, at the line
 * it's about, with a one-click fix. Everything else is behind "Details".
 */
import { SendForRealAfterTest } from "@/components/TestModeSwitch";
import { useUnsaved } from "@/hooks/useUnsaved";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useConfirm } from "@/components/Dialog";
import { Chip, Icon } from "@/components/ui";
import { formatDate } from "@/utils/dates";
import { draftLabel } from "@/entrypoints/drafts/DraftReview";
import { openApp, ROUTES } from "@/utils/appNav";
import { saveFirstName } from "@/utils/contacts";
import {
  acceptTerm,
  DRAFT_STATE_LABELS,
  editDraft,
  fillMissing,
  undoFormatting,
  includeAgain,
  refillTemplate,
  researchLater,
  switchToTemplate,
  updateBatchDraft,
  useHello,
  type Draft,
  type DraftBatch,
  signatureFor,
} from "@/utils/draftStore";
import { sendDraftTest, type DraftTestResult } from "@/utils/draftTest";
import { finalBody, NO_NAME_GREETING, type EmailFlag } from "@/utils/emailAssembly";
import { openProfilePage } from "@/utils/profileStore";
import { FACT_KIND_LABELS } from "@/utils/researchSummary";
import { placeFlags, REMOVABLE, removeSentence } from "@/utils/reviewPreview";
import { TEMPLATE_FIELD_LABELS, type EmailTemplate } from "@/utils/template";

const WEAK = new Set(["thin", "none", "failed"]);
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

export interface InboxReviewProps {
  batchId: string;
  draft: Draft;
  flags: EmailFlag[];
  signature: string;
  optOutLine: string;
  template: EmailTemplate | null;
  disabled: boolean;
  canRegenerate: boolean;
  approved: boolean;
  index: number;
  total: number;
  onBatch: (b: DraftBatch) => void;
  onRegenerate: (id: string) => void;
  onApprove: () => void;
  onUnapprove: () => void;
  onSkip: () => void;
  onMove: (step: number) => void;
  /** A change starts editing (the E shortcut). */
  editSignal: number;
  /** Shown at the end of Details (Approve all remaining, shortcuts). */
  details?: ReactNode;
}

export function InboxReview(p: InboxReviewProps) {
  const d = p.draft;
  const id = useId();
  const [ask, confirmDialog] = useConfirm();
  const [editing, setEditing] = useState(false);
  const [subject, setSubject] = useState(d.subject);
  const [text, setText] = useState(d.text);
  useUnsaved(editing && (subject !== d.subject || text !== d.text));
  const [showDetails, setShowDetails] = useState(false);
  const [test, setTest] = useState<DraftTestResult | "sending" | null>(null);
  const [missingValue, setMissingValue] = useState("");
  const [missingError, setMissingError] = useState<string | null>(null);
  const missingInput = useRef<HTMLInputElement>(null);
  const name = [d.fields.firstName, d.fields.lastName].filter(Boolean).join(" ") || d.email;

  const startEdit = () => {
    setSubject(d.subject);
    setText(d.text);
    setEditing(true);
  };
  useEffect(() => {
    if (p.editSignal && d.state === "drafted") startEdit();
  }, [p.editSignal]);

  const change = async (f: (x: Draft) => Draft) => {
    const b = await updateBatchDraft(p.batchId, d.id, f);
    if (b) p.onBatch(b);
  };

  const askingMissing = d.mode === "template" && d.state === "skipped" && !!d.missing && !!p.template;
  const fillTyped = async () => {
    const v = missingValue.trim();
    if (!v || !d.missing) {
      setMissingError(`Type the ${d.missing ? TEMPLATE_FIELD_LABELS[d.missing] : "value"} first${d.missing === "first_name" ? `, or use “${NO_NAME_GREETING}” instead` : ""}.`);
      missingInput.current?.focus();
      return;
    }
    setMissingError(null);
    if (d.missing === "first_name") await saveFirstName(d.listId, d.contactId, v).catch(() => false);
    await change((x) => fillMissing(x, p.template, d.missing!, v));
  };

  const blocked = p.flags.some((f) => f.severity === "block");
  const showsEmail = (d.state === "drafted" || d.state === "failed") && !!d.text && !editing;
  const placed = showsEmail ? placeFlags(finalBody(d.text, signatureFor(d, p.signature), p.optOutLine), p.flags) : null;
  const out = d.state === "skipped" || d.state === "research_later";

  /** One warning, at its spot, with its one-click fix. */
  const flagView = (f: EmailFlag, i: number) => {
    const removed = f.term && REMOVABLE.has(f.code) ? removeSentence(d.text, f.term) : null;
    return (
      <div key={`${f.code}${i}`} className={`flag ${f.severity === "block" ? "flag-block" : "flag-warn"}`} role="note">
        <Icon name="alert" size={14} /> <span>{f.message}</span>
        <span className="flag-fixes">
          {f.code === "unsupported" && f.term && (
            <button type="button" className="sm" disabled={p.disabled} onClick={() => void change((x) => acceptTerm(x, f.term!))}>
              It's true, keep it
            </button>
          )}
          {removed !== null && (
            <button type="button" className="sm" disabled={p.disabled} onClick={() => void change((x) => editDraft(x, x.subject, removed))}>
              Remove sentence
            </button>
          )}
          {removed === null && f.code !== "unsupported" && (
            <button type="button" className="sm" disabled={p.disabled} onClick={startEdit}>
              {f.where === "subject" ? "Edit subject" : "Fix it"}
            </button>
          )}
        </span>
      </div>
    );
  };

  /** Why there's no email to show, in one sentence, with the fix right there. */
  const notShown = (): ReactNode => {
    if (askingMissing) {
      const label = TEMPLATE_FIELD_LABELS[d.missing!];
      return (
        <div className="fix-inline" role="group" aria-label={`Fix the missing ${label}`}>
          <p>
            Your template needs a {label}, and {d.email} has none. Type it{d.missing === "first_name" ? `, or start with “${NO_NAME_GREETING}”` : ""}.
          </p>
          <form
            className="hstack"
            onSubmit={(e) => {
              e.preventDefault();
              void fillTyped();
            }}
          >
            <label htmlFor={`${id}-missing`} className="sr-only">
              {cap(label)} for {d.email}
            </label>
            <input ref={missingInput} id={`${id}-missing`} type="text" placeholder={cap(label)} value={missingValue} disabled={p.disabled} onChange={(e) => setMissingValue(e.target.value)} />
            <button type="submit" className="primary" disabled={p.disabled}>
              Use this {d.missing === "first_name" ? "name" : label}
            </button>
            {d.missing === "first_name" && !d.hello && (
              <button type="button" disabled={p.disabled} onClick={() => void change((x) => useHello(x, p.template))}>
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
      );
    }
    if (out)
      return (
        <p>
          {d.state === "research_later" ? "Set to research later." : (d.note ?? "Skipped.")}{" "}
          <button type="button" disabled={p.disabled} onClick={() => void change((x) => includeAgain(x, p.template))}>
            Include again
          </button>
        </p>
      );
    if (d.state === "pending")
      return (
        <p>
          Not written yet.{" "}
          <a className="btn" href={`#${ROUTES.current("write")}`}>
            Go to Write
          </a>
        </p>
      );
    if (d.state === "needs_template")
      return (
        <p>
          This email needs your template, and none is saved.{" "}
          <button type="button" onClick={() => void openProfilePage("template")}>
            Write your template
          </button>
          {p.template && (
            <button type="button" disabled={p.disabled} onClick={() => void change((x) => refillTemplate(x, p.template))}>
              Fill from template
            </button>
          )}
        </p>
      );
    if (d.state === "failed")
      return (
        <p>
          {d.note ?? "This email couldn't be written."}{" "}
          <button type="button" disabled={p.disabled || !p.canRegenerate} onClick={() => p.onRegenerate(d.id)}>
            Try again
          </button>
          <button type="button" disabled={p.disabled} onClick={() => void change((x) => switchToTemplate(x, p.template))}>
            Use template instead
          </button>
        </p>
      );
    if (d.state === "queued") return <p>Already queued to send.</p>;
    return null;
  };

  const usedFacts = d.ai ? d.ai.connections.map((c) => ({ c, fact: d.ai!.facts.find((f) => f.id === c.factId) })).filter((x) => x.fact) : [];

  return (
    <article className="inbox-review" aria-label={`Email to ${name}`}>
      {confirmDialog}
      <div className="inbox-top">
        <span className="muted">
          Email {p.index + 1} of {p.total}
          {p.approved && " · Approved"}
        </span>
        <span className="hstack">
          <button type="button" className="ghost sm" onClick={() => p.onMove(-1)} aria-label="Previous email">
            ‹
          </button>
          <button type="button" className="ghost sm" onClick={() => p.onMove(1)} aria-label="Next email">
            ›
          </button>
        </span>
      </div>

      {!editing && (
        <div className="review-actions">
          {d.state === "drafted" && (
            <button type="button" disabled={p.disabled} onClick={startEdit}>
              Edit
            </button>
          )}
          {!out && d.state !== "queued" && (
            <button type="button" disabled={p.disabled} onClick={p.onSkip}>
              Skip
            </button>
          )}
          <button type="button" className="link" aria-expanded={showDetails} onClick={() => setShowDetails((v) => !v)}>
            Details
          </button>
          <span style={{ flex: 1 }} />
          {d.state === "drafted" &&
            (p.approved ? (
              <button type="button" onClick={p.onUnapprove}>
                Undo approval
              </button>
            ) : (
              <button type="button" className="primary" disabled={p.disabled || blocked} title={blocked ? "Fix the red warning in the email first." : undefined} onClick={p.onApprove}>
                <Icon name="check" /> Approve
              </button>
            ))}
        </div>
      )}
      {editing ? (
        <div className="card inbox">
          <label htmlFor={`${id}-subject`}>Subject for {name}</label>
          <input id={`${id}-subject`} type="text" value={subject} onChange={(e) => setSubject(e.target.value)} />
          <label htmlFor={`${id}-text`}>Email to {name} (greeting to closing)</label>
          <textarea id={`${id}-text`} rows={12} value={text} onChange={(e) => setText(e.target.value)} />
          <p className="muted">Your signature and the opt-out line are added below it, as shown in the preview.</p>
          <div className="row">
            <button type="button" className="primary" onClick={() => void change((x) => editDraft(x, subject, text)).then(() => setEditing(false))}>
              Save changes
            </button>
            <button type="button" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : placed ? (
        <div className="card inbox">
          <dl className="inbox-head">
            <dt>To</dt>
            <dd>
              {name} &lt;{d.email}&gt;
              {d.followUp && (
                <>
                  {" "}
                  <Chip tone="blue">Follow-up · first email {formatDate(d.followUp.firstSentAt)}</Chip>
                </>
              )}
              {d.weekendNote && (
                <>
                  {" "}
                  <Chip tone="blue">Weekend note · Sat/Sun 10:00–16:00 their time</Chip>
                </>
              )}
            </dd>
            <dt>Subject</dt>
            <dd>{d.subject}</dd>
          </dl>
          {placed.subject.map(flagView)}
          <div className="inbox-body" aria-label={`Message to ${name}`}>
            {placed.top.map(flagView)}
            {placed.lines.map((l, i) => (
              <div key={i}>
                <p className="inbox-line">{l.text || " "}</p>
                {l.flags.map(flagView)}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="card inbox">{notShown()}</div>
      )}

      {blocked && d.state === "drafted" && !editing && <p className="muted small">Approve is off until the red warning in the email is fixed.</p>}
      {d.state === "drafted" && !editing && !d.edited && d.ready?.unformatted && (
        <p className="muted small">
          Striker split your one-block body into paragraphs; no word changed.{" "}
          <button type="button" className="link" onClick={() => void change((x) => undoFormatting(x, p.template))}>
            Undo formatting
          </button>
        </p>
      )}
      {d.state === "drafted" && !editing && (
        <p className="test-send">
          <button
            type="button"
            className="link"
            disabled={test === "sending"}
            onClick={() => {
              setTest("sending");
              void sendDraftTest(d.subject, finalBody(d.text, signatureFor(d, p.signature), p.optOutLine), p.optOutLine).then(setTest);
            }}
          >
            {test === "sending" ? "Sending a test…" : "Send a test to myself"}
          </button>
          {test && test !== "sending" && test.ok && (
            <span role="status" className="status">
              {" "}
              Test sent to {test.to}. It isn't approved or queued by this.{" "}
              <SendForRealAfterTest />
            </span>
          )}
          {test && test !== "sending" && !test.ok && (
            <span role="alert" className="warning">
              {" "}
              {test.message}{" "}
              {test.update && (
                <button type="button" className="sm" onClick={() => void openApp(ROUTES.settings)}>
                  Update sender
                </button>
              )}
            </span>
          )}
        </p>
      )}

      {showDetails && (
        <section className="card details-panel" aria-label="Details">
          <p>
            <span className="tag">{draftLabel(d)}</span> <span className="tag">{DRAFT_STATE_LABELS[d.state]}</span>
            {d.edited && <span className="tag">Edited</span>}
          </p>
          {d.note && showsEmail && <p className="muted">{d.note}</p>}
          {d.mode === "template" && d.personalLine && <p className="muted">The personal line was written from the company's research.</p>}
          {d.ai && (
            <>
              <h4>Why this email</h4>
              {usedFacts.length === 0 ? (
                <p className="muted">No connection to a saved fact.</p>
              ) : (
                <ul>
                  {usedFacts.map(({ c, fact }) => (
                    <li key={c.factId}>
                      <span className="tag">{FACT_KIND_LABELS[fact!.kind]}</span> {fact!.text}
                      {fact!.url && (
                        <>
                          {" "}
                          <a href={fact!.url} target="_blank" rel="noreferrer noopener">
                            source
                          </a>
                        </>
                      )}
                      {c.why && <div className="muted">{c.why}</div>}
                    </li>
                  ))}
                </ul>
              )}
              {d.ai.match.relevance && <p>Why this person: {d.ai.match.relevance}</p>}
              <p className="muted">Written by {d.ai.model}.</p>
            </>
          )}
          <div className="row">
            {d.mode === "ai" && (d.state === "drafted" || d.state === "failed") && (
              <button
                type="button"
                disabled={p.disabled || !p.canRegenerate}
                onClick={async () => {
                  if (!d.edited || (await ask({ title: "Write this email again?", body: "Your edits to it will be replaced.", confirmLabel: "Write it again" }))) p.onRegenerate(d.id);
                }}
              >
                Write it again
              </button>
            )}
            {d.mode === "ai" && !out && d.state !== "queued" && (
              <button type="button" disabled={p.disabled} onClick={() => void change((x) => switchToTemplate(x, p.template))}>
                Use template instead
              </button>
            )}
            {d.mode === "template" && d.state === "skipped" && !d.edited && p.template && !askingMissing && (
              <button type="button" disabled={p.disabled} onClick={() => void change((x) => refillTemplate(x, p.template))}>
                Fill from template
              </button>
            )}
            {d.mode === "template" && d.templateReason && WEAK.has(d.templateReason) && !out && (
              <button type="button" disabled={p.disabled} onClick={() => void change(researchLater)}>
                Retry research later
              </button>
            )}
          </div>
          {p.details}
        </section>
      )}
    </article>
  );
}
