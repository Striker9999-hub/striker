import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DocxError, documentXmlText, readDocx, zipEntries } from "@/utils/docxText";
import { linesFromItems, pdfjsLoader, pdfTransport, readPdf, type PdfTextItem } from "@/utils/pdfText";
import { cleanResumeText, readPastedResume, readResumeFile, RESUME_LIMITS, RESUME_MESSAGES } from "@/utils/resumeText";
import { documentXml, makeDocx, makePdf, makeZip, namedBlob, p } from "../helpers/fixtures";

const realLoader = pdfjsLoader.load;
const realTransport = pdfTransport.load;
beforeEach(() => {
  // Node needs pdf.js's legacy build; the code under test is the same.
  pdfjsLoader.load = async () => (await import("pdfjs-dist/legacy/build/pdf.mjs")) as never;
});
afterEach(() => {
  pdfjsLoader.load = realLoader;
  pdfTransport.load = realTransport;
});

const LONG = "Senior software engineer with ten years of experience building web apps.";

describe("documentXmlText", () => {
  it("keeps paragraphs, tabs, breaks and list items, and decodes entities", () => {
    const xml = documentXml(
      p("Jane Doe") +
        '<w:p><w:r><w:t>Engineer</w:t><w:tab/><w:t>2019 &amp; 2020</w:t><w:br/><w:t>Berlin</w:t></w:r></w:p>' +
        '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>Led a team &lt;5&gt; &#8211; shipped</w:t></w:r></w:p>' +
        "<w:p/>" +
        p("Next"),
    );
    expect(documentXmlText(xml)).toBe("Jane Doe\nEngineer\t2019 & 2020\nBerlin\n• Led a team <5> – shipped\n\nNext");
  });

  it("skips tracked deletions, field codes and moved-from text", () => {
    const xml = documentXml(
      '<w:p><w:r><w:t>Kept</w:t></w:r><w:del w:id="1"><w:r><w:delText>gone</w:delText></w:r></w:del>' +
        '<w:r><w:instrText> HYPERLINK "x" </w:instrText></w:r><w:ins><w:r><w:t> added</w:t></w:r></w:ins></w:p>',
    );
    expect(documentXmlText(xml)).toBe("Kept added");
  });

  it("reads table cells as lines", () => {
    const xml = documentXml(`<w:tbl><w:tr><w:tc>${p("Skill")}</w:tc><w:tc>${p("Level")}</w:tc></w:tr></w:tbl>`);
    expect(documentXmlText(xml)).toBe("Skill\nLevel");
  });
});

describe("readDocx", () => {
  it("reads deflated and stored zips", async () => {
    for (const stored of [false, true]) {
      expect(await readDocx(await makeDocx(p("Hello") + p("World"), { stored }))).toBe("Hello\nWorld");
    }
  });

  it("names what is wrong with a file", async () => {
    const codes = async (bytes: Uint8Array) => readDocx(bytes).then(() => "ok", (e: DocxError) => e.code);
    expect(await codes(new TextEncoder().encode("not a zip at all"))).toBe("not_docx");
    expect(await codes(await makeZip({ "other.xml": "<x/>" }))).toBe("not_docx");
    expect(await codes(await makeZip({ "word/document.xml": "<x/>" }, { encryptedFlag: true }))).toBe("encrypted");
    const zip = await makeDocx(p("Hello"));
    expect(await codes(zip.slice(0, 40))).toBe("not_docx");
    const broken = zip.slice();
    broken.fill(0, 30, 60); // inside the compressed data
    expect(["damaged", "ok"]).toContain(await codes(broken));
    expect(zipEntries(zip).map((e) => e.name)).toEqual(["[Content_Types].xml", "word/document.xml"]);
  });
});

describe("linesFromItems", () => {
  const item = (str: string, x: number, y: number, width = str.length * 5, height = 10): PdfTextItem => ({ str, transform: [height, 0, 0, height, x, y], width, height });

  it("groups by baseline, orders left to right and top to bottom, marks gaps", () => {
    const items = [item("2019–2023", 400, 700), item("Engineer", 72, 701), item("Acme", 72, 686), item("Skills", 72, 640), item("at", 120, 701, 10)];
    expect(linesFromItems(items)).toBe("Engineer at\t2019–2023\nAcme\n\nSkills");
  });

  it("joins split words without a space", () => {
    expect(linesFromItems([item("Engin", 72, 700, 25), item("eer", 97, 700, 15)])).toBe("Engineer");
    expect(linesFromItems([])).toBe("");
  });
});

describe("readPdf (pdf.js)", () => {
  it("reads text from every page", async () => {
    const pdf = makePdf([[[72, 700, "Jane Doe"], [72, 680, "Senior Engineer (2019-2023)"]], [[72, 700, "Second page"]]]);
    expect(await readPdf(pdf, 10)).toBe("Jane Doe\nSenior Engineer (2019-2023)\n\nSecond page");
  });

  it("refuses more pages than allowed and damaged files", async () => {
    const pdf = makePdf([[[72, 700, "a"]], [[72, 700, "b"]], [[72, 700, "c"]]]);
    await expect(readPdf(pdf, 2)).rejects.toMatchObject({ code: "too_many_pages" });
    await expect(readPdf(new TextEncoder().encode("%PDF-1.4\ngarbage"), 10)).rejects.toMatchObject({ code: "damaged" });
  });
});

describe("readResumeFile", () => {
  it("reads a PDF and a DOCX by content, keeping the file name", async () => {
    const pdf = await readResumeFile(namedBlob(makePdf([[[72, 700, LONG]]]), "cv.PDF"));
    expect(pdf).toEqual({ ok: true, text: LONG, source: "pdf", fileName: "cv.PDF" });
    const docx = await readResumeFile(namedBlob(await makeDocx(p(LONG)), "cv.docx"));
    expect(docx).toEqual({ ok: true, text: LONG, source: "docx", fileName: "cv.docx" });
  });

  it("explains files it can't use", async () => {
    const code = async (blob: Blob & { name: string }) => {
      const r = await readResumeFile(blob);
      return r.ok ? "ok" : r.code;
    };
    expect(await code(namedBlob("", "cv.pdf"))).toBe("empty");
    expect(await code(namedBlob(new Uint8Array(RESUME_LIMITS.maxBytes + 1), "cv.pdf"))).toBe("too_large");
    expect(await code(namedBlob("plain text", "cv.txt"))).toBe("unsupported");
    expect(await code(namedBlob(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]), "cv.doc"))).toBe("unsupported");
    expect(await code(namedBlob(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]), "cv.docx"))).toBe("encrypted");
    expect(await code(namedBlob(await makeZip({ "x.xml": "<x/>" }), "cv.docx"))).toBe("unsupported");
    expect(await code(namedBlob(makePdf([[]]), "scan.pdf"))).toBe("no_text");
    expect(await code(namedBlob(makePdf([[[72, 700, "Page 1"]]]), "scan.pdf"))).toBe("no_text");
    const many = makePdf(Array.from({ length: RESUME_LIMITS.maxPdfPages + 1 }, () => [[72, 700, LONG]]));
    expect(await code(namedBlob(many, "long.pdf"))).toBe("too_many_pages");
  });

  it("maps unexpected reader failures to 'damaged'", async () => {
    pdfTransport.load = async () => {
      throw new Error("boom");
    };
    expect(await readResumeFile(namedBlob(makePdf([[[72, 700, LONG]]]), "cv.pdf"))).toEqual({ ok: false, code: "damaged", message: RESUME_MESSAGES.damaged });
  });
});

describe("pasted text", () => {
  it("cleans and accepts pasted text within the limits", () => {
    expect(cleanResumeText("a\r\nb  c ​\n\n\n\nd\u0007")).toBe("a\nb c\n\nd");
    expect(readPastedResume(`  ${LONG}  `)).toEqual({ ok: true, text: LONG, source: "paste" });
    expect(readPastedResume("too short")).toMatchObject({ ok: false, code: "empty" });
    expect(readPastedResume("x".repeat(RESUME_LIMITS.maxChars + 1))).toMatchObject({ ok: false, code: "too_long" });
  });
});
