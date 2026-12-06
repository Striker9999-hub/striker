/**
 * Subject line checks (FR18, M6 design §7). The same rules apply to AI
 * subjects, filled template subjects and the sample's example subject.
 * "block" flags must be fixed before approval; "warn" flags are shown.
 */
import { subjectProblem } from "@/shared/textSafety";

/** Mirrors the sender's MAX_SUBJECT_LENGTH (apps-script/src/logic/queue.ts); a test keeps them equal. */
export const SENDER_MAX_SUBJECT = 200;
/** Mirrors the sender's MAX_BODY_LENGTH. */
export const SENDER_MAX_BODY = 20_000;

export const SUBJECT_LIMITS = { warnChars: 60, maxChars: SENDER_MAX_SUBJECT } as const;

export type SubjectCode = "empty" | "line_break" | "too_long_for_sender" | "unsafe_start" | "fake_reply" | "long" | "all_caps" | "punctuation" | "spam_words" | "identical";

export interface SubjectFlag {
  code: SubjectCode;
  severity: "block" | "warn";
  message: string;
}

/** "Re:", "Fwd:", "Fw:", and the German, French and Nordic forms (AW, WG, TR, SV, VS), any case and spacing. */
const FAKE_REPLY = /^\s*(?:re|fwd?|aw|wg|tr|sv|vs|antw)\s*(?:\[\d+\]|\(\d+\))?\s*:/i;
const PUNCTUATION = /!{2,}|\?{2,}|[!?]{3,}|!\?|\?!/;
const CAPS_WORD = /(?<![\p{L}\d])\p{Lu}{4,}(?![\p{L}\d])/gu;
const SPAM_PHRASES = [
  "free",
  "guarantee",
  "guaranteed",
  "urgent",
  "act now",
  "limited time",
  "risk-free",
  "risk free",
  "no obligation",
  "winner",
  "congratulations",
  "click here",
  "buy now",
  "cash",
  "earn money",
  "make money",
  "cheap",
  "discount",
  "special offer",
  "exclusive deal",
  "offer expires",
  "double your",
  "100%",
  "$$$",
];
const SPAM = new RegExp(`(?<![\\p{L}\\d])(?:${SPAM_PHRASES.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\p{L}\\d])`, "giu");

/**
 * Flags for one subject. `knownTerms` are acronyms that are fine in capitals
 * (from the profile and research: "GRPC", "NASA").
 */
export function checkSubject(subject: string, knownTerms: readonly string[] = []): SubjectFlag[] {
  const out: SubjectFlag[] = [];
  const s = subject.trim();
  const block = (code: SubjectCode, message: string) => out.push({ code, severity: "block", message });
  const warn = (code: SubjectCode, message: string) => out.push({ code, severity: "warn", message });
  if (!s) {
    block("empty", "The subject is empty.");
    return out;
  }
  if (/[\r\n]/.test(subject)) block("line_break", "The subject must be one line.");
  if (s.length > SUBJECT_LIMITS.maxChars) block("too_long_for_sender", `The subject is longer than ${SUBJECT_LIMITS.maxChars} characters, which your sender refuses.`);
  const unsafe = subjectProblem(s);
  if (unsafe) block("unsafe_start", unsafe);
  if (FAKE_REPLY.test(s)) block("fake_reply", "Don't start with “Re:” or “Fwd:”: this is a first email, and a fake reply prefix looks deceptive.");
  if (s.length > SUBJECT_LIMITS.warnChars && s.length <= SUBJECT_LIMITS.maxChars) warn("long", `${s.length} characters: subjects over about ${SUBJECT_LIMITS.warnChars} get cut off on phones.`);
  const known = new Set(knownTerms.map((t) => t.toUpperCase()));
  const caps = [...new Set((s.match(CAPS_WORD) ?? []).filter((w) => !known.has(w)))];
  if (caps.length) warn("all_caps", `Words in capitals read as shouting: ${caps.join(", ")}.`);
  if (PUNCTUATION.test(s)) warn("punctuation", "Repeated “!” or “?” looks like spam.");
  const spam = [...new Set((s.match(SPAM) ?? []).map((w) => w.toLowerCase()))];
  if (spam.length) warn("spam_words", `Words spam filters dislike: ${spam.map((w) => `“${w}”`).join(", ")}.`);
  return out;
}

export const blocks = (flags: readonly { severity: string }[]) => flags.some((f) => f.severity === "block");

/**
 * Indices of subjects shared by many contacts in one batch: more than 3, or
 * more than half of a batch of at least 4.
 */
export function identicalSubjects(subjects: readonly string[]): Set<number> {
  const norm = subjects.map((s) => s.replace(/\s+/g, " ").trim().toLowerCase());
  const counts = new Map<string, number>();
  for (const s of norm) if (s) counts.set(s, (counts.get(s) ?? 0) + 1);
  const out = new Set<number>();
  norm.forEach((s, i) => {
    const n = counts.get(s) ?? 0;
    if (s && (n > 3 || (subjects.length >= 4 && n * 2 > subjects.length))) out.add(i);
  });
  return out;
}

export const IDENTICAL_SUBJECT: SubjectFlag = {
  code: "identical",
  severity: "warn",
  message: "Many contacts in this batch get this same subject; identical subjects raise spam risk.",
};
