/**
 * The opt-out line every email must carry (FR18, NFR16, NFR17).
 *
 * Since sender 1.7.0 the user writes their own line in Profile (default
 * DEFAULT_OPT_OUT_LINE). The extension sends it with each email; the sender
 * stores it on the Queue row (covered by the content hash) and refuses to
 * queue or send a body that has neither that line nor a built-in one on a
 * line of its own.
 *
 * Since sender 1.12.0 the user may turn the line off (Settings → Your email,
 * on by default). The email then carries OPT_OUT_OFF as its line, which the
 * sender stores and hashes like any line and which waives the check.
 */

/** The default line (1.7.0): gentle, and a reply still stops further emails. */
export const DEFAULT_OPT_OUT_LINE = "If the timing isn't right, just let me know and I'll hold off for now.";
/** Built-in line for emails Striker writes itself (test email, pause alert). */
export const OPT_OUT_LINE = DEFAULT_OPT_OUT_LINE;

/**
 * Earlier built-in lines, accepted as well, so emails queued before still
 * send and an older extension can still queue.
 */
export const LEGACY_OPT_OUT_LINES: readonly string[] = [
  "If this isn't relevant, just let me know and I won't follow up.", // 1.5.0 – 1.6.0
  "If you'd prefer not to hear from me again, just reply 'no thanks' and I won't contact you further.", // before 1.5.0
];

export const MAX_OPT_OUT_LINE_LENGTH = 200;

/**
 * Sender 1.12.0: the email's opt-out line when the user turned the line off.
 * Never a usable line (no words), so it can't be confused with one.
 */
export const OPT_OUT_OFF = "-";

function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

const BUILT_IN = [DEFAULT_OPT_OUT_LINE, ...LEGACY_OPT_OUT_LINES].map(normalize);

/**
 * Why a user's line can't be used, or null. Hard rules only (the sender
 * applies them too): one line, not empty, not too long, has words.
 */
export function optOutLineProblem(line: unknown): string | null {
  if (typeof line !== "string" || normalize(line) === "") return "Write an opt-out line.";
  if (/[\r\n]/.test(line.trim())) return "Keep the opt-out line on one line.";
  if (normalize(line).length > MAX_OPT_OUT_LINE_LENGTH) return `Keep the opt-out line under ${MAX_OPT_OUT_LINE_LENGTH} characters.`;
  if (!/\p{L}{2,}/u.test(line)) return "Write the opt-out line in words.";
  return null;
}

/** The user's line, cleaned, or "" when it can't be used. */
export function cleanOptOutLine(line: unknown): string {
  return optOutLineProblem(line) === null ? normalize(line as string) : "";
}

const REPLY_WORDS = /\b(reply|replies|respond|let me know|tell me|write back|say so|just say|drop me a line|message me|email me back)\b/i;
const STOP_WORDS = /\b(won'?t|will not|hold off|stop|no more|not (?:contact|email|write|follow)|remove|unsubscribe|leave you|never|again|further|follow[- ]?up)\b/i;

/**
 * A gentle warning (never a block) when the line doesn't seem to say that a
 * reply stops further emails. Heuristic: a way to answer plus a promise to stop.
 */
export function optOutLineWarning(line: string): string | null {
  if (optOutLineProblem(line)) return null;
  if (REPLY_WORDS.test(line) && STOP_WORDS.test(line)) return null;
  return "This line may not tell the reader that a reply stops further emails. For example: \"just let me know and I'll hold off\".";
}

/** True when `line` is a built-in opt-out line or the given custom one (whitespace-insensitive). */
export function isOptOutLine(line: string, custom = ""): boolean {
  const n = normalize(line);
  if (n === "") return false;
  if (BUILT_IN.includes(n)) return true;
  const c = cleanOptOutLine(custom);
  return c !== "" && n === c;
}

/** True when some line of `body` is an accepted opt-out line. */
export function hasOptOutLine(body: unknown, custom = ""): boolean {
  if (typeof body !== "string") return false;
  return body.split(/\r?\n/).some((l) => isOptOutLine(l, custom));
}

/** True when `body` is fine to queue: the line is turned off (OPT_OUT_OFF) or the body has an accepted line. */
export function optOutSatisfied(body: unknown, line: unknown = ""): boolean {
  if (line === OPT_OUT_OFF) return true;
  return hasOptOutLine(body, typeof line === "string" ? line : "");
}

/** Returns `body` with the opt-out line (custom, else the default) appended on its own paragraph if missing. */
export function withOptOutLine(body: string, custom = ""): string {
  if (hasOptOutLine(body, custom)) return body;
  const line = cleanOptOutLine(custom) || DEFAULT_OPT_OUT_LINE;
  const trimmed = body.replace(/\s+$/, "");
  return trimmed === "" ? line : `${trimmed}\n\n${line}`;
}
