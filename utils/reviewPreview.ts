/**
 * Review shows the finished email with each warning at the exact spot
 * (UX redesign §5.3). Pure helpers: where a flag goes, and the one-click
 * "Remove sentence" fix.
 */
import type { EmailFlag } from "./emailAssembly";

export interface PlacedBody {
  /** Each line of the finished email, with the flags that point at it. */
  lines: { text: string; flags: EmailFlag[] }[];
  /** Body flags with no single line to point at (shown above the body). */
  top: EmailFlag[];
  subject: EmailFlag[];
}

/** A pattern for the line a flag is about, when the flag itself doesn't name a term. */
const LINE_PATTERNS: Partial<Record<EmailFlag["code"], RegExp>> = {
  placeholder: /\{[a-z_]+\}|\[[A-Z][^\]]*\]/,
  http_link: /http:\/\//i,
};

export function placeFlags(body: string, flags: readonly EmailFlag[]): PlacedBody {
  const lines = body.split("\n").map((text) => ({ text, flags: [] as EmailFlag[] }));
  const top: EmailFlag[] = [];
  const subject: EmailFlag[] = [];
  for (const f of flags) {
    if (f.where === "subject") {
      subject.push(f);
      continue;
    }
    const needle = f.term?.toLowerCase();
    const pattern = LINE_PATTERNS[f.code];
    const i = needle ? lines.findIndex((l) => l.text.toLowerCase().includes(needle)) : pattern ? lines.findIndex((l) => pattern.test(l.text)) : f.code === "wrong_name" ? lines.findIndex((l) => l.text.trim() !== "") : -1;
    if (i >= 0) lines[i]!.flags.push(f);
    else top.push(f);
  }
  return { lines, top, subject };
}

/**
 * The text without the sentence that contains `term` (the first one, case
 * ignored). A line left empty is removed with it. Null when the term isn't
 * in the text.
 */
export function removeSentence(text: string, term: string): string | null {
  const needle = term.toLowerCase();
  const lines = text.split("\n");
  const i = lines.findIndex((l) => l.toLowerCase().includes(needle));
  if (i < 0) return null;
  const sentences = lines[i]!.split(/(?<=[.!?])\s+/);
  const kept = sentences.filter((s, k) => k !== sentences.findIndex((x) => x.toLowerCase().includes(needle)));
  const line = kept.join(" ").trim();
  if (line) {
    lines[i] = line;
    return lines.join("\n");
  }
  lines.splice(i, 1);
  // Don't leave two blank lines where a paragraph was.
  if (i > 0 && lines[i - 1]?.trim() === "" && (lines[i]?.trim() ?? "") === "") lines.splice(i, 1);
  return lines.join("\n");
}

/** Flags whose fix is taking the sentence out. */
export const REMOVABLE: ReadonlySet<EmailFlag["code"]> = new Set(["unsupported", "filler", "familiarity", "hiring_claim", "self_claim", "inferred_fact"]);
