/**
 * Checks contacts against the user's Sheet with checkContacts (sender 1.3.0,
 * M4 design §5.4): batches of 500, one after another. A failed batch stops
 * the check; batches already answered are kept. Addresses only travel to the
 * user's own sender, never anywhere else (NFR13).
 */
import { CHECK_CONTACTS_MAX } from "@/shared/types";
import { loadSender } from "./connection";
import type { SheetCheckState, SheetInfo } from "./contacts";
import { type SenderError, callSender } from "./sender";

export interface SheetCheckOutcome {
  state: SheetCheckState;
  /** Addresses the Sheet answered for. */
  checked: Set<string>;
  /** Addresses with something on record. */
  matches: Map<string, SheetInfo>;
  total: number;
  error: SenderError | null;
  /** True when no sender is connected in this browser. */
  notConnected?: true;
}

export const NOT_CONNECTED_MESSAGE =
  "Connect your sender in Settings to check these contacts against your do-not-contact list and earlier emails.";
export const UNSUPPORTED_MESSAGE =
  "Your sender is older than 1.3.0, so it can't check contacts against your Sheet. Update it (see Settings → Your sender), then check again.";

export async function checkAgainstSheet(
  emails: readonly string[],
  onProgress?: (checked: number, total: number) => void,
): Promise<SheetCheckOutcome> {
  const unique = [...new Set(emails)];
  const out: SheetCheckOutcome = { state: "never", checked: new Set(), matches: new Map(), total: unique.length, error: null };
  const sender = await loadSender();
  if (!sender) return { ...out, notConnected: true };
  for (let i = 0; i < unique.length; i += CHECK_CONTACTS_MAX) {
    const batch = unique.slice(i, i + CHECK_CONTACTS_MAX);
    const r = await callSender(sender, "checkContacts", { emails: batch });
    if (!r.ok) {
      const unsupported = r.error.kind === "needs_update";
      return { ...out, state: unsupported ? "unsupported" : out.checked.size ? "partial" : "never", error: r.error };
    }
    for (const e of batch) out.checked.add(e);
    for (const m of Array.isArray(r.data?.matches) ? r.data.matches : []) {
      if (typeof m?.email !== "string" || !out.checked.has(m.email)) continue; // only what was asked
      const info: SheetInfo = {};
      if (m.excluded === true) info.excluded = true;
      if (m.prior === "sent" || m.prior === "queued" || m.prior === "uncertain") info.prior = m.prior;
      if (typeof m.at === "string") info.at = m.at;
      if (typeof m.notNowAt === "string") info.notNowAt = m.notNowAt;
      if (typeof m.latestAt === "string") info.latestAt = m.latestAt;
      if (info.excluded || info.prior || info.notNowAt) out.matches.set(m.email, info);
    }
    onProgress?.(out.checked.size, unique.length);
  }
  return { ...out, state: "done" };
}
