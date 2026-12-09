import type { QueueRow } from "./rows";

export type Digest = (text: string) => string;

/**
 * 1.7.0: a row with its own opt-out line hashes that line too, so editing it
 * in the Sheet holds the row like any other edit. Rows without one hash
 * exactly as before.
 */
export function contentHash(subject: string, body: string, digest: Digest, optOutLine = "", window = ""): string {
  // 1.14.0: a weekend note hashes its window too, so turning a normal row into one in the Sheet holds it.
  if (window !== "") return digest(JSON.stringify([subject, body, optOutLine, window]));
  return digest(JSON.stringify(optOutLine === "" ? [subject, body] : [subject, body, optOutLine]));
}

/** FR19: the row may only be sent if subject + body (+ its opt-out line) still match what was approved. */
export function contentMatches(row: Pick<QueueRow, "subject" | "body" | "contentHash"> & { optOutLine?: string; window?: string }, digest: Digest): boolean {
  return row.contentHash !== "" && contentHash(row.subject, row.body, digest, row.optOutLine ?? "", row.window ?? "") === row.contentHash;
}
