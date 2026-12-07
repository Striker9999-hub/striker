/**
 * The From display name (sender 1.5.0): the first line of the user's
 * signature, so name and signature match (NFR16: truthful sender identity).
 * Used by the extension (to send it) and the sender (to check it again).
 */

export const MAX_FROM_NAME_LENGTH = 60;

/**
 * A usable display name, or "" when the text isn't one (an address, a link,
 * a phone number, no letters, too long). "" means Gmail's own account name.
 */
export function cleanFromName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const name = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (name === "" || name.length > MAX_FROM_NAME_LENGTH) return "";
  if (/[<>"@\\]|https?:|www\./i.test(name)) return "";
  if (!/\p{L}/u.test(name)) return "";
  return name;
}

/** The signature's first non-empty line, cleaned. */
export function fromNameOfSignature(signature: string): string {
  const first = signature.split(/\r?\n/).find((l) => l.trim() !== "") ?? "";
  return cleanFromName(first);
}
