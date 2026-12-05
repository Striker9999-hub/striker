/**
 * Sample email structure (FR07, M4 profile design §5). Pure and local: no
 * AI. Detects greeting, closing, length, paragraphs, sentence length, the
 * call to action and links. The user corrects greeting, closing and call
 * to action and picks the tone (P5). M6 uses the structure only, never the
 * sample's facts.
 */

export const SAMPLE_LIMITS = { maxChars: 3_000, maxWords: 250, maxLinks: 2, minWords: 20 } as const;

export type Tone = "formal" | "friendly" | "direct";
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
  const greeting = first >= 0 && GREETING.test(lines[first]!.trim()) ? lines[first]!.trim() : "";
  if (greeting) first++;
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
  /** Greeting, closing and call to action as confirmed by the user. */
  greeting: string;
  closing: string;
  callToAction: string;
  tone: Tone;
  savedAt: string;
}

export type SampleCheck = { ok: true; sample: Omit<SampleEmail, "savedAt"> } | { ok: false; message: string };

const isTone = (v: unknown): v is Tone => v === "formal" || v === "friendly" || v === "direct";

/** Checks what the user is saving. Warnings never block; these do. */
export function checkSample(input: { text: string; greeting?: string; closing?: string; callToAction?: string; tone?: unknown }): SampleCheck {
  const text = cleanSample(input.text);
  if (!text) return { ok: false, message: "Paste a sample email first." };
  if (text.length > SAMPLE_LIMITS.maxChars) return { ok: false, message: `The sample is longer than ${SAMPLE_LIMITS.maxChars.toLocaleString("en-US")} characters. Use one email, not a thread.` };
  if (!isTone(input.tone)) return { ok: false, message: "Pick a tone." };
  const line = (v: string | undefined) => (v ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  return { ok: true, sample: { text, greeting: line(input.greeting), closing: line(input.closing), callToAction: line(input.callToAction), tone: input.tone } };
}

/** Stored value → SampleEmail, or null when unusable. */
export function restoreSample(raw: unknown): SampleEmail | null {
  if (typeof raw !== "object" || raw === null) return null;
  const v = raw as Record<string, unknown>;
  if (typeof v.text !== "string") return null;
  const r = checkSample({ text: v.text, greeting: str(v.greeting), closing: str(v.closing), callToAction: str(v.callToAction), tone: v.tone });
  if (!r.ok) return null;
  return { ...r.sample, savedAt: typeof v.savedAt === "string" ? v.savedAt : "" };
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
