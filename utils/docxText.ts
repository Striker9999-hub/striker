/**
 * Plain text from a .docx file, in the browser, with no dependency (M4
 * profile design §2). Reads the zip directory, inflates word/document.xml
 * with the built-in DecompressionStream and walks its XML. Paragraphs become
 * lines, tabs stay tabs, list items get "• ". Tracked deletions, field codes,
 * headers, footers and comments are not read.
 */

export class DocxError extends Error {
  constructor(public readonly code: "damaged" | "not_docx" | "encrypted" | "too_large") {
    super(code);
  }
}

/** Inflated document.xml larger than this is refused (zip bombs). */
export const MAX_DOCUMENT_XML_BYTES = 20 * 1024 * 1024;

interface ZipEntry {
  name: string;
  method: number;
  flags: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
}

function u16(b: Uint8Array, i: number): number {
  return b[i]! | (b[i + 1]! << 8);
}
function u32(b: Uint8Array, i: number): number {
  return (b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16) | (b[i + 3]! << 24)) >>> 0;
}

/** The zip's central directory. */
export function zipEntries(bytes: Uint8Array): ZipEntry[] {
  // End of central directory: signature 0x06054b50, within the last 64 KB + 22.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
    if (u32(bytes, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new DocxError(bytes.length >= 4 && u32(bytes, 0) === 0xe011cfd0 ? "encrypted" : "not_docx");
  const count = u16(bytes, eocd + 10);
  let p = u32(bytes, eocd + 16);
  const entries: ZipEntry[] = [];
  const decoder = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (p + 46 > bytes.length || u32(bytes, p) !== 0x02014b50) throw new DocxError("damaged");
    const nameLen = u16(bytes, p + 28);
    const extraLen = u16(bytes, p + 30);
    const commentLen = u16(bytes, p + 32);
    entries.push({
      flags: u16(bytes, p + 8),
      method: u16(bytes, p + 10),
      compressedSize: u32(bytes, p + 20),
      uncompressedSize: u32(bytes, p + 24),
      localOffset: u32(bytes, p + 42),
      name: decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen)),
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function inflateRaw(data: Uint8Array, limit: number): Promise<Uint8Array> {
  const source = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(data);
      controller.close();
    },
  });
  const stream = source.pipeThrough(new DecompressionStream("deflate-raw") as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    let step: ReadableStreamReadResult<Uint8Array>;
    try {
      step = await reader.read();
    } catch {
      throw new DocxError("damaged");
    }
    if (step.done) break;
    total += step.value.length;
    if (total > limit) {
      await reader.cancel().catch(() => {});
      throw new DocxError("too_large");
    }
    chunks.push(step.value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

/** One file from the zip, inflated. */
export async function zipFile(bytes: Uint8Array, name: string, limit = MAX_DOCUMENT_XML_BYTES): Promise<Uint8Array | null> {
  const entry = zipEntries(bytes).find((e) => e.name === name);
  if (!entry) return null;
  if (entry.flags & 1) throw new DocxError("encrypted");
  const p = entry.localOffset;
  if (p + 30 > bytes.length || u32(bytes, p) !== 0x04034b50) throw new DocxError("damaged");
  const start = p + 30 + u16(bytes, p + 26) + u16(bytes, p + 28);
  const data = bytes.subarray(start, start + entry.compressedSize);
  if (data.length !== entry.compressedSize) throw new DocxError("damaged");
  if (entry.method === 0) {
    if (data.length > limit) throw new DocxError("too_large");
    return data;
  }
  if (entry.method === 8) return inflateRaw(data, limit);
  throw new DocxError("damaged");
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[e] ?? m;
  });
}

/** Elements whose text is never read (tracked deletions, field codes…). */
const SKIP = new Set(["w:del", "w:delText", "w:instrText", "w:moveFrom", "w:footnoteReference", "w:commentReference", "mc:Fallback"]);

/** Text of word/document.xml. */
export function documentXmlText(xml: string): string {
  const out: string[] = [];
  let line = "";
  let skip = 0;
  let inText = false;
  let listItem = false;
  const re = /<(\/?)([A-Za-z][\w.-]*:[\w.-]+|[A-Za-z][\w.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    const [, closing, tag, , selfClosing, text] = m;
    if (text !== undefined) {
      if (inText && skip === 0) line += decodeEntities(text);
      continue;
    }
    if (SKIP.has(tag!)) {
      if (selfClosing) continue;
      skip += closing ? -1 : 1;
      if (skip < 0) skip = 0;
      continue;
    }
    if (skip > 0) continue;
    if (tag === "w:t") inText = !closing && !selfClosing;
    else if (!closing && (tag === "w:tab" || tag === "w:ptab")) line += "\t";
    else if (!closing && (tag === "w:br" || tag === "w:cr")) {
      out.push(line);
      line = "";
    } else if (!closing && tag === "w:numPr") listItem = true;
    else if (!closing && tag === "w:p") {
      listItem = false;
      if (selfClosing) {
        out.push(line);
        line = "";
      }
    }
    else if (closing && tag === "w:p") {
      out.push(listItem && line.trim() ? `• ${line}` : line);
      line = "";
      listItem = false;
    }
  }
  if (line) out.push(line);
  return out
    .map((l) => l.replace(/[  ]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Text of a .docx file. */
export async function readDocx(bytes: Uint8Array): Promise<string> {
  const xml = await zipFile(bytes, "word/document.xml");
  if (!xml) throw new DocxError("not_docx");
  return documentXmlText(new TextDecoder().decode(xml));
}
