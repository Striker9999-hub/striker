/**
 * Do-not-contact entries added from the extension (FR26). The Sheet's
 * Exclusions tab stays the source of truth: the sender stores and enforces
 * them; the extension never downloads the list (M4 decision D1).
 */
import { isValidEmail, normalizeEmail } from "@/shared/email";
import type { AddExclusionResult } from "@/shared/types";
import { loadSender } from "./connection";
import { markExcluded } from "./contacts";
import { type SenderResult, callSender, senderError } from "./sender";

const DOMAIN_RE = /^@[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/** The sender's rule: a full address or "@domain.tld" (normalised), else null. */
export function exclusionValue(raw: string): string | null {
  const v = normalizeEmail(raw);
  return DOMAIN_RE.test(v) || isValidEmail(v) ? v : null;
}

export type AddExclusionOutcome = SenderResult<AddExclusionResult & { marked: number }> | { ok: false; notConnected: true };

/** Adds the entry in the Sheet, then marks matching stored contacts excluded. */
export async function addDoNotContact(raw: string): Promise<AddExclusionOutcome> {
  const value = exclusionValue(raw);
  if (value === null) return { ok: false, error: senderError("invalid_exclusion") };
  const sender = await loadSender();
  if (!sender) return { ok: false, notConnected: true };
  const r = await callSender(sender, "addExclusion", { value });
  if (!r.ok) return r;
  const marked = await markExcluded(r.data.value);
  return { ok: true, data: { ...r.data, marked } };
}
