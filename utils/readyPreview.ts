/**
 * Match columns (flexible files, 11 Dec 2026): the first finished
 * ready-made email exactly as it will be sent: the same fill as a campaign
 * (templateDraft), then the signature (unless the bodies include it) and the
 * opt-out line (finalBody).
 */
import type { CsvTable } from "./csv";
import { applyMapping, type Mapping } from "./columnMapping";
import { validateContact } from "./contactRules";
import { contactFields } from "./draftRouting";
import { signatureFor, templateDraft } from "./draftStore";
import { finalBody } from "./emailAssembly";
import type { EmailTemplate } from "./template";

export interface FinishedPreview {
  /** Spreadsheet row of the email shown. */
  row: number;
  to: string;
  subject: string;
  body: string;
  /** The row's email couldn't be filled (e.g. a {company} with no company and no fallback). */
  problem?: string;
  /** The body was one block and was split into paragraphs (undo per email in Review). */
  formatted?: true;
}

export function firstFinishedEmail(
  table: Pick<CsvTable, "rows" | "headers">,
  mapping: Mapping,
  opts: { template: Pick<EmailTemplate, "fallbacks"> | null; signature: string; optOutLine?: string; ownSignature: boolean },
): FinishedPreview | null {
  if (mapping.email === undefined || (mapping.subject === undefined && mapping.body === undefined)) return null;
  for (const r of table.rows) {
    const v = validateContact(applyMapping(mapping, r.cells, table.headers));
    if (!v.ok || !v.contact.ready) continue;
    const c = v.contact;
    const ready = opts.ownSignature ? { ...c.ready!, ownSignature: true as const } : c.ready!;
    const base = { id: "preview", listId: "", contactId: "", email: c.email, fields: contactFields(c), company: { key: "", name: c.company ?? "", domain: null }, ready };
    const template = { subject: "", body: "", fallbacks: opts.template?.fallbacks ?? {}, savedAt: "" };
    const d = templateDraft(base, template, "ready");
    if (d.state !== "drafted") return { row: r.row, to: c.emailRaw, subject: ready.subject, body: ready.body, problem: d.note ?? "This email can't be filled in." };
    return { row: r.row, to: c.emailRaw, subject: d.subject, body: finalBody(d.text, signatureFor(d, opts.signature), opts.optOutLine), ...(ready.unformatted ? { formatted: true as const } : {}) };
  }
  return null;
}
