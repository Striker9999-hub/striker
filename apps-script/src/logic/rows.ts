import type { QueueStatus } from "../../../shared/types";

/** Column order of each tab. Append new columns at the end only. */
export const QUEUE_COLUMNS = [
  "id",
  "campaignId",
  "batchId",
  "approvedAt",
  "to",
  "recipientTimeZone",
  "subject",
  "body",
  "status",
  "statusReason",
  "attempts",
  "scheduledAt",
  "sentAt",
  "updatedAt",
  "contentHash", // FR19: hash of the approved subject + body
  "fromName", // 1.5.0: From display name (the signature's first line); "" = the account's name
  "optOutLine", // 1.7.0: the user's opt-out line for this email ("" = only the built-in lines; 1.12.0: "-" = turned off); in the content hash
  "sendNowAt", // 1.8.0: when the user chose Send now ("" = the normal schedule); applies on that day only
  "window", // 1.14.0: "weekend" = a warm weekend note, sent only Sat/Sun 10:00–16:00 in the recipient's zone; "" = the normal window; in the content hash
] as const;

export const LOG_COLUMNS = ["timestamp", "queueId", "to", "status", "code"] as const;
export const EXCLUSION_COLUMNS = ["value", "addedAt", "source"] as const;
export const SETTINGS_COLUMNS = ["key", "value", "note"] as const;
/**
 * 1.6.0: addresses emailed by campaigns that were deleted, so duplicate
 * prevention still knows them. No content: the address, "sent" or
 * "uncertain", and when.
 */
export const CONTACTED_COLUMNS = ["to", "status", "at"] as const;

export type QueueColumn = (typeof QUEUE_COLUMNS)[number];
export type LogColumn = (typeof LOG_COLUMNS)[number];
export type ContactedColumn = (typeof CONTACTED_COLUMNS)[number];

/** All cells are read as display strings. */
export type QueueRow = Record<QueueColumn, string>;
export type LogEntry = Record<LogColumn, string>;
export type ContactedEntry = Record<ContactedColumn, string>;

export function rowToArray<C extends string>(columns: readonly C[], row: Partial<Record<C, string>>): string[] {
  return columns.map((c) => row[c] ?? "");
}

export function arrayToRow<C extends string>(columns: readonly C[], values: readonly unknown[]): Record<C, string> {
  const row = {} as Record<C, string>;
  columns.forEach((c, i) => {
    row[c] = values[i] == null ? "" : String(values[i]);
  });
  return row;
}

export function isPending(status: string): status is Extract<QueueStatus, "queued" | "scheduled"> {
  return status === "queued" || status === "scheduled";
}
