// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { DraftsApp } from "@/entrypoints/drafts/DraftsApp";
import { DraftingSection } from "@/entrypoints/options/OptionsApp";
import { draftTransport } from "@/utils/drafting";
import { loadCurrentBatch, loadUseTemplate, templateUnresearchedItem } from "@/utils/draftStore";
import { geminiReply, restoreGemini, useFakeGemini } from "../helpers/fakeGemini";
import { acmeDraft, seedDrafting } from "../helpers/draftFixtures";

const origDraft = { ...draftTransport };

beforeEach(() => {
  fakeBrowser.reset();
  draftTransport.sleep = async () => undefined;
  draftTransport.lastAt = 0;
});
afterEach(() => {
  cleanup();
  Object.assign(draftTransport, origDraft);
  restoreGemini();
});

describe("Drafts page: template for unresearched companies", () => {
  it("one button for all unresearched companies, with Undo until drafting starts", async () => {
    await seedDrafting();
    const user = userEvent.setup();
    render(<DraftsApp />);
    await user.click(await screen.findByRole("button", { name: "Use template for all 1 unresearched company" }));
    await waitFor(() => expect(screen.getByLabelText("Drafting estimate").textContent).toContain("3 emails: 1 AI draft, 2 from your template."));
    expect(await loadUseTemplate()).toEqual(new Set(["new.example"]));
    expect(screen.queryByRole("button", { name: /^Use template for all/ })).toBeNull();

    await user.click(within(screen.getByRole("status")).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(screen.getByLabelText("Drafting estimate").textContent).toContain("2 emails: 1 AI draft, 1 from your template."));
    expect(await loadUseTemplate()).toEqual(new Set());
    expect(screen.getByRole("button", { name: "Use template for all 1 unresearched company" })).toBeTruthy();
  });

  it("with the setting on, unresearched companies get the template without a click", async () => {
    await seedDrafting();
    await templateUnresearchedItem.setValue(true);
    render(<DraftsApp />);
    const estimate = await screen.findByLabelText("Drafting estimate");
    expect(estimate.textContent).toContain("3 emails: 1 AI draft, 2 from your template.");
    expect(screen.getByText(/cy@new.example/).closest("li")!.textContent).toContain("Template (not researched)");
    expect(screen.queryByRole("group", { name: "Not researched: Newco" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Use template for all/ })).toBeNull();
    // The setting doesn't touch the per-company choices.
    expect(await loadUseTemplate()).toEqual(new Set());
  });

  it("the setting is off by default and saved from Settings", async () => {
    const user = userEvent.setup();
    render(<DraftingSection />);
    const box = (await screen.findByRole("checkbox", { name: "Always use my template for companies that aren't researched" })) as HTMLInputElement;
    expect(box.checked).toBe(false);
    await user.click(box);
    expect(await templateUnresearchedItem.getValue()).toBe(true);
  });
});

describe("Review: bulk Use template instead", () => {
  it("switches the ticked AI drafts in one click", async () => {
    await seedDrafting();
    await templateUnresearchedItem.setValue(true);
    const g = useFakeGemini([() => geminiReply({ drafts: [...g.prompts.at(-1)!.matchAll(/^(\S+) at C\d+; job title/gm)].map((m) => acmeDraft(m[1]!)) })]);
    const user = userEvent.setup();
    render(<DraftsApp />);
    await user.click(await screen.findByRole("button", { name: "Create 3 drafts" }));
    await screen.findByRole("status");
    const bulk = screen.getByRole("group", { name: "Selected AI drafts" });
    expect(within(bulk).getByRole("button", { name: "Use template instead for 0 selected drafts" })).toHaveProperty("disabled", true);
    // Only AI drafts get a checkbox.
    expect(within(screen.getByRole("listitem", { name: "Draft for Bo" })).queryByRole("checkbox")).toBeNull();
    await user.click(screen.getByRole("checkbox", { name: "Select Ann Lee" }));
    await user.click(within(bulk).getByRole("button", { name: "Use template instead for 1 selected draft" }));
    await waitFor(() => expect(screen.getByRole("listitem", { name: "Draft for Ann Lee" }).textContent).toContain("Template (your choice)"));
    expect((await loadCurrentBatch())!.drafts.every((d) => d.mode === "template")).toBe(true);
    expect(screen.queryByRole("group", { name: "Selected AI drafts" })).toBeNull();
  });
});
