import { isValidEmail, normalizeEmail } from "../../../shared/email";
import { type ContactOutcomes, OUTCOMES, type Outcome } from "../../../shared/types";

/** One line of the Outcomes tab (append-only, M7 §7). */
export interface OutcomeEntry {
  timestamp: string;
  to: string;
  campaignId: string;
  outcome: string;
  action: string;
  source: string;
}

export const OUTCOME_COLUMNS = ["timestamp", "to", "campaignId", "outcome", "action", "source"] as const;

export function isOutcome(v: unknown): v is Outcome {
  return typeof v === "string" && (OUTCOMES as readonly string[]).includes(v);
}

/** C8: Interview ⇒ Positive ⇒ Replied. */
const IMPLIES: Partial<Record<Outcome, Outcome[]>> = {
  positive: ["replied"],
  not_now: ["replied"], // 1.7.0: a "not now" answer is a reply
  interview: ["positive", "replied"],
};

/** Adding implies the lower levels; removing a level removes the ones that imply it. */
export function expandChange(outcome: Outcome, action: "add" | "remove"): Outcome[] {
  if (action === "add") return [outcome, ...(IMPLIES[outcome] ?? [])];
  const dependents = (Object.keys(IMPLIES) as Outcome[]).filter((k) => IMPLIES[k]!.includes(outcome));
  return [outcome, ...dependents];
}

/** Current outcomes per normalised address: the last action per outcome wins. */
export function foldOutcomes(entries: readonly OutcomeEntry[]): Map<string, ContactOutcomes> {
  const state = new Map<string, { set: Map<Outcome, boolean>; at: string; notNowAt: string }>();
  for (const e of entries) {
    if (!isOutcome(e.outcome) || (e.action !== "add" && e.action !== "remove") || !isValidEmail(e.to)) continue;
    const to = normalizeEmail(e.to);
    const s = state.get(to) ?? { set: new Map(), at: "", notNowAt: "" };
    s.set.set(e.outcome, e.action === "add");
    if (e.outcome === "not_now") s.notNowAt = e.action === "add" ? e.timestamp : "";
    if (e.timestamp > s.at) s.at = e.timestamp;
    state.set(to, s);
  }
  const out = new Map<string, ContactOutcomes>();
  for (const [to, s] of state) {
    const outcomes = OUTCOMES.filter((o) => s.set.get(o));
    if (outcomes.length) out.set(to, { to, outcomes, at: s.at, ...(s.set.get("not_now") && s.notNowAt ? { notNowAt: s.notNowAt } : {}) });
  }
  return out;
}

/** The lines to append for one change, skipping outcomes already in that state. */
export function changeEntries(
  current: readonly Outcome[],
  to: string,
  outcome: Outcome,
  action: "add" | "remove",
  campaignId: string,
  source: "user" | "auto",
  nowIso: string,
): OutcomeEntry[] {
  const has = new Set(current);
  return expandChange(outcome, action)
    .filter((o) => (action === "add" ? !has.has(o) : has.has(o)))
    .map((o) => ({ timestamp: nowIso, to, campaignId, outcome: o, action, source }));
}
