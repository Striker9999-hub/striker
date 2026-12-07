/**
 * The opt-out line every email must carry (FR18, NFR16, NFR17).
 *
 * The sender refuses to queue or send a body without it, and the extension
 * offers no setting to remove it.
 */

/** Since sender 1.5.0: softer and personal, still a clear way to opt out. */
export const OPT_OUT_LINE = "If this isn't relevant, just let me know and I won't follow up.";

/**
 * Lines accepted as well, so emails queued before 1.5.0 still send and an
 * older extension can still queue. New emails always get OPT_OUT_LINE.
 */
export const LEGACY_OPT_OUT_LINES: readonly string[] = [
  "If you'd prefer not to hear from me again, just reply 'no thanks' and I won't contact you further.",
];

function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

const ACCEPTED = [OPT_OUT_LINE, ...LEGACY_OPT_OUT_LINES].map(normalize);

/** True when `line` is an accepted opt-out line (whitespace-insensitive). */
export function isOptOutLine(line: string): boolean {
  return ACCEPTED.includes(normalize(line));
}

/** True when some line of `body` is an accepted opt-out line. */
export function hasOptOutLine(body: unknown): boolean {
  if (typeof body !== "string") return false;
  return body.split(/\r?\n/).some(isOptOutLine);
}

/** Returns `body` with the opt-out line appended on its own paragraph if missing. */
export function withOptOutLine(body: string): string {
  if (hasOptOutLine(body)) return body;
  const trimmed = body.replace(/\s+$/, "");
  return trimmed === "" ? OPT_OUT_LINE : `${trimmed}\n\n${OPT_OUT_LINE}`;
}
