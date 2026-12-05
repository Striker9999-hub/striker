/**
 * Removes obvious personal contact details from resume text before it goes
 * to Gemini (M4 profile design §3.1): email addresses, phone numbers, street
 * addresses and dates of birth. Links, city/country on their own, and job
 * and education dates stay. Not perfect; the page shows what was removed and
 * lets the user edit the text before sending.
 */

export type RemovedKind = "email" | "phone" | "address" | "birth_date";

export interface Removed {
  kind: RemovedKind;
  value: string;
}

export const REMOVED_MARK = "[removed]";

export const REMOVED_LABELS: Record<RemovedKind, string> = {
  email: "Email",
  phone: "Phone",
  address: "Address",
  birth_date: "Date of birth",
};

const EMAIL = /(?:mailto:)?[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/gi;

const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";
const DATE =
  `(?:\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}[./-]\\d{1,2}[./-]\\d{2,4}|\\d{1,2}(?:st|nd|rd|th)?\\.?\\s+${MONTH}\\s+\\d{4}|${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4})`;
const BIRTH = new RegExp(
  `(?:date\\s+of\\s+birth|birth\\s*date|d\\.?o\\.?b\\.?|born(?:\\s+on)?|geburtsdatum|geboren(?:\\s+am)?|date\\s+de\\s+naissance|n[ée]e?\\s+le)\\s*[:\\-–]?\\s*${DATE}`,
  "gi",
);

/** Street words, either first-letter case ("Street", "street", "St."). */
const STREET_WORDS = ["street", "st", "road", "rd", "avenue", "ave", "lane", "ln", "drive", "dr", "boulevard", "blvd", "way", "court", "ct", "place", "pl", "terrace", "close", "crescent", "square", "sq", "parkway", "highway", "hwy"]
  .map((w) => `[${w[0]!.toUpperCase()}${w[0]}]${w.slice(1)}\\.?`)
  .join("|");
/** "12 Baker Street…", "221B Baker St., London NW1 6XE" (to the end of the line). */
const ADDRESS_NUMBER_FIRST = new RegExp(
  `\\b\\d{1,5}[A-Za-z]?,?\\s+(?:[A-Z][\\w'’.-]*\\s+){1,4}(?:${STREET_WORDS})(?=[\\s,.]|$)[^\\n]*`,
  "g",
);
/** "Hauptstraße 5…", "Rue de la Paix 12…", "Calle Mayor 3…" (to the end of the line). */
const ADDRESS_STREET_FIRST =
  /(?:\b[A-ZÄÖÜ][\wäöüß-]*(?:straße|strasse|str\.|weg|gasse|platz|allee|ring|damm)|\b(?:Rue|Calle|Via|Avenida|Rua|Avenue|Boulevard)\s+(?:[\wÀ-ÿ'’.-]+\s+){0,4}?)\s*\d{1,4}[a-z]?\b[^\n]*/g;
/** "Address: …" lines. */
const ADDRESS_LABEL = /^[ \t]*(?:home\s+|postal\s+|street\s+)?(?:address|adresse|anschrift|dirección|indirizzo)[ \t]*[:\-–][ \t]*\S[^\n]*/gim;

/** Phone candidates on one line: digits with spaces, dots, dashes, slashes or brackets. */
const PHONE = /(?<![\w@/#.-])(?:\+|00)?\(?\d[\d \t().\-/]{5,24}\d(?![\w@/-])/g;

function looksLikePhone(raw: string): boolean {
  const v = raw.trim();
  const digits = v.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return false;
  // Year ranges and dates: "2019 - 2023", "2019–2023", "01.02.2020", "2020-01-31".
  if (/^(?:19|20)\d{2}\s*[-/–]\s*(?:19|20)\d{2}$/.test(v)) return false;
  if (/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(v) || /^\d{4}-\d{1,2}-\d{1,2}$/.test(v)) return false;
  const groups = v.split(/[^\d]+/).filter(Boolean);
  // ISBNs ("978-3-16-148410-0").
  if (/^97[89]\b/.test(v) && groups.length >= 4) return false;
  if (groups.every((g) => /^(?:19|20)\d{2}$/.test(g))) return false;
  // A plain number without separators or "+" is not reliably a phone (IDs, amounts).
  if (!/[+()\s.\-/]/.test(v)) return false;
  return true;
}

/** Text with contact details replaced by "[removed]", and what was removed. */
export function removeContactDetails(text: string): { text: string; removed: Removed[] } {
  const removed: Removed[] = [];
  const note = (kind: RemovedKind, value: string) => {
    const v = value.trim().replace(/[\s,;]+$/, "");
    if (v && !removed.some((r) => r.kind === kind && r.value === v)) removed.push({ kind, value: v });
  };
  let out = text.replace(EMAIL, (m) => {
    note("email", m.replace(/^mailto:/i, ""));
    return REMOVED_MARK;
  });
  out = out.replace(BIRTH, (m) => {
    note("birth_date", m);
    return REMOVED_MARK;
  });
  for (const re of [ADDRESS_LABEL, ADDRESS_NUMBER_FIRST, ADDRESS_STREET_FIRST]) {
    out = out.replace(re, (m) => {
      note("address", m);
      return REMOVED_MARK;
    });
  }
  out = out.replace(PHONE, (m) => {
    if (!looksLikePhone(m)) return m;
    note("phone", m);
    return REMOVED_MARK;
  });
  return { text: out, removed };
}
