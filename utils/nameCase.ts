/**
 * ALL CAPS names and signature lines → normal case (draft quality fixes,
 * 9 Dec 2026): "LARRY QUIJARDO HONRADA" → "Larry Quijardo Honrada".
 * Emails, links, abbreviations ("QA", "AI", "AWS") and roman numerals stay
 * as they are; a line with any lower-case letter is left alone.
 */

/** Kept in capitals: common job and tech abbreviations. Words of 1–2 letters are always kept. */
const ABBREVIATIONS = new Set(
  (
    "API AWS CEO CFO COO CTO CIO CMO CPO VP SVP EVP SRE QA QE AI ML NLP LLM UI UX HR IT PM PMP MBA BSC MSC PHD BA BS MS MA CPA CISSP SQL CSS HTML JS TS IOS GCP " +
    "SEO SAAS B2B B2C ERP CRM SAP DEVOPS USA UK EU UAE NYC LA SF BPO KPI OKR ISO ISTQB CSM PSM II III IV VI VII VIII IX XI XII"
  ).split(" "),
);

const LINK_OR_EMAIL = /^(?:[\w.+-]+@[\w-]+(?:\.[\w-]+)+|(?:https?:\/\/|www\.)\S+|[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}(?:\/\S*)?)$/i;

function wordCase(word: string): string {
  if (LINK_OR_EMAIL.test(word.replace(/[),.;:]+$/, ""))) return word;
  const core = word.replace(/[^\p{L}\d]/gu, "");
  if (core.length <= 2 || ABBREVIATIONS.has(core.toUpperCase())) return word;
  // "O'BRIEN" → "O'Brien", "SMITH-JONES" → "Smith-Jones".
  return word.toLowerCase().replace(/(^|[-'’(/])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

/** True when a line shouts: letters, none of them lower case, and at least one 3+ letter word that isn't an abbreviation. */
function shouts(line: string): boolean {
  if (/\p{Ll}/u.test(line.replace(/\S+@\S+|https?:\/\/\S+|www\.\S+/gi, ""))) return false;
  return line.split(/\s+/).some((w) => {
    const core = w.replace(/[^\p{L}]/gu, "");
    return core.length >= 3 && !ABBREVIATIONS.has(core.toUpperCase()) && !LINK_OR_EMAIL.test(w);
  });
}

/** Each ALL CAPS line in normal case; other lines unchanged. */
export function fixAllCaps(text: string): string {
  return text
    .split("\n")
    .map((line) => (shouts(line) ? line.replace(/\S+/g, wordCase) : line))
    .join("\n");
}
