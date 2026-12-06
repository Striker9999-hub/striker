/** One draft in the review list (M6 design §9). */
import { TEMPLATE_REASON_LABELS } from "@/utils/draftRouting";
import { DRAFT_STATE_LABELS, type Draft, type DraftBatch } from "@/utils/draftStore";
import type { EmailTemplate } from "@/utils/template";

export function draftLabel(d: Draft): string {
  if (d.mode === "ai") return d.staleSince ? "AI draft · research over 30 days old" : "AI draft";
  return d.templateReason ? TEMPLATE_REASON_LABELS[d.templateReason] : "Template";
}

export function DraftReview(props: { batchId: string; draft: Draft; batch: DraftBatch; template: EmailTemplate | null; disabled: boolean; onBatch: (b: DraftBatch) => void }) {
  const d = props.draft;
  const name = [d.fields.firstName, d.fields.lastName].filter(Boolean).join(" ") || d.email;
  return (
    <li aria-label={`Draft for ${name}`}>
      <div className="company-head">
        <strong>{name}</strong> <span className="muted">{d.email}</span> <span className="tag">{draftLabel(d)}</span> <span className="tag">{DRAFT_STATE_LABELS[d.state]}</span>
      </div>
      {d.note && <p className="muted">{d.note}</p>}
      {d.subject && (
        <p>
          <strong>Subject:</strong> {d.subject}
        </p>
      )}
      {d.text && <pre className="preview">{d.text}</pre>}
    </li>
  );
}
