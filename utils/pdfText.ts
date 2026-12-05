/**
 * Plain text from a PDF with pdf.js (bundled, M4 profile design §2, P2).
 * pdf.js is imported dynamically, so it loads only when a PDF is read on the
 * profile page. Its worker ships inside the extension, and pdf.js 6 uses no
 * eval, so it fits the extension's content security policy.
 */

export interface PdfTextItem {
  str: string;
  /** [a, b, c, d, x, y] */
  transform: readonly number[];
  width: number;
  height: number;
  hasEOL?: boolean;
}

export class PdfError extends Error {
  constructor(public readonly code: "damaged" | "encrypted" | "too_many_pages") {
    super(code);
  }
}

export interface PdfPages {
  pageCount: number;
  pages: PdfTextItem[][];
}

type PdfJs = typeof import("pdfjs-dist");

/** Swappable in tests (Node needs pdf.js's legacy build). */
export const pdfjsLoader = {
  async load(): Promise<PdfJs> {
    const pdfjs = await import("pdfjs-dist");
    const { default: workerUrl } = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    return pdfjs;
  },
};

/** Swappable in tests: loads the pages' text items. */
export const pdfTransport = {
  async load(bytes: Uint8Array, maxPages: number): Promise<PdfPages> {
    const pdfjs = await pdfjsLoader.load();
    // pdf.js takes ownership of the buffer it's given, so it gets a copy.
    const task = pdfjs.getDocument({ data: bytes.slice(), useSystemFonts: false, verbosity: 0 });
    let doc;
    try {
      doc = await task.promise;
    } catch (e) {
      await task.destroy().catch(() => {});
      throw new PdfError((e as { name?: string })?.name === "PasswordException" ? "encrypted" : "damaged");
    }
    try {
      if (doc.numPages > maxPages) throw new PdfError("too_many_pages");
      const pages: PdfTextItem[][] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        pages.push(content.items.flatMap((it) => ("str" in it ? [{ str: it.str, transform: it.transform, width: it.width, height: it.height, hasEOL: it.hasEOL }] : [])));
      }
      return { pageCount: doc.numPages, pages };
    } finally {
      await task.destroy();
    }
  },
};

/**
 * Rebuilds lines from text items: items whose baselines are within half a
 * line height share a line (sorted left to right, with a space or tab where
 * there is a gap); lines run top to bottom.
 */
export function linesFromItems(items: readonly PdfTextItem[]): string {
  const visible = items.filter((it) => it.str.length > 0);
  if (visible.length === 0) return "";
  type Line = { y: number; h: number; items: PdfTextItem[] };
  const lines: Line[] = [];
  for (const it of visible) {
    const y = it.transform[5] ?? 0;
    const h = Math.abs(it.height || it.transform[3] || 10);
    const line = lines.find((l) => Math.abs(l.y - y) <= Math.max(l.h, h) * 0.5);
    if (line) line.items.push(it);
    else lines.push({ y, h, items: [it] });
  }
  lines.sort((a, b) => b.y - a.y);
  const out: string[] = [];
  let prev: Line | undefined;
  for (const line of lines) {
    // A gap of more than 2 line heights is a blank line (a new section).
    if (prev && prev.y - line.y > Math.max(prev.h, line.h) * 2) out.push("");
    line.items.sort((a, b) => (a.transform[4] ?? 0) - (b.transform[4] ?? 0));
    let text = "";
    let end: number | undefined;
    for (const it of line.items) {
      const x = it.transform[4] ?? 0;
      if (end !== undefined) {
        const gap = x - end;
        const space = line.h * 0.15;
        if (gap > line.h * 2) text += "\t";
        else if (gap > space && !text.endsWith(" ") && !it.str.startsWith(" ")) text += " ";
      }
      text += it.str;
      end = x + it.width;
    }
    out.push(text.replace(/\s+$/g, ""));
    prev = line;
  }
  return out.join("\n");
}

/** Text of a PDF, pages separated by a blank line. */
export async function readPdf(bytes: Uint8Array, maxPages: number): Promise<string> {
  const { pages } = await pdfTransport.load(bytes, maxPages);
  return pages
    .map(linesFromItems)
    .filter((t) => t.trim())
    .join("\n\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
