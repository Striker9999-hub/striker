/**
 * Template mode (FR30, M6 design §6, D8). The user writes one subject and
 * one body, from greeting to closing, with placeholders; Striker fills them
 * per contact from the imported list and adds the signature and the opt-out
 * line itself. A raw placeholder is never sent: a contact missing a field
 * either gets the user's fallback or is skipped.
 */
import { bodyProblem } from "@/shared/textSafety";
import { linksInText } from "./preferences";
import { hasOwnOptOut, looksLikeClosing, looksLikeGreeting } from "./sampleEmail";
import { flowFlags, isAsk, middleParagraphs } from "./emailFlow";
import { checkSubject } from "./subjectChecks";

export const TEMPLATE_FIELDS = ["first_name", "last_name", "company", "job_title", "personal_line"] as const;
export type TemplateField = (typeof TEMPLATE_FIELDS)[number];
/** Fields filled from the contact list; {personal_line} is per contact and simply left out when empty. */
export type ListField = Exclude<TemplateField, "personal_line">;
export const LIST_FIELDS: readonly ListField[] = ["first_name", "last_name", "company", "job_title"];

export const TEMPLATE_FIELD_LABELS: Record<TemplateField, string> = {
  first_name: "first name",
  last_name: "last name",
  company: "company",
  job_title: "job title",
  personal_line: "personal line",
};

/** What to do for a contact without this field: skip the contact, or use this text instead. */
export type Fallback = { mode: "skip" } | { mode: "text"; text: string };

export interface EmailTemplate {
  subject: string;
  /** More subject templates, used in turn when no AI subject passes (9 Dec 2026). */
  subjects?: string[];
  body: string;
  fallbacks: Partial<Record<ListField, Fallback>>;
  savedAt: string;
}

export const TEMPLATE_LIMITS = { subjectChars: 150, bodyChars: 5_000, fallbackChars: 60, bodyLinks: 2, subjects: 5 } as const;

/** Shown in the preview and used to check the filled subject. */
export const EXAMPLE_CONTACT: ContactFields = { firstName: "Alex", lastName: "Morgan", company: "Acme Robotics", title: "Engineering Manager" };

export interface ContactFields {
  firstName?: string;
  lastName?: string;
  company?: string;
  title?: string;
}

const PLACEHOLDER = /\{\{?([^{}\n]{0,40})\}?\}/g;
/** Placeholder styles from other tools: [Name], <<COMPANY>>. */
const FOREIGN = /\[[A-Za-z][A-Za-z _]{0,30}\]|<<?[A-Z][A-Z _]{1,20}>>?/g;

const isField = (name: string): name is TemplateField => (TEMPLATE_FIELDS as readonly string[]).includes(name);

/** The placeholders used, and anything placeholder-like Striker can't fill. */
export function placeholdersIn(text: string): { fields: TemplateField[]; unknown: string[] } {
  const fields = new Set<TemplateField>();
  const unknown = new Set<string>();
  for (const m of text.matchAll(PLACEHOLDER)) {
    const name = m[1]!.trim();
    if (m[0].startsWith("{{") || m[0].endsWith("}}") || !isField(name)) unknown.add(m[0]);
    else fields.add(name);
  }
  for (const m of text.matchAll(FOREIGN)) unknown.add(m[0]);
  return { fields: TEMPLATE_FIELDS.filter((f) => fields.has(f)), unknown: [...unknown] };
}

const valueOf = (field: ListField, c: ContactFields): string => {
  const v = { first_name: c.firstName, last_name: c.lastName, company: c.company, job_title: c.title }[field];
  return (v ?? "").replace(/\s+/g, " ").trim();
};

export type FillResult = { ok: true; subject: string; body: string; fallbacksUsed: ListField[] } | { ok: false; missing: ListField };

/**
 * Fills the template for one contact. A missing field uses its fallback or
 * skips the contact. An empty {personal_line} is removed with its line (or,
 * inside a sentence, with the extra space).
 */
export function fillTemplate(t: Pick<EmailTemplate, "subject" | "body" | "fallbacks">, contact: ContactFields, personalLine = ""): FillResult {
  const used = placeholdersIn(`${t.subject}\n${t.body}`).fields;
  const values = new Map<TemplateField, string>();
  const fallbacksUsed: ListField[] = [];
  for (const field of used) {
    if (field === "personal_line") continue;
    const v = valueOf(field, contact);
    if (v) {
      values.set(field, v);
      continue;
    }
    const fb = t.fallbacks[field] ?? { mode: "skip" };
    if (fb.mode === "skip") return { ok: false, missing: field };
    values.set(field, fb.text);
    fallbacksUsed.push(field);
  }
  const line = personalLine.replace(/\s+/g, " ").trim();
  const fill = (text: string) => text.replace(/\{(\w+)\}/g, (whole, name: string) => (isField(name) && name !== "personal_line" ? (values.get(name) ?? whole) : whole));
  let body = fill(t.body);
  if (line) body = body.replace(/\{personal_line\}/g, line);
  else {
    body = body
      .replace(/^[ \t]*\{personal_line\}[ \t]*(?:\r?\n|$)/gm, "")
      .replace(/[ \t]*\{personal_line\}/g, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }
  return { ok: true, subject: fill(t.subject).replace(/\s+/g, " ").trim(), body, fallbacksUsed };
}

export type TemplateCheck = { ok: true; template: Omit<EmailTemplate, "savedAt">; warnings: string[] } | { ok: false; errors: string[]; warnings: string[] };

/** The last line isn't a closing: says what the email will end with and how to fix it. */
export function noClosingWarning(lastLine: string): string {
  const t = lastLine.trim();
  const shown = t.length > 60 ? `${t.slice(0, 57)}…` : t;
  return `No closing line: your email ends with “${shown}”, so it goes out without a sign-off before your signature. Add a closing such as “Best regards,” or “Thanks,” as the last line.`;
}

const LIST = "{first_name}, {last_name}, {company}, {job_title} or {personal_line}";

/** Checks a template before saving. Errors block saving; warnings are shown. */
export function checkTemplate(input: { subject: string; subjects?: readonly string[]; body: string; fallbacks?: Partial<Record<ListField, Fallback>> }, knownTerms: readonly string[] = []): TemplateCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const subject = input.subject.replace(/\s+/g, " ").trim();
  const subjects = [...new Set((input.subjects ?? []).map((x) => x.replace(/\s+/g, " ").trim()).filter((x) => x && x !== subject))].slice(0, TEMPLATE_LIMITS.subjects);
  for (const x of subjects) {
    const p = placeholdersIn(x);
    if (x.length > TEMPLATE_LIMITS.subjectChars) errors.push(`The subject “${x}” is longer than ${TEMPLATE_LIMITS.subjectChars} characters.`);
    for (const u of p.unknown) errors.push(`${u} in “${x}” isn't a placeholder Striker can fill. Use ${LIST}.`);
    if (p.fields.includes("personal_line")) errors.push("{personal_line} can't go in a subject.");
  }
  const body = input.body.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

  if (!subject) errors.push("Write a subject.");
  if (!body) errors.push("Write the email, from the greeting to your closing.");
  if (subject.length > TEMPLATE_LIMITS.subjectChars) errors.push(`The subject is longer than ${TEMPLATE_LIMITS.subjectChars} characters.`);
  if (body.length > TEMPLATE_LIMITS.bodyChars) errors.push(`The email is longer than ${TEMPLATE_LIMITS.bodyChars.toLocaleString("en-US")} characters.`);

  const inSubject = placeholdersIn(subject);
  const inBody = placeholdersIn(body);
  for (const u of [...new Set([...inSubject.unknown, ...inBody.unknown])]) errors.push(`${u} isn't a placeholder Striker can fill. Use ${LIST}.`);
  if (inSubject.fields.includes("personal_line")) errors.push("{personal_line} can't go in the subject; put it on its own line in the email.");

  if (body) {
    if (hasOwnOptOut(body)) errors.push("Remove your own opt-out or unsubscribe line: Striker adds your opt-out line (Settings → Your email).");
    const links = linksInText(body);
    if (links.length > TEMPLATE_LIMITS.bodyLinks) errors.push(`The email has ${links.length} links; at most ${TEMPLATE_LIMITS.bodyLinks} are allowed, counting one in your signature.`);
    const filled = fillTemplate({ subject, body, fallbacks: {} }, EXAMPLE_CONTACT, "A personal line.");
    if (filled.ok) {
      const unsafe = bodyProblem(filled.body);
      if (unsafe) errors.push(unsafe);
    }
    const lines = body.split("\n").filter((l) => l.trim());
    if (lines.length && !looksLikeGreeting(lines[0]!)) warnings.push("The first line doesn't look like a greeting (for example “Hi {first_name},”).");
    if (lines.length > 1 && !looksLikeClosing(lines.at(-1)!)) warnings.push(noClosingWarning(lines.at(-1)!));
    if (inBody.fields.includes("personal_line") && !/^[ \t]*\{personal_line\}[ \t]*$/m.test(body)) warnings.push("Put {personal_line} on its own line, so the email still reads well when a contact has none.");
    if (inBody.fields.includes("personal_line")) {
      // Order (draft quality fixes, 9 Dec 2026): who you are, then the personal line, then proof and the ask.
      const mid = middleParagraphs(body);
      const at = mid.findIndex((p) => p.includes("{personal_line}"));
      if (at === 0 && mid[0]!.trim().startsWith("{personal_line}"))
        warnings.push("Start with a sentence about who you are before {personal_line}, so the personal line follows on from it.");
      if (at > mid.findIndex(isAsk) && mid.some(isAsk)) warnings.push("{personal_line} comes after your ask. Move it before the ask, after the sentence about who you are.");
    }
    for (const f of flowFlags(body)) if (f.code === "flow_ask") warnings.push(f.message.replace("The ask isn't last", "Your ask isn't last"));
  }

  if (subject && !inSubject.unknown.length) {
    const filled = fillTemplate({ subject, body: "", fallbacks: {} }, EXAMPLE_CONTACT);
    for (const f of checkSubject(filled.ok ? filled.subject : subject, knownTerms)) (f.severity === "block" ? errors : warnings).push(`Subject: ${f.message}`);
  }

  const fallbacks: Partial<Record<ListField, Fallback>> = {};
  const used = new Set([...inSubject.fields, ...inBody.fields, ...subjects.flatMap((x) => placeholdersIn(x).fields)]);
  for (const field of LIST_FIELDS) {
    if (!used.has(field)) continue;
    const fb = input.fallbacks?.[field] ?? { mode: "skip" };
    if (fb.mode === "text") {
      const text = fb.text.replace(/\s+/g, " ").trim();
      if (!text) errors.push(`Write the text to use when a contact has no ${TEMPLATE_FIELD_LABELS[field]}, or choose to skip those contacts.`);
      else if (text.length > TEMPLATE_LIMITS.fallbackChars) errors.push(`The text used without a ${TEMPLATE_FIELD_LABELS[field]} is longer than ${TEMPLATE_LIMITS.fallbackChars} characters.`);
      else if (/[{}[\]<>]/.test(text)) errors.push(`The text used without a ${TEMPLATE_FIELD_LABELS[field]} can't contain placeholders or brackets.`);
      fallbacks[field] = { mode: "text", text };
    } else fallbacks[field] = { mode: "skip" };
  }

  return errors.length ? { ok: false, errors, warnings } : { ok: true, template: { subject, ...(subjects.length ? { subjects } : {}), body, fallbacks }, warnings };
}

/** Stored value → EmailTemplate, or null when it no longer passes the checks. */
export function restoreTemplate(raw: unknown): EmailTemplate | null {
  if (typeof raw !== "object" || raw === null) return null;
  const v = raw as Record<string, unknown>;
  if (typeof v.subject !== "string" || typeof v.body !== "string") return null;
  const fallbacks: Partial<Record<ListField, Fallback>> = {};
  if (typeof v.fallbacks === "object" && v.fallbacks !== null) {
    for (const [k, f] of Object.entries(v.fallbacks as Record<string, unknown>)) {
      if (!(LIST_FIELDS as readonly string[]).includes(k) || typeof f !== "object" || f === null) continue;
      const fb = f as Record<string, unknown>;
      fallbacks[k as ListField] = fb.mode === "text" && typeof fb.text === "string" ? { mode: "text", text: fb.text } : { mode: "skip" };
    }
  }
  const r = checkTemplate({ subject: v.subject, subjects: Array.isArray(v.subjects) ? v.subjects.filter((x): x is string => typeof x === "string") : [], body: v.body, fallbacks });
  if (!r.ok) return null;
  return { ...r.template, savedAt: typeof v.savedAt === "string" ? v.savedAt : "" };
}

const LINE_MARK = "⁣LINE⁣";

/**
 * The sentence just before and just after {personal_line} in this
 * contact's filled template (draft quality fixes, 9 Dec 2026), so the AI
 * can write a line that continues naturally. The greeting counts as
 * "before" only when nothing else comes first. Null without {personal_line}.
 */
export function lineSurroundings(t: Pick<EmailTemplate, "subject" | "body" | "fallbacks">, contact: ContactFields): { before: string; after: string } | null {
  const filled = fillTemplate(t, contact, LINE_MARK);
  if (!filled.ok || !filled.body.includes(LINE_MARK)) return null;
  const [head = "", tail = ""] = filled.body.split(LINE_MARK);
  const sentences = (s: string) =>
    s
      .split(/(?<=[.!?…:])\s+|\n+/)
      .map((x) => x.trim())
      .filter(Boolean);
  const before = sentences(head).at(-1) ?? "";
  const after = sentences(tail)[0] ?? "";
  return { before, after };
}
