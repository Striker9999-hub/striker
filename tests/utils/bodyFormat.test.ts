import { describe, expect, it } from "vitest";
import { formatBody } from "@/utils/bodyFormat";
import { readyEmailOf } from "@/utils/contactRules";
import { approveDraft, restoreBatch, templateDraft, undoFormatting, type DraftBatch } from "@/utils/draftStore";

const BLOCK =
  "Hi Ann, I saw your talk on robot arms at RoboConf. The part about calibration was useful for my own project. I build control software in Rust. Would you be open to a short call next week? I can work around your schedule. Warm regards, Sam Doe";

const words = (t: string) => t.split(/\s+/).filter(Boolean);

describe("auto-format one-block bodies", () => {
  it("puts the greeting, 2–3 sentence paragraphs and the closing on their own", () => {
    const r = formatBody(BLOCK);
    expect(r.changed).toBe(true);
    expect(r.body).toBe(
      "Hi Ann,\n\nI saw your talk on robot arms at RoboConf. The part about calibration was useful for my own project. I build control software in Rust.\n\nWould you be open to a short call next week? I can work around your schedule.\n\nWarm regards,\nSam Doe",
    );
    expect(words(r.body)).toEqual(words(BLOCK));
  });

  it("starts a new paragraph at a topic change", () => {
    const r = formatBody("Hello Bo,\nI liked the launch. The demo was clear. Could we talk next week?\nBest,\nSam");
    expect(r.body).toBe("Hello Bo,\n\nI liked the launch. The demo was clear.\n\nCould we talk next week?\n\nBest,\nSam");
  });

  it("leaves bodies with paragraphs, and sentences that only look like closings, alone", () => {
    expect(formatBody("Hi,\n\nAlready fine.")).toEqual({ body: "Hi,\n\nAlready fine.", changed: false });
    const r = formatBody("Hi Cy, short note about Gamma. Thank you for your time.");
    expect(r.body).toBe("Hi Cy,\n\nshort note about Gamma. Thank you for your time.");
  });

  it("normalises line endings and spaces", () => {
    expect(formatBody("Hi  Di,\r\nGreat   work.  \r\nThanks,\r\n").body).toBe("Hi Di,\n\nGreat work.\n\nThanks,");
  });

  it("keeps the body as written for Undo formatting, which fills it again and undoes approval", () => {
    const r = readyEmailOf({ subject: "Hi", body: BLOCK });
    expect(r.ready!.unformatted).toBe(BLOCK);
    const base = { id: "d", listId: "L", contactId: "c", email: "ann@x.example", fields: { firstName: "Ann" }, company: { key: "x", name: "X", domain: null }, ready: r.ready! };
    const d = approveDraft(templateDraft(base, null, "ready"));
    expect(d.approved).toBeTruthy();
    expect(d.text).toContain("\n\nWarm regards,");
    const undone = undoFormatting(d, null);
    expect(undone.text).toBe(BLOCK);
    expect(undone.approved).toBeUndefined();
    expect(undone.ready!.unformatted).toBeUndefined();
    // Kept across storage.
    const b = { id: "b", campaignId: "b", createdAt: "", updatedAt: "", drafts: [d] } as DraftBatch;
    expect(restoreBatch(JSON.parse(JSON.stringify(b)))!.drafts[0]!.ready!.unformatted).toBe(BLOCK);
  });
});
