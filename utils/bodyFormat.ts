/**
 * Auto-format ready-made bodies (11 Dec 2026). A body written as one block
 * (no blank line) is split into paragraphs without changing a word: the
 * greeting alone, paragraphs of 2–3 sentences (a new one earlier at a
 * topic change), and the closing ("Warm regards,") alone before the
 * signature. Code only; the result is checked to hold exactly the same
 * words in the same order, else the body is left as it was.
 */

/** CRLF/CR → LF, no trailing spaces on a line, at most one blank line in a row, no blank lines at the ends. */
export function normalizeBody(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/[ \t\u00a0]+$/g, "").replace(/(?<=\S)[ \t]{2,}/g, " "))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const GREETING = /^((?:hi|hello|hey|dear|good (?:morning|afternoon|evening)|greetings)\b[^,.!?\n]{0,40}[,!:])\s*/i;
const CLOSING = /(?:^|\s)((?:[Ww]arm(?:est)? [Rr]egards|[Kk]ind(?:est)? [Rr]egards|[Bb]est [Rr]egards|[Bb]est [Ww]ishes|[Aa]ll the best|[Mm]any thanks|[Tt]hanks again|[Tt]hank you|[Tt]hanks|[Rr]egards|[Bb]est|[Cc]heers|[Ss]incerely|[Yy]ours sincerely|[Yy]ours truly|[Rr]espectfully|[Tt]alk soon)(?:[,!]|(?=\s*$)))(?=\s*(?:\p{Lu}[\p{L}.'-]*(?:\s+\p{Lu}[\p{L}.'-]*){0,3})?\s*$)/u;
/** A sentence that starts a new topic (a request, a turn, a sign-off line). */
const TOPIC = /^(?:however|also|in addition|additionally|besides|meanwhile|separately|finally|lastly|on another note|that said|by the way|would you|could you|could we|would it|are you|do you|if you|if it|i(?:'d| would) (?:love|like|welcome|be happy|appreciate)|please|let me know|happy to|feel free)\b/i;
const SENTENCE = /(?<=[.!?…])["')\]]?\s+(?=["'(\[]?[\p{Lu}\d])/u;

const words = (t: string) => t.split(/\s+/).filter(Boolean);
const sameWords = (a: string, b: string) => words(a).join(" ") === words(b).join(" ");

function paragraphs(text: string): string[] {
  const sentences = text.split(SENTENCE).map((x) => x.trim()).filter(Boolean);
  const out: string[][] = [];
  let cur: string[] = [];
  for (const s of sentences) {
    const len = cur.join(" ").length;
    if (cur.length >= 3 || (cur.length >= 2 && (TOPIC.test(s) || len > 280)) || (cur.length >= 1 && len > 400)) {
      out.push(cur);
      cur = [];
    }
    cur.push(s);
  }
  if (cur.length) out.push(cur);
  return out.map((p) => p.join(" "));
}

export interface Formatted {
  body: string;
  /** False when the body already had paragraphs or nothing could be split. */
  changed: boolean;
}

export function formatBody(raw: string): Formatted {
  const text = normalizeBody(raw);
  if (!text || text.includes("\n\n")) return { body: text, changed: false };
  let rest = text.replace(/[ \t]+/g, " ");
  const parts: string[] = [];

  const lines = rest.split("\n");
  // Greeting: its own line already, or the start of the first line ("Hi Ann, I saw…").
  const g = GREETING.exec(lines[0]!);
  if (g && lines[0]!.trim().length > g[0].trim().length) {
    parts.push(g[1]!);
    lines[0] = lines[0]!.slice(g[0].length);
  } else if (g) parts.push(lines.shift()!.trim());

  // Closing: the last line(s) "Best regards,\nSam" or the end of the last line ("… soon. Best regards, Sam").
  let closing = "";
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 3); i--) {
    const m = CLOSING.exec(lines[i]!);
    if (!m) continue;
    const at = lines[i]!.indexOf(m[1]!, m.index);
    const before = lines[i]!.slice(0, at).trim();
    const after = lines[i]!.slice(at + m[1]!.length).trim();
    closing = [m[1]!, after, ...lines.slice(i + 1).map((l) => l.trim())].filter(Boolean).join("\n");
    lines.splice(i, lines.length - i, ...(before ? [before] : []));
    break;
  }

  for (const line of lines) if (line.trim()) parts.push(...paragraphs(line.trim()));
  if (closing) parts.push(closing);
  const body = parts.join("\n\n");
  rest = body;
  if (!sameWords(text, rest)) return { body: text, changed: false };
  return { body: rest, changed: rest !== text };
}
