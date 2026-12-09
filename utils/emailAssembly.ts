/**
 * Putting an email together and checking it (M6 design §5, §9; FR18, FR19,
 * NFR06, NFR16). Pure: used by drafting, review and approval alike.
 *
 * A draft holds `subject` and `text`: the greeting to the closing, as the
 * user reviews and edits it. The signature and the fixed opt-out line are
 * added by finalBody, so neither can be edited away (NFR17).
 */
import { cleanOptOutLine, DEFAULT_OPT_OUT_LINE, OPT_OUT_OFF, optOutSatisfied } from "@/shared/optout";
import { bodyProblem } from "@/shared/textSafety";
import { linksInText, PREFERENCE_LIMITS, SHORTENER_IN_TEXT } from "./preferences";
import { checkSubject, SENDER_MAX_BODY, type SubjectFlag } from "./subjectChecks";
import { flowFlags } from "./emailFlow";
import { placeholdersIn, type ContactFields } from "./template";
import { looksLikePlace } from "./timeZones";

/** D7: the greeting used when the list has no first name. */
export const NO_NAME_GREETING = "Hello,";

/**
 * The sample's greeting pattern for one contact: "Dear {first_name}," →
 * "Dear Ann,". Without a first name: "Hello," (D7). A missing last name is
 * dropped from "{first_name} {last_name}".
 */
export function fillGreeting(pattern: string, contact: ContactFields): string {
  const first = (contact.firstName ?? "").trim();
  const last = (contact.lastName ?? "").trim();
  if (!/\{(?:first_name|last_name)\}/.test(pattern)) return pattern.trim() || NO_NAME_GREETING;
  if (!first) return NO_NAME_GREETING;
  return pattern
    .replace(/\{first_name\}/g, first)
    .replace(/\s*\{last_name\}/g, last ? ` ${last}` : "")
    .replace(/\s+([,!.:;])/g, "$1")
    .trim();
}

/** An AI draft's text: greeting, the middle Gemini wrote, the closing. */
export function aiText(greeting: string, middle: string, closing: string): string {
  return [greeting.trim(), middle.trim(), closing.trim()].filter(Boolean).join("\n\n");
}

/** Normalises line endings and blank runs, as stored and sent. */
export function cleanText(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * The body as queued: text, a blank line, the signature, then the opt-out
 * line on its own line (the user's, sender 1.7.0; else the default). It's
 * added unless that exact line is already there. OPT_OUT_OFF (sender
 * 1.12.0, the user turned the line off) adds none.
 */
export function finalBody(text: string, signature: string, optOutLine: string = DEFAULT_OPT_OUT_LINE): string {
  const sig = cleanText(signature);
  const main = cleanText(text);
  const withSig = sig ? `${main}\n\n${sig}` : main;
  if (optOutLine === OPT_OUT_OFF) return withSig;
  const line = cleanOptOutLine(optOutLine) || DEFAULT_OPT_OUT_LINE;
  const present = withSig.split("\n").some((l) => l.replace(/\s+/g, " ").trim() === line);
  return present ? withSig : `${withSig}\n\n${line}`;
}

export type BodyCode = "empty" | "placeholder" | "too_many_links" | "signature_links" | "shortener" | "http_link" | "unsafe_line" | "too_long" | "missing_opt_out" | "wrong_name" | "identical" | "company_place" | "flow_ask" | "flow_line";

/** Flags only AI drafts get (drafting.ts). */
export type AiCode = "unsupported" | "hiring_claim" | "foreign_link" | "no_connection" | "inferred_fact" | "stale_research" | "familiarity" | "filler" | "self_claim";

export interface EmailFlag {
  code: BodyCode | SubjectFlag["code"] | AiCode;
  severity: "block" | "warn";
  message: string;
  /** "subject" or "body": where to look. */
  where: "subject" | "body";
  /** For "unsupported": the term, so the user can accept this flag (D12). */
  term?: string;
}

export interface DraftParts {
  subject: string;
  text: string;
  signature: string;
  contact: ContactFields;
  /** The contact's company name and website: written bare, they aren't links (linksInText). */
  companyNames?: readonly (string | null | undefined)[];
  /** The user's opt-out line (Profile); the default when absent. */
  optOutLine?: string;
  /** The AI personal line in this email, for the order check. */
  personalLine?: string;
}

/**
 * Every check on one draft except AI-specific ones (connections, claims,
 * hiring), which drafting adds. Blocking flags stop approval.
 */
export function checkDraft(d: DraftParts, knownTerms: readonly string[] = []): EmailFlag[] {
  const out: EmailFlag[] = checkSubject(d.subject, knownTerms).map((f) => ({ ...f, where: "subject" as const }));
  const block = (code: BodyCode, message: string) => out.push({ code, severity: "block", message, where: "body" });
  const warn = (code: BodyCode, message: string) => out.push({ code, severity: "warn", message, where: "body" });
  const text = cleanText(d.text);
  if (!text) {
    block("empty", "The email is empty.");
    return out;
  }
  const raw = placeholdersIn(`${d.subject}\n${text}`);
  const left = [...raw.fields.map((f) => `{${f}}`), ...raw.unknown];
  if (left.length) block("placeholder", `Placeholders left unfilled: ${left.join(", ")}. Replace them before approving.`);

  const body = finalBody(text, d.signature, d.optOutLine);
  const links = linksInText(body, [...(d.companyNames ?? []), d.contact.company]);
  if (links.length > PREFERENCE_LIMITS.emailLinks) block("too_many_links", `${links.length} links; at most ${PREFERENCE_LIMITS.emailLinks} per email, counting your signature.`);
  if (linksInText(d.signature).length > PREFERENCE_LIMITS.signatureLinks) block("signature_links", `At most ${PREFERENCE_LIMITS.signatureLinks} link in the signature.`);
  if (SHORTENER_IN_TEXT.test(body)) block("shortener", "Link shorteners aren't allowed; use the full link.");
  for (const l of links) if (/^http:\/\//i.test(l)) block("http_link", `Use https for ${l}.`);
  const unsafe = bodyProblem(body);
  if (unsafe) block("unsafe_line", unsafe);
  if (body.length > SENDER_MAX_BODY) block("too_long", `The email is longer than ${SENDER_MAX_BODY.toLocaleString("en-US")} characters, which your sender refuses.`);
  if (!optOutSatisfied(body, d.optOutLine ?? "")) block("missing_opt_out", "The opt-out line is missing.");

  const first = (d.contact.firstName ?? "").trim();
  const greeting = text.split("\n")[0] ?? "";
  if (first && !new RegExp(`(?<![\\p{L}])${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "iu").test(greeting)) {
    warn("wrong_name", `The greeting doesn't use ${first}'s name.`);
  }
  const company = (d.contact.company ?? "").trim();
  if (company && looksLikePlace(company)) warn("company_place", `“${company}” looks like a city, not a company. Check the Company column in your list; this email may name the wrong company.`);
  out.push(...flowFlags(text, d.personalLine));
  return out;
}

const bodyKey = (text: string) =>
  cleanText(text)
    .split("\n")
    .slice(1)
    .join(" ")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .trim();

/**
 * Drafts whose text (after the greeting) is the same as many others in the
 * batch: more than 3, or more than half of a batch of at least 4.
 */
export function identicalBodies(texts: readonly string[]): Set<number> {
  const keys = texts.map(bodyKey);
  const counts = new Map<string, number>();
  for (const k of keys) if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  const out = new Set<number>();
  keys.forEach((k, i) => {
    const n = counts.get(k) ?? 0;
    if (k && (n > 3 || (texts.length >= 4 && n * 2 > texts.length))) out.add(i);
  });
  return out;
}

export const IDENTICAL_BODY: EmailFlag = {
  code: "identical",
  severity: "warn",
  message: "Many contacts in this batch get the same email; identical emails raise spam risk. Add a {personal_line} or edit some.",
  where: "body",
};

export const blocking = (flags: readonly EmailFlag[]) => flags.filter((f) => f.severity === "block");
