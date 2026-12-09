import { OPT_OUT_OFF } from "../../../shared/optout";
import { STATUS_REASONS } from "../../../shared/types";
import { isExcluded } from "./exclusions";
import { type Digest, contentHash } from "./integrity";
import { contentProblem } from "./queue";
import { type QueueRow, isPending } from "./rows";

/**
 * M7 §4–§6: changes the user makes to one Queue row from the extension.
 * Pure: each returns the changed row and the SendLog line to write, or an
 * error code. The caller holds the script lock and re-reads the row, so a
 * row the tick has started sending can't be changed.
 */
export type RowChange = { row: QueueRow; log: { status: string; code: string } } | { error: string; message?: string };

/** Rows Restore may bring back: cancelled by campaign or removed by the user (C6). */
const RESTORABLE: readonly string[] = [STATUS_REASONS.cancelled, STATUS_REASONS.removedByUser];

export function removeRow(row: QueueRow, now: Date): RowChange {
  if (!isPending(row.status)) return { error: "not_pending" };
  const reason = STATUS_REASONS.removedByUser;
  return { row: { ...row, status: "skipped", statusReason: reason, scheduledAt: "", updatedAt: now.toISOString() }, log: { status: "skipped", code: reason } };
}

export function restoreRow(row: QueueRow, exclusions: readonly string[], now: Date): RowChange {
  if (row.status !== "skipped" || !RESTORABLE.includes(row.statusReason)) return { error: "not_restorable" };
  if (isExcluded(row.to, exclusions)) return { error: "excluded" };
  return { row: { ...row, status: "queued", statusReason: "", updatedAt: now.toISOString() }, log: { status: "queued", code: "restored" } };
}

/**
 * Edit = re-approval of this one email (FR19): new subject and body, a new
 * content hash and approval time. The recipient never changes (C4) and the
 * row keeps its place in the Queue.
 * 1.13.0: `optOutLine: OPT_OUT_OFF` sends this one email without the
 * opt-out line (the user confirmed it); otherwise the row's line still applies.
 */
export function editRow(row: QueueRow, payload: { subject?: unknown; body?: unknown; optOutLine?: unknown }, now: Date, digest: Digest): RowChange {
  if (!isPending(row.status)) return { error: "not_pending" };
  const optOutLine = payload.optOutLine === OPT_OUT_OFF ? OPT_OUT_OFF : row.optOutLine;
  const problem = contentProblem({ subject: payload.subject, body: payload.body, optOutLine });
  if (problem) return problem.message ? { error: problem.code, message: problem.message } : { error: problem.code };
  const subject = (payload.subject as string).trim();
  const body = payload.body as string;
  const nowIso = now.toISOString();
  return {
    row: { ...row, subject, body, optOutLine, contentHash: contentHash(subject, body, digest, optOutLine, row.window), approvedAt: nowIso, status: "queued", scheduledAt: "", updatedAt: nowIso },
    log: { status: "queued", code: "edited" },
  };
}

/**
 * Retry after temporary errors used up the attempts (FR25). Not for an
 * invalid recipient (C5). The attempt count starts again; the reason makes
 * the sender check Gmail Sent before sending (NFR09).
 */
export function retryRow(row: QueueRow, now: Date): RowChange {
  if (row.status !== "failed" || row.statusReason !== STATUS_REASONS.retriesExhausted) return { error: "not_retryable" };
  return {
    row: { ...row, status: "queued", statusReason: STATUS_REASONS.retryRequested, attempts: "0", updatedAt: now.toISOString() },
    log: { status: "queued", code: "retry" },
  };
}

/** C7: the user decides an uncertain row: it went out, or it didn't. */
export function resolveRow(row: QueueRow, as: unknown, now: Date): RowChange {
  if (row.status !== "uncertain") return { error: "not_uncertain" };
  const nowIso = now.toISOString();
  if (as === "sent") {
    return { row: { ...row, status: "sent", statusReason: "", sentAt: row.updatedAt || nowIso, updatedAt: nowIso }, log: { status: "resolved", code: "resolved_sent" } };
  }
  if (as === "skipped") {
    return {
      row: { ...row, status: "skipped", statusReason: STATUS_REASONS.resolvedNotSent, updatedAt: nowIso },
      log: { status: "resolved", code: "resolved_skipped" },
    };
  }
  return { error: "invalid_resolution" };
}
