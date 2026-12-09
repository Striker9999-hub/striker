/**
 * 1.16.0: naming the user's copy of the template from the setup wizard.
 * Google names a copy "Copy of Striker"; Striker renames only that name,
 * never one the user chose (in Google's Copy dialog or later).
 */

/** The template Sheet's own name; its copies start as "Copy of <this>". */
export const TEMPLATE_SHEET_NAME = "Striker";
export const UNRENAMED_COPY_NAME = `Copy of ${TEMPLATE_SHEET_NAME}`;
export const MAX_SHEET_NAME = 100;

/** A usable Sheet name (trimmed, single spaces), or null. */
export function cleanSheetName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(raw.replace(/[\t\n\r]/g, " "))) return null;
  const name = raw.replace(/\s+/g, " ").trim();
  return name && name.length <= MAX_SHEET_NAME ? name : null;
}

/** True while the Sheet still has the name Google gave the copy. */
export function isUnrenamedCopy(current: string): boolean {
  return current.trim() === UNRENAMED_COPY_NAME;
}
