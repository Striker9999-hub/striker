import { describe, expect, it } from "vitest";
import { CSV_LIMITS, decodeCsvBytes, detectDelimiter, parseCsv, readCsvFile, toCsv } from "@/utils/csv";

function table(text: string, delimiter?: "," | ";" | "\t") {
  const r = parseCsv(text, delimiter);
  if (!r.ok) throw new Error(r.error.message);
  return r.table;
}

describe("parseCsv", () => {
  it("reads a simple file with spreadsheet row numbers", () => {
    const t = table("email,name\na@x.com,Ann\nb@y.com,Bob\n");
    expect(t.headers).toEqual(["email", "name"]);
    expect(t.rows).toEqual([
      { row: 2, cells: ["a@x.com", "Ann"] },
      { row: 3, cells: ["b@y.com", "Bob"] },
    ]);
    expect(t.delimiter).toBe(",");
  });

  it("handles quotes, doubled quotes, separators and line breaks inside quotes", () => {
    const t = table('email,note\r\na@x.com,"Hello, ""world""\r\nsecond line"\r\nb@y.com,plain');
    expect(t.rows[0]).toEqual({ row: 2, cells: ["a@x.com", 'Hello, "world"\nsecond line'] });
    // The quoted line break doesn't start a new spreadsheet row.
    expect(t.rows[1]).toEqual({ row: 3, cells: ["b@y.com", "plain"] });
  });

  it("accepts LF, CRLF and CR line endings and no final newline", () => {
    for (const nl of ["\n", "\r\n", "\r"]) {
      const t = table(`email${nl}a@x.com${nl}b@y.com`);
      expect(t.rows.map((r) => r.cells[0])).toEqual(["a@x.com", "b@y.com"]);
    }
  });

  it("skips blank lines but keeps counting rows", () => {
    const t = table("\n\nemail,name\n\na@x.com,Ann\n , \nb@y.com,Bob\n\n");
    expect(t.headerRow).toBe(3);
    expect(t.rows.map((r) => r.row)).toEqual([5, 7]);
  });

  it("pads short rows and names extra or blank columns", () => {
    const t = table("email,,email\na@x.com\nb@y.com,1,2,3");
    expect(t.headers).toEqual(["email", "Column 2", "email (column 3)", "Column 4"]);
    expect(t.rows[0]!.cells).toEqual(["a@x.com", "", "", ""]);
    expect(t.rows[1]!.cells).toEqual(["b@y.com", "1", "2", "3"]);
  });

  it("reports an unterminated quote with its row and imports nothing", () => {
    const r = parseCsv('email,note\na@x.com,ok\nb@y.com,"never closed\nc@z.com,x\n');
    expect(r).toMatchObject({ ok: false, error: { code: "unterminated_quote", row: 3 } });
    if (!r.ok) expect(r.error.message).toMatch(/^Row 3 opens a quote/);
  });

  it("refuses files without data rows", () => {
    expect(parseCsv("")).toMatchObject({ ok: false, error: { code: "empty" } });
    expect(parseCsv("\n \n")).toMatchObject({ ok: false, error: { code: "empty" } });
    expect(parseCsv("email,name\n")).toMatchObject({ ok: false, error: { code: "empty" } });
  });

  it("enforces the row and cell limits instead of cutting silently", () => {
    const rows = Array.from({ length: CSV_LIMITS.maxRows + 1 }, (_, i) => `p${i}@x.com`);
    expect(parseCsv(`email\n${rows.join("\n")}`)).toMatchObject({ ok: false, error: { code: "too_many_rows" } });
    expect(parseCsv(`email\n${rows.slice(1).join("\n")}`).ok).toBe(true);
    const long = "x".repeat(CSV_LIMITS.maxCellChars + 1);
    expect(parseCsv(`email,note\na@x.com,ok\nb@y.com,${long}`)).toMatchObject({
      ok: false,
      error: { code: "cell_too_long", row: 3 },
    });
  });

  it("parses with an explicit separator", () => {
    expect(table("email;name\na@x.com;Ann", ";").rows[0]!.cells).toEqual(["a@x.com", "Ann"]);
    expect(table("email\tname\na@x.com\tAnn", "\t").rows[0]!.cells).toEqual(["a@x.com", "Ann"]);
  });
});

describe("detectDelimiter", () => {
  it("picks semicolons from European Excel exports", () => {
    expect(detectDelimiter("Email;Name;Company\na@x.com;Ann;Acme, Inc.\nb@y.com;Bob;Beta")).toBe(";");
  });
  it("picks tabs", () => {
    expect(detectDelimiter("Email\tName\na@x.com\tAnn, Jr.")).toBe("\t");
  });
  it("ignores separators inside quotes", () => {
    expect(detectDelimiter('email,company\na@x.com,"A; B; C"\nb@y.com,"D; E"')).toBe(",");
  });
  it("falls back to comma for a single column", () => {
    expect(detectDelimiter("email\na@x.com")).toBe(",");
  });
});

describe("decodeCsvBytes", () => {
  it("decodes UTF-8 and strips the BOM", () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("email\nzoë@x.com")]);
    expect(decodeCsvBytes(bytes)).toEqual({ text: "email\nzoë@x.com", encoding: "utf-8" });
  });
  it("falls back to windows-1252 for invalid UTF-8", () => {
    const bytes = new Uint8Array([...new TextEncoder().encode("name\nZo"), 0xeb]); // ë in windows-1252
    expect(decodeCsvBytes(bytes)).toEqual({ text: "name\nZoë", encoding: "windows-1252" });
  });
});

describe("readCsvFile", () => {
  it("refuses files over 5 MB before reading them", async () => {
    const big = new Blob([new Uint8Array(CSV_LIMITS.maxBytes + 1)]);
    expect(await readCsvFile(big)).toMatchObject({ ok: false, error: { code: "too_large" } });
  });
  it("refuses an empty file", async () => {
    expect(await readCsvFile(new Blob([]))).toMatchObject({ ok: false, error: { code: "empty" } });
  });
  it("returns the table, encoding and text for re-parsing", async () => {
    const r = await readCsvFile(new Blob(["Email;Name\na@x.com;Ann\n"]));
    expect(r).toMatchObject({ ok: true, encoding: "utf-8", text: "Email;Name\na@x.com;Ann\n" });
    if (r.ok && "table" in r) expect(r.table.delimiter).toBe(";");
  });
});

describe("toCsv", () => {
  it("quotes when needed, defuses formulas and adds a BOM for Excel", () => {
    const out = toCsv([
      ["email", "reason"],
      ["a@x", 'Not "valid", see row 2'],
      ["=HYPERLINK(1)", "line\nbreak"],
    ]);
    expect(out).toBe('﻿email,reason\r\na@x,"Not ""valid"", see row 2"\r\n\'=HYPERLINK(1),"line\nbreak"\r\n');
  });
  it("round-trips through parseCsv", () => {
    const rows = [["email", "note"], ["a@x.com", 'He said "hi", twice;\nthen left']];
    const t = table(decodeCsvBytes(new TextEncoder().encode(toCsv(rows))).text);
    expect([t.headers, ...t.rows.map((r) => r.cells)]).toEqual(rows);
  });
});
