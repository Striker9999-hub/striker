/**
 * Reads a contacts CSV inside the browser (M4 design §2). Nothing is uploaded;
 * the contents are data only (NFR13, NFR15).
 *
 * RFC 4180 plus what spreadsheet exports really produce: comma, semicolon or
 * tab separators, quoted fields with doubled quotes and line breaks, CRLF/LF/CR,
 * a BOM, no final newline. Rows are numbered as a spreadsheet shows them
 * (the header is row 1; a quoted line break doesn't start a new row).
 */

/** Provisional limits until the pilot sets real targets (NFR22, decision D4). */
export const CSV_LIMITS = {
  maxBytes: 5 * 1024 * 1024,
  maxRows: 5_000,
  maxCellChars: 2_000,
} as const;

export type Delimiter = "," | ";" | "\t";
export const DELIMITERS: readonly Delimiter[] = [",", ";", "\t"];
export type Encoding = "utf-8" | "windows-1252";

export type CsvErrorCode = "too_large" | "empty" | "too_many_rows" | "cell_too_long" | "unterminated_quote";

export interface CsvError {
  code: CsvErrorCode;
  message: string;
  /** Spreadsheet row number, when the problem is on one row. */
  row?: number;
}

export interface CsvRow {
  /** Spreadsheet row number (header = row 1 when it's the first line). */
  row: number;
  /** One cell per header, padded with "" when the row is short. */
  cells: string[];
}

export interface CsvTable {
  headers: string[];
  rows: CsvRow[];
  delimiter: Delimiter;
  headerRow: number;
}

export type CsvResult = { ok: true; table: CsvTable } | { ok: false; error: CsvError };

export const ENCODING_NOTICE =
  "This file isn't UTF-8, so special characters may look wrong. In Excel, save it as \"CSV UTF-8\" and choose it again.";

const MB = 1024 * 1024;

function csvError(code: CsvErrorCode, row?: number): CsvError {
  const messages: Record<CsvErrorCode, string> = {
    too_large: `This file is larger than ${CSV_LIMITS.maxBytes / MB} MB. Split it into smaller files and import them one by one.`,
    empty: "This file has no rows.",
    too_many_rows: `This file has more than ${CSV_LIMITS.maxRows.toLocaleString("en-US")} contacts. Split it into smaller files and import them one by one.`,
    cell_too_long: `Row ${row} has a cell longer than ${CSV_LIMITS.maxCellChars.toLocaleString("en-US")} characters. Check that the file is a contacts list, or shorten that cell.`,
    unterminated_quote: `Row ${row} opens a quote (") that never closes. Fix that row in a spreadsheet and save the file again.`,
  };
  return row === undefined ? { code, message: messages[code] } : { code, message: messages[code], row };
}

/** UTF-8 (BOM stripped) when valid, else windows-1252, which never fails. */
export function decodeCsvBytes(bytes: Uint8Array): { text: string; encoding: Encoding } {
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, ""), encoding: "utf-8" };
  } catch {
    return { text: new TextDecoder("windows-1252").decode(bytes), encoding: "windows-1252" };
  }
}

interface RawRecord {
  row: number;
  cells: string[];
}

type Tokenized = { ok: true; records: RawRecord[] } | { ok: false; row: number };

/**
 * Splits text into records. `limit` stops early (used for delimiter
 * sniffing). Fully blank lines still advance the row number.
 */
function tokenize(text: string, delimiter: Delimiter, limit = Infinity): Tokenized {
  const records: RawRecord[] = [];
  let cells: string[] = [];
  let cell = "";
  let inQuotes = false;
  let row = 1;
  let recordStart = 1;
  let i = 0;
  const n = text.length;

  const endRecord = () => {
    cells.push(cell);
    records.push({ row: recordStart, cells });
    cells = [];
    cell = "";
  };

  while (i < n && records.length < limit) {
    const c = text[i]!;
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      if (c === "\r" || c === "\n") {
        // A quoted line break stays in the cell; CRLF becomes one "\n".
        cell += "\n";
        i += c === "\r" && text[i + 1] === "\n" ? 2 : 1;
        continue;
      }
      cell += c;
      i++;
      continue;
    }
    if (c === '"' && cell === "") {
      inQuotes = true;
      i++;
      continue;
    }
    if (c === delimiter) {
      cells.push(cell);
      cell = "";
      i++;
      continue;
    }
    if (c === "\r" || c === "\n") {
      endRecord();
      i += c === "\r" && text[i + 1] === "\n" ? 2 : 1;
      row++;
      recordStart = row;
      continue;
    }
    cell += c;
    i++;
  }
  if (inQuotes) return { ok: false, row: recordStart };
  if (i >= n && (cell !== "" || cells.length > 0)) endRecord();
  return { ok: true, records };
}

const isBlank = (r: RawRecord) => r.cells.every((c) => c.trim() === "");

/**
 * Picks the separator that splits the first lines into the most consistent
 * number of columns (more than one). Comma wins ties and is the fallback.
 */
export function detectDelimiter(text: string): Delimiter {
  let best: Delimiter = ",";
  let bestScore = 0;
  for (const d of DELIMITERS) {
    const t = tokenize(text, d, 20);
    if (!t.ok) continue;
    const records = t.records.filter((r) => !isBlank(r));
    const width = records[0]?.cells.length ?? 0;
    if (width < 2) continue;
    const consistent = records.filter((r) => r.cells.length === width).length;
    const score = consistent * 1000 + width;
    if (score > bestScore) {
      best = d;
      bestScore = score;
    }
  }
  return best;
}

/** Empty headers become "Column 3"; repeated ones "Email (column 4)". */
function nameHeaders(raw: string[], width: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = 0; i < width; i++) {
    const name = (raw[i] ?? "").trim();
    const key = name.toLowerCase();
    let label = name === "" ? `Column ${i + 1}` : seen.has(key) ? `${name} (column ${i + 1})` : name;
    if (seen.has(label.toLowerCase())) label = `Column ${i + 1}`;
    seen.add(key);
    seen.add(label.toLowerCase());
    out.push(label);
  }
  return out;
}

/** Parses decoded text. The first non-blank record is the header. */
export function parseCsv(text: string, delimiter: Delimiter = detectDelimiter(text)): CsvResult {
  const t = tokenize(text, delimiter);
  if (!t.ok) return { ok: false, error: csvError("unterminated_quote", t.row) };
  const records = t.records.filter((r) => !isBlank(r));
  const header = records[0];
  if (!header) return { ok: false, error: csvError("empty") };
  const data = records.slice(1);
  if (data.length === 0) return { ok: false, error: csvError("empty") };
  if (data.length > CSV_LIMITS.maxRows) return { ok: false, error: csvError("too_many_rows") };

  for (const r of records) {
    if (r.cells.some((c) => c.length > CSV_LIMITS.maxCellChars)) return { ok: false, error: csvError("cell_too_long", r.row) };
  }
  const width = Math.max(header.cells.length, ...data.map((r) => r.cells.length));
  const headers = nameHeaders(header.cells, width);
  const rows = data.map((r) => ({
    row: r.row,
    cells: Array.from({ length: width }, (_, i) => r.cells[i] ?? ""),
  }));
  return { ok: true, table: { headers, rows, delimiter, headerRow: header.row } };
}

export type CsvFileResult = (CsvResult & { encoding?: Encoding; text?: string }) | { ok: false; error: CsvError };

/**
 * Checks the size, decodes and parses a chosen file. Returns the decoded text
 * so a changed delimiter can be re-parsed without reading the file again.
 */
export async function readCsvFile(file: Blob, delimiter?: Delimiter): Promise<CsvFileResult> {
  if (file.size > CSV_LIMITS.maxBytes) return { ok: false, error: csvError("too_large") };
  if (file.size === 0) return { ok: false, error: csvError("empty") };
  const { text, encoding } = decodeCsvBytes(new Uint8Array(await file.arrayBuffer()));
  return { ...parseCsv(text, delimiter), encoding, text };
}

/** RFC 4180 field: quoted when it has a separator, quote or line break. */
function quoteField(value: string): string {
  return /[",;\t\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * Builds a CSV (comma, CRLF, UTF-8 BOM so Excel opens it correctly), e.g. the
 * "rejected rows" download. Cells starting with = + - @ get a leading
 * apostrophe so a spreadsheet won't run them as formulas.
 */
export function toCsv(rows: readonly (readonly string[])[]): string {
  const safe = (v: string) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
  return `﻿${rows.map((r) => r.map((v) => quoteField(safe(v))).join(",")).join("\r\n")}\r\n`;
}
