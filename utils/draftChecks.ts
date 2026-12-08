/**
 * Every flag for every draft in a batch (M6 design §9): the email checks
 * (checkDraft), the AI checks (aiFlags, recomputed from the draft's own
 * snapshots so edits and accepted terms count), and the batch-level
 * identical subject and body warnings. Blocking flags stop approval.
 */
import { checkDraft, IDENTICAL_BODY, identicalBodies, type EmailFlag } from "./emailAssembly";
import { aiFlags, companyNamesOf, selfClaims } from "./drafting";
import type { Draft, DraftBatch } from "./draftStore";
import { IDENTICAL_SUBJECT, identicalSubjects } from "./subjectChecks";

/** Drafts that would be queued on approval. */
export const toSend = (b: DraftBatch) => b.drafts.filter((d) => d.state === "drafted");

export function draftFlags(d: Draft, signature: string, knownTerms: readonly string[] = [], optOutLine?: string): EmailFlag[] {
  const companyNames = companyNamesOf(d);
  const flags = checkDraft({ subject: d.subject, text: d.text, signature, contact: d.fields, companyNames, ...(optOutLine ? { optOutLine } : {}) }, knownTerms);
  if (d.mode === "ai" && d.ai) flags.push(...aiFlags({ subject: d.subject, text: d.text, ...(d.staleSince ? { staleSince: d.staleSince } : {}), ai: d.ai, companyNames }));
  // The AI personal line can't be checked against the profile yet: claims about the sender go to review (until the user edits the draft).
  if (d.mode === "template" && d.personalLine && !d.edited) {
    const claims = selfClaims(d.personalLine);
    if (claims.length)
      flags.push({
        code: "self_claim",
        severity: "warn",
        message: `The AI personal line says something about you (${claims.map((c) => `“${c}”`).join(", ")}) that Striker can't check against your profile yet. Keep it only if it's true, or edit it.`,
        where: "body",
      });
  }
  return flags;
}

export function batchFlags(b: DraftBatch, signature: string, knownTerms: readonly string[] = [], optOutLine?: string): Map<string, EmailFlag[]> {
  const out = new Map<string, EmailFlag[]>();
  const sending = toSend(b);
  const sameSubject = identicalSubjects(sending.map((d) => d.subject));
  const sameBody = identicalBodies(sending.map((d) => d.text));
  sending.forEach((d, i) => {
    const flags = draftFlags(d, signature, knownTerms, optOutLine);
    if (sameSubject.has(i)) flags.push({ ...IDENTICAL_SUBJECT, where: "subject" });
    if (sameBody.has(i)) flags.push(IDENTICAL_BODY);
    flags.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "block" ? -1 : 1));
    out.set(d.id, flags);
  });
  return out;
}

/** Drafts with at least one blocking flag. */
export function blockedDrafts(flags: ReadonlyMap<string, EmailFlag[]>): string[] {
  return [...flags.entries()].filter(([, f]) => f.some((x) => x.severity === "block")).map(([id]) => id);
}
