import { STATUS_REASONS } from "../../../shared/types";
import type { QueueRow } from "./rows";

/** 1.10.0: finished rows older than this move from Queue to QueueArchive. */
export const ARCHIVE_AFTER_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * 1.10.0: rows that leave the Queue so the trigger's reads stay small:
 * sent, or cancelled with their campaign, and last changed more than 14
 * days ago. Nothing pending, uncertain or failed moves. Archived rows stay
 * readable: duplicate checks, contact checks, the campaign lists, outcomes,
 * bounces and campaign deletion read both tabs.
 */
export function archivable(row: QueueRow, nowMs: number): boolean {
  const finished = row.status === "sent" || (row.status === "skipped" && row.statusReason === STATUS_REASONS.cancelled);
  if (!finished) return false;
  const at = Date.parse(row.updatedAt || row.sentAt || "");
  return !Number.isNaN(at) && nowMs - at > ARCHIVE_AFTER_MS;
}

/** Queue rows plus archived rows, the Queue's copy winning if a move was interrupted. */
export function withArchive(queue: readonly QueueRow[], archive: readonly QueueRow[]): QueueRow[] {
  const ids = new Set(queue.map((r) => r.id));
  return [...queue, ...archive.filter((r) => !ids.has(r.id))];
}
