// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { DraftsApp } from "@/entrypoints/drafts/DraftsApp";
import { draftTransport } from "@/utils/drafting";
import { loadCurrentBatch, loadUseTemplate } from "@/utils/draftStore";
import { geminiReply, restoreGemini, TIMEOUT, useFakeGemini } from "../helpers/fakeGemini";
import { acmeDraft, seedDrafting } from "../helpers/draftFixtures";

const origDraft = { ...draftTransport };

beforeEach(async () => {
  fakeBrowser.reset();
  draftTransport.sleep = async () => undefined;
  draftTransport.lastAt = 0;
});
afterEach(() => {
  cleanup();
  Object.assign(draftTransport, origDraft);
  restoreGemini();
  vi.restoreAllMocks();
});

/** Replies with a draft for every contact id in the latest prompt. */
function replyForPrompt(get: () => string, over: object = {}) {
  return () => {
    const ids = [...get().matchAll(/^(\S+) at C\d+; job title/gm)].map((m) => m[1]!);
    return geminiReply({ drafts: ids.map((id) => acmeDraft(id, over)) });
  };
}

describe("Drafts page", () => {
  it("routes contacts, estimates requests, and offers Research first / Use template for unresearched companies", async () => {
    await seedDrafting();
    const user = userEvent.setup();
    render(<DraftsApp />);
    const estimate = await screen.findByLabelText("Drafting estimate");
    expect(estimate.textContent).toContain("2 emails: 1 AI draft, 1 from your template.");
    expect(estimate.textContent).toContain("Drafting: about 1 request (1 AI draft, 5 per request). Template drafts use none. Used today: 0 of your 20.");
    expect(screen.getByText(/Ann Lee/).closest("li")!.textContent).toContain("AI draft");
    expect(screen.getByText(/bo@beta.example/).closest("li")!.textContent).toContain("Template (research thin)");
    expect(screen.getByText(/cy@new.example/).closest("li")!.textContent).toContain("Not researched yet");

    const group = screen.getByRole("group", { name: "Not researched: Newco" });
    expect(within(group).getByRole("button", { name: "Research first" })).toBeTruthy();
    await user.click(within(group).getByRole("button", { name: "Use template" }));
    await waitFor(() => expect(screen.getByLabelText("Drafting estimate").textContent).toContain("3 emails: 1 AI draft, 2 from your template."));
    expect(await loadUseTemplate()).toEqual(new Set(["new.example"]));
    expect(screen.getByText(/cy@new.example/).closest("li")!.textContent).toContain("Template (not researched)");
  });

  it("creates a batch, drafts the AI contact, fills the template ones, and reports the run", async () => {
    await seedDrafting();
    const g = useFakeGemini([replyForPrompt(() => g.prompts.at(-1)!)]);
    const user = userEvent.setup();
    render(<DraftsApp />);
    await user.click(await screen.findByRole("button", { name: "Create 2 drafts" }));
    expect((await screen.findByRole("status")).textContent).toBe("1 drafted. Gemini requests this run: 1 (1 batch). Model: gemini-9.1-flash. Times: 0 s.");
    expect(g.prompts).toHaveLength(1);
    expect(g.prompts[0]).not.toContain("ann@acme.example");
    expect(g.prompts[0]).not.toContain("Ann");

    const ann = screen.getByRole("listitem", { name: "Draft for Ann Lee" });
    expect(ann.textContent).toContain("Kafka telemetry at Acme");
    expect(ann.textContent).toContain("Hi Ann,");
    const bo = screen.getByRole("listitem", { name: "Draft for Bo" });
    expect(bo.textContent).toContain("Template (research thin)");
    expect(bo.textContent).toContain("Backend engineer interested in Beta");
    const batch = (await loadCurrentBatch())!;
    expect(batch.drafts.map((d) => d.state)).toEqual(["drafted", "drafted"]);

    // Beta's research has a usable fact: a personal line can be drafted for Bo.
    expect(screen.getByRole("button", { name: "Draft personal lines for 1 template email (about 1 request)" })).toBeTruthy();
  });

  it("keeps not-done drafts pending when Gemini times out twice, and drafts them later", async () => {
    await seedDrafting();
    const g = useFakeGemini([TIMEOUT, TIMEOUT]);
    const user = userEvent.setup();
    render(<DraftsApp />);
    await user.click(await screen.findByRole("button", { name: "Create 2 drafts" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/^0 drafted, 1 couldn't be drafted\. Gemini requests this run: 2 \(1 batch, 1 retried on flash-lite after a timeout\)/);
    expect(screen.getByRole("listitem", { name: "Draft for Ann Lee" }).textContent).toContain("Gemini didn't answer in time");

    expect(g.prompts).toHaveLength(2);
    const g2 = useFakeGemini([replyForPrompt(() => g2.prompts.at(-1)!)]);
    await user.click(screen.getByRole("button", { name: "Draft 1 remaining email (about 1 request)" }));
    expect((await screen.findByRole("status")).textContent).toMatch(/^1 drafted\./);
  });

  it("explains what's missing and discards a batch", async () => {
    await seedDrafting({ template: false, key: false });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const user = userEvent.setup();
    render(<DraftsApp />);
    expect(await screen.findByText(/No email template yet/)).toBeTruthy();
    expect(screen.getByText(/for AI drafts\./)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Create 2 drafts" }));
    const bo = await screen.findByRole("listitem", { name: "Draft for Bo" });
    expect(bo.textContent).toContain("Save an email template on the Profile page first.");
    expect(screen.getByRole("button", { name: /Draft 1 remaining email/ })).toHaveProperty("disabled", true);
    await user.click(screen.getByRole("button", { name: "Discard batch" }));
    await screen.findByRole("button", { name: "Create 2 drafts" });
    expect(await loadCurrentBatch()).toBeNull();
  });
});
