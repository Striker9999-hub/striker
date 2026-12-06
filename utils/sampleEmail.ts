/**
 * Sample email structure (FR07, M4 profile design §5). Pure and local: no
 * AI. Detects greeting, closing, length, paragraphs, sentence length, the
 * call to action and links. The user corrects greeting, closing and call
 * to action and picks the tone (P5). M6 uses the structure only, never the
 * sample's facts.
 */

import { checkSubject } from "./subjectChecks";

export const SAMPLE_LIMITS = { maxChars: 3_000, maxWords: 250, maxLinks: 2, minWords: 20 } as const;

export type Tone = "formal" | "friendly" | "direct";
export const EXAMPLE_SUBJECT_CHARS = 120;
export const TONES: readonly { value: Tone; label: string; hint: string }[] = [
  { value: "formal", label: "Formal", hint: "Dear …, complete sentences, no contractions." },
  { value: "friendly", label: "Friendly professional", hint: "Warm and polite, light contractions." },
  { value: "direct", label: "Direct", hint: "Short, to the point, the ask up front." },
];

export interface SampleStructure {
  greeting: string;
  closing: string;
  callToAction: string;
  /** Words in the body (between greeting and closing). */
  words: number;
  paragraphs: number;
  avgSentenceWords: number;
  links: number;
}

export type SampleWarning = "too_many_links" | "too_long" | "too_short" | "has_opt_out" | "placeholders";

export const SAMPLE_WARNINGS: Record<SampleWarning, string> = {
  too_many_links: `More than ${SAMPLE_LIMITS.maxLinks} links. Striker's emails have at most ${SAMPLE_LIMITS.maxLinks}, so drafts won't copy this.`,
  too_long: `Longer than ${SAMPLE_LIMITS.maxWords} words. Short outreach emails tend to get more replies.`,
  too_short: `Shorter than ${SAMPLE_LIMITS.minWords} words; there's little structure to learn from.`,
  has_opt_out: "This sample already has an opt-out line. Striker adds its own fixed line to every email, so drafts won't copy this one.",
  placeholders: "This sample has placeholders such as [Name] or {{company}}. Drafts use real details instead.",
};

const GREETING = /^(?:hi|hello|hey|dear|good\s+(?:morning|afternoon|evening)|greetings|hallo|guten\s+tag|liebe[rs]?|sehr\s+geehrte[rs]?|bonjour|hola)\b.{0,60}$/i;
const CLOSING =
  /^(?:best(?:\s+regards|\s+wishes)?|kind\s+regards|warm\s+regards|warmly|regards|thanks(?:\s+(?:so\s+much|again|in\s+advance))?|thank\s+you|many\s+thanks|cheers|sincerely|yours\s+(?:sincerely|truly|faithfully)|all\s+the\s+best|talk\s+soon|viele\s+grüße|beste\s+grüße|mit\s+freundlichen\s+grüßen|cordialement|saludos)[\s,.!]*$/i;
const CTA_WORDS = /\b(?:chat|call|talk|meet|coffee|open\s+to|would\s+you|could\s+we|happy\s+to|let\s+me\s+know|minutes|available|interested\s+in\s+hearing)\b/i;
const LINK = /\bhttps?:\/\/[^\s<>()]+|\bwww\.[^\s<>()]+/gi;
const OPT_OUT = /\b(?:unsubscribe|opt[-\s]?out|no\s+longer\s+(?:wish|want)\s+to|don['’]t\s+want\s+to\s+hear|reply\s+["'“]?stop)\b/i;
const PLACEHOLDER = /\[[A-Za-z][^\]\n]{0,30}\]|\{\{?\s*[A-Za-z_][\w\s]{0,30}\}?\}|<<?[A-Z][A-Z _]{1,20}>>?/;

/** For the template checks (FR30): the same detection as the sample's. */
export const looksLikeGreeting = (line: string) => GREETING.test(line.trim());
export const looksLikeClosing = (line: string) => CLOSING.test(line.trim());
export const hasOwnOptOut = (text: string) => OPT_OUT.test(text);


const GREETING_WORD =
  /^(?:good\s+(?:morning|afternoon|evening)|guten\s+tag|sehr\s+geehrte[rs]?|liebe[rs]?|hi|hello|hey|dear|greetings|hallo|bonjour|hola)\b/i;
const HONORIFIC = /^(?:mr|mrs|ms|miss|mx|dr|prof|herr|frau|monsieur|madame|mme|sr|sra|señor|señora)\.?$/i;
/** Addressed to a group or a role, not a person: kept as written. */
const GENERIC_ADDRESSEE =
  /^(?:there|team|all|everyone|everybody|folks|friends|colleagues|sir|madam|sir\s+or\s+madam|sir\/madam|hiring\s+(?:manager|team)|recruiter|recruiting\s+team|[\p{L}]+\s+team|zusammen|alle|à\s+tous|todos)$/iu;
const NAME_WORD = /^\p{Lu}[\p{L}'’-]*$/u;

/**
 * A greeting as a per-contact pattern: the sample's name becomes
 * {first_name} ("Dear Rahul," → "Dear {first_name},"). Two names become
 * "{first_name} {last_name}". With a title ("Dear Ms. Lee,") the title is
 * dropped, since Striker doesn't know each contact's title: "Dear
 * {first_name} {last_name},"; German "Sehr geehrte Frau Lee," becomes the
 * neutral "Guten Tag {first_name} {last_name},". Greetings without a name
 * ("Hi there,", "Hello team,") and ones already using placeholders are
 * returned unchanged.
 */
export function greetingPattern(greeting: string): string {
  const g = greeting.replace(/\s+/g, " ").trim();
  const word = GREETING_WORD.exec(g);
  if (!word || g.includes("{")) return g;
  const rest = g.slice(word[0].length);
  const m = /^(\s*,?\s*)(.*?)(\s*[,!.:;]*)$/u.exec(rest);
  if (!m) return g;
  const [, gap, who, end] = m as unknown as [string, string, string, string];
  if (!who || GENERIC_ADDRESSEE.test(who)) return g;
  const parts = who.split(" ");
  const titled = parts.length > 1 && HONORIFIC.test(parts[0]!);
  const names = titled ? parts.slice(1) : parts;
  if (names.length === 0 || names.length > 3 || !names.every((n) => NAME_WORD.test(n))) return g;
  const placeholder = titled || names.length > 1 ? "{first_name} {last_name}" : "{first_name}";
  const opener = titled && /^sehr\s+geehrte/i.test(word[0]) ? "Guten Tag" : word[0];
  return `${opener}${gap || " "}${placeholder}${end}`;
}

const words = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

function sentences(text: string): string[] {
  return text
    .replace(LINK, "link")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => words(s) > 0);
}

export function cleanSample(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** The detected structure. */
export function analyzeSample(raw: string): SampleStructure {
  const text = cleanSample(raw);
  const lines = text.split("\n");
  let first = lines.findIndex((l) => l.trim());
  const greetingLine = first >= 0 && GREETING.test(lines[first]!.trim()) ? lines[first]!.trim() : "";
  const greeting = greetingPattern(greetingLine);
  if (greetingLine) first++;
  let closingAt = -1;
  for (let i = lines.length - 1; i >= Math.max(first, 0); i--) {
    if (CLOSING.test(lines[i]!.trim())) {
      closingAt = i;
      break;
    }
  }
  const closing = closingAt >= 0 ? lines[closingAt]!.trim() : "";
  const body = lines.slice(Math.max(first, 0), closingAt >= 0 ? closingAt : lines.length).join("\n").trim();
  const paragraphs = body ? body.split(/\n\s*\n/).filter((p) => p.trim()).length : 0;
  const sents = sentences(body);
  const questions = sents.filter((s) => s.endsWith("?"));
  const callToAction = questions.at(-1) ?? [...sents].reverse().find((s) => CTA_WORDS.test(s)) ?? "";
  const bodyWords = words(body);
  return {
    greeting,
    closing,
    callToAction,
    words: bodyWords,
    paragraphs,
    avgSentenceWords: sents.length ? Math.round(bodyWords / sents.length) : 0,
    links: (text.match(LINK) ?? []).length,
  };
}

export function sampleWarnings(raw: string, structure = analyzeSample(raw)): SampleWarning[] {
  const text = cleanSample(raw);
  const out: SampleWarning[] = [];
  if (structure.links > SAMPLE_LIMITS.maxLinks) out.push("too_many_links");
  if (structure.words > SAMPLE_LIMITS.maxWords) out.push("too_long");
  if (structure.words < SAMPLE_LIMITS.minWords) out.push("too_short");
  if (OPT_OUT.test(text)) out.push("has_opt_out");
  if (PLACEHOLDER.test(text)) out.push("placeholders");
  return out;
}

export interface SampleEmail {
  text: string;
  /** Greeting (a pattern with {first_name}, see greetingPattern), closing and call to action as confirmed by the user. */
  greeting: string;
  closing: string;
  callToAction: string;
  tone: Tone;
  /** Optional example subject: style only (length, tone), never copied (FR18). */
  exampleSubject?: string;
  savedAt: string;
}

export type SampleCheck = { ok: true; sample: Omit<SampleEmail, "savedAt"> } | { ok: false; message: string };

const isTone = (v: unknown): v is Tone => v === "formal" || v === "friendly" || v === "direct";

/** Checks what the user is saving. Warnings never block; these do. */
export function checkSample(input: { text: string; greeting?: string; closing?: string; callToAction?: string; tone?: unknown; exampleSubject?: string }): SampleCheck {
  const text = cleanSample(input.text);
  if (!text) return { ok: false, message: "Paste a sample email first." };
  if (text.length > SAMPLE_LIMITS.maxChars) return { ok: false, message: `The sample is longer than ${SAMPLE_LIMITS.maxChars.toLocaleString("en-US")} characters. Use one email, not a thread.` };
  if (!isTone(input.tone)) return { ok: false, message: "Pick a tone." };
  const line = (v: string | undefined) => (v ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  const exampleSubject = line(input.exampleSubject).slice(0, EXAMPLE_SUBJECT_CHARS);
  if (exampleSubject) {
    const bad = checkSubject(exampleSubject).find((f) => f.severity === "block");
    if (bad) return { ok: false, message: `Example subject: ${bad.message}` };
  }
  return {
    ok: true,
    sample: { text, greeting: greetingPattern(line(input.greeting)), closing: line(input.closing), callToAction: line(input.callToAction), tone: input.tone, ...(exampleSubject ? { exampleSubject } : {}) },
  };
}

/** Stored value → SampleEmail, or null when unusable. */
export function restoreSample(raw: unknown): SampleEmail | null {
  if (typeof raw !== "object" || raw === null) return null;
  const v = raw as Record<string, unknown>;
  if (typeof v.text !== "string") return null;
  const r = checkSample({ text: v.text, greeting: str(v.greeting), closing: str(v.closing), callToAction: str(v.callToAction), tone: v.tone, exampleSubject: str(v.exampleSubject) });
  if (!r.ok) return null;
  return { ...r.sample, savedAt: typeof v.savedAt === "string" ? v.savedAt : "" };
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
