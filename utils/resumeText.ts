/**
 * Resume → plain text, in the browser (FR05, M4 profile design §2). PDF via
 * pdf.js, DOCX via our own reader, or pasted text. The file is never stored
 * (P4); only the text is returned, for the page to send on and discard.
 */
import { DocxError, readDocx } from "./docxText";
import { PdfError, readPdf } from "./pdfText";

export const RESUME_LIMITS = {
  maxBytes: 5 * 1024 * 1024,
  maxPdfPages: 10,
  maxChars: 30_000,
  /** Fewer readable characters than this: treated as no text (a scan). */
  minChars: 40,
} as const;

export type ResumeErrorCode = "empty" | "too_large" | "unsupported" | "damaged" | "encrypted" | "too_many_pages" | "no_text" | "too_long";

export type ResumeSource = "pdf" | "docx" | "paste";

export type ResumeTextResult =
  | { ok: true; text: string; source: ResumeSource; fileName?: string }
  | { ok: false; code: ResumeErrorCode; message: string };

const MB = RESUME_LIMITS.maxBytes / 1024 / 1024;

export const RESUME_MESSAGES: Record<ResumeErrorCode, string> = {
  empty: "The file is empty.",
  too_large: `The file is larger than ${MB} MB. Save a smaller copy, or paste the text instead.`,
  unsupported: "Choose a PDF or Word (.docx) file, or paste the text. Older .doc files aren't supported: save as .docx first.",
  damaged: "Couldn't read this file; it may be damaged. Save it again, or paste the text instead.",
  encrypted: "This file is password-protected. Save a copy without a password, or paste the text instead.",
  too_many_pages: `The PDF has more than ${RESUME_LIMITS.maxPdfPages} pages. Use a shorter resume, or paste the relevant part.`,
  no_text:
    "This file has no readable text. It may be a scan or an image. Paste your resume text instead (copy it from the original document).",
  too_long: `The resume is longer than ${RESUME_LIMITS.maxChars.toLocaleString("en-US")} characters, too long to read in one go. Shorten it, or paste the relevant part.`,
};

const fail = (code: ResumeErrorCode): ResumeTextResult => ({ ok: false, code, message: RESUME_MESSAGES[code] });

/** Tidies extracted or pasted text: line endings, control characters, runs of blank lines and spaces. */
export function cleanResumeText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f​﻿]/g, "")
    .replace(/[  ]+\n/g, "\n")
    .replace(/[  ]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function finish(text: string, source: ResumeSource, fileName?: string): ResumeTextResult {
  const clean = cleanResumeText(text);
  if (clean.replace(/\s/g, "").length < RESUME_LIMITS.minChars) return fail(source === "paste" ? "empty" : "no_text");
  if (clean.length > RESUME_LIMITS.maxChars) return fail("too_long");
  return fileName === undefined ? { ok: true, text: clean, source } : { ok: true, text: clean, source, fileName };
}

export function readPastedResume(text: string): ResumeTextResult {
  return finish(text, "paste");
}

function kindOf(name: string, bytes: Uint8Array): "pdf" | "docx" | null {
  const lower = name.toLowerCase();
  const isPdf = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46; // %PDF
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b; // PK
  if (isPdf) return "pdf";
  if (isZip && lower.endsWith(".docx")) return "docx";
  return null;
}

export async function readResumeFile(file: Blob & { name: string }): Promise<ResumeTextResult> {
  if (file.size === 0) return fail("empty");
  if (file.size > RESUME_LIMITS.maxBytes) return fail("too_large");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = kindOf(file.name, bytes);
  if (!kind) {
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf && file.name.toLowerCase().endsWith(".docx")) return fail("encrypted");
    return fail("unsupported");
  }
  try {
    const text = kind === "pdf" ? await readPdf(bytes, RESUME_LIMITS.maxPdfPages) : await readDocx(bytes);
    return finish(text, kind, file.name);
  } catch (e) {
    if (e instanceof PdfError) return fail(e.code);
    if (e instanceof DocxError) return fail(e.code === "not_docx" ? "unsupported" : e.code === "too_large" ? "damaged" : e.code);
    return fail("damaged");
  }
}
