import { describe, expect, it, vi } from "vitest";

vi.mock("@/utils/ai/router", () => ({ routedGenerate: vi.fn() }));

import { routedGenerate } from "@/utils/ai/router";
import { mappingFromAnswer, suggestMapping, suggestPrompt } from "@/utils/columnSuggest";
import { firstFinishedEmail } from "@/utils/readyPreview";
import { DEFAULT_OPT_OUT_LINE } from "@/shared/optout";

describe("AI column suggestion", () => {
  it("sends only the headers and the first 3 rows, cut short", () => {
    const rows = [["a@x.example", "x".repeat(400)], ["b@x.example", "Hi"], ["c@x.example", "Yo"], ["d@x.example", "FOURTH-ROW"]];
    const p = suggestPrompt(["Mail", "Words"], rows);
    expect(p).toContain('Column 1: header "Words"');
    expect(p).not.toContain("FOURTH-ROW");
    expect(p).not.toContain("x".repeat(200));
  });

  it("turns the answer into a checked mapping", () => {
    expect(
      mappingFromAnswer(
        {
          columns: [
            { column: 0, role: "email" },
            { column: 1, role: "subject" },
            { column: 2, role: "body" },
            { column: 3, role: "bodyMore" },
            { column: 4, role: "keep" },
            { column: 5, role: "email" },
            { column: 9, role: "company" },
            { column: 6, role: "drop tables" },
          ],
        },
        7,
      ),
    ).toEqual({ email: 0, subject: 1, body: 2, bodyMore: [3], keep: [4] });
    expect(mappingFromAnswer({ columns: [{ column: 0, role: "body" }] }, 1)).toBeNull();
    expect(mappingFromAnswer("nonsense", 1)).toBeNull();
    // Body parts without a Body: the first part becomes the Body.
    expect(mappingFromAnswer({ columns: [{ column: 0, role: "email" }, { column: 2, role: "bodyMore" }, { column: 1, role: "bodyMore" }] }, 3)).toEqual({ email: 0, body: 1, bodyMore: [2] });
  });

  it("says so when the AI isn't available", async () => {
    vi.mocked(routedGenerate).mockResolvedValueOnce({ ok: false, kind: "network", message: "down" } as never);
    expect(await suggestMapping(["A"], [["a@x.example"]])).toEqual({ ok: false, message: expect.stringContaining("match the columns yourself") });
    vi.mocked(routedGenerate).mockResolvedValueOnce({ ok: true, json: { columns: [{ column: 0, role: "email" }] }, model: "m" } as never);
    expect(await suggestMapping(["A"], [["a@x.example"]])).toEqual({ ok: true, mapping: { email: 0 } });
  });
});

describe("first finished email", () => {
  const table = {
    headers: ["Email", "First", "Company", "Subject", "Body"],
    rows: [
      { row: 2, cells: ["bad", "X", "", "S", "B"] },
      { row: 3, cells: ["ann@acme.example", "Ann", "Acme", "For {company}", "Hi {first_name},\n\nShort.\n\nBest,"] },
    ],
  };
  const mapping = { email: 0, firstName: 1, company: 2, subject: 3, body: 4 };

  it("is filled, signed and carries the opt-out line, like a sent email", () => {
    const p = firstFinishedEmail(table, mapping, { template: null, signature: "Sam Doe", ownSignature: false })!;
    expect(p).toEqual({ row: 3, to: "ann@acme.example", subject: "For Acme", body: `Hi Ann,\n\nShort.\n\nBest,\n\nSam Doe\n\n${DEFAULT_OPT_OUT_LINE}` });
    const own = firstFinishedEmail(table, mapping, { template: null, signature: "Sam Doe", ownSignature: true, optOutLine: "Reply stop to opt out." })!;
    expect(own.body).toBe("Hi Ann,\n\nShort.\n\nBest,\n\nReply stop to opt out.");
  });

  it("says when a placeholder can't be filled", () => {
    const t = { ...table, rows: [{ row: 2, cells: ["bo@x.example", "Bo", "", "For {company}", "Hi"] }] };
    expect(firstFinishedEmail(t, mapping, { template: null, signature: "", ownSignature: false })!.problem).toMatch(/company/i);
  });
});
