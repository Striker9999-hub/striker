/**
 * Every flag for every draft in a batch (M6 design §9): the email checks
 * (checkDraft), the AI checks (aiFlags, recomputed from the draft's own
 * snapshots so edits and accepted terms count), and the batch-level
 * identical subject and body warnings. Blocking flags stop approval.
 */
import { checkDraft, IDENTICAL_BODY, identicalBodies, type EmailFlag } from "./emailAssembly";
import { aiFlags, companyNamesOf, fillerPhrases, LINE_BANNED, selfClaims } from "./drafting";
import { signatureFor, type Draft, type DraftBatch } from "./draftStore";
import { IDENTICAL_SUBJECT, identicalSubjects } from "./subjectChecks";

/** Drafts that would be queued on approval. */
export const toSend = (b: DraftBatch) => b.drafts.filter((d) => d.state === "drafted");

export function draftFlags(d: Draft, signature: string, knownTerms: readonly string[] = [], optOutLine?: string): EmailFlag[] {
  const companyNames = companyNamesOf(d);
  const flags = checkDraft({ subject: d.subject, text: d.text, signature: signatureFor(d, signature), contact: d.fields, companyNames, ...(optOutLine ? { optOutLine } : {}), ...(d.personalLine ? { personalLine: d.personalLine } : {}) }, knownTerms);
  if (d.mode === "ai" && d.ai) flags.push(...aiFlags({ subject: d.subject, text: d.text, ...(d.staleSince ? { staleSince: d.staleSince } : {}), ai: d.ai, companyNames }));
  // Lines from before the About you check: claims about the sender go to review (until the user edits the draft).
  if (d.mode === "template" && d.personalLine && !d.personalLineAbout && !d.edited) {
    const claims = selfClaims(d.personalLine);
    if (claims.length)
      flags.push({
        code: "self_claim",
        severity: "warn",
        message: `The AI personal line says something about you (${claims.map((c) => `“${c}”`).join(", ")}) that Striker can't check against your profile yet. Keep it only if it's true, or edit it.`,
        where: "body",
      });
  }
  // Ready-made emails are yours, as written: stock phrases are pointed out, never blocking.
  if (d.ready && d.templateReason === "ready") {
    const phrases = [...new Set([...fillerPhrases(d.text), ...LINE_BANNED.filter(([re]) => re.test(d.text)).map(([, l]) => l)])];
    if (phrases.length)
      flags.push({
        code: "filler",
        severity: "warn",
        message: `Sounds like a template: ${phrases.map((p) => `“${p}”`).join(", ")}. Emails in your own words get more replies; change it if you like.`,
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
