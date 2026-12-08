// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { isApproved, loadCurrentBatch, newBatch, saveBatch, setCurrentBatch, setUseTemplateMany, switchToTemplate } from "@/utils/draftStore";
import { included, loadCampaignData } from "@/screens/campaign/campaignData";
import { ReviewStep } from "@/screens/campaign/ReviewStep";
import { seedDrafting } from "../helpers/draftFixtures";

beforeEach(() => fakeBrowser.reset());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Three template emails, drafted; `mustFix` gives the second one a blocking subject. */
async function seedBatch(mustFix = false) {
  await seedDrafting({ key: false });
  await setUseTemplateMany(["acme.example", "beta.example", "new.example"], true);
  const d = await loadCampaignData();
  const made = newBatch(included(d), d.template);
  const b = { ...made, drafts: made.drafts.map((x) => (x.mode === "ai" ? switchToTemplate(x, d.template) : x)) };
  await saveBatch(mustFix ? { ...b, drafts: b.drafts.map((x, i) => (i === 1 ? { ...x, subject: "Re: hi" } : x)) } : b);
  await setCurrentBatch(b.id);
}

const recipients = () => within(screen.getByRole("navigation", { name: "Recipients" }));

describe("Review step (M9 U5, U6)", () => {
  it("one email at a time: A approves and moves on, S skips, arrows move", async () => {
    await seedBatch();
    const user = userEvent.setup();
    render(<ReviewStep />);
    expect(await screen.findByText("Email 1 of 3")).toBeTruthy();
    expect(recipients().getAllByText("To review")).toHaveLength(3);
    await user.keyboard("a");
    await waitFor(() => expect(screen.getByText("Email 2 of 3")).toBeTruthy());
    expect(recipients().getAllByText("Approved")).toHaveLength(1);
    await user.keyboard("s");
    await waitFor(() => expect(screen.getByText("Email 3 of 3")).toBeTruthy());
    expect(recipients().getByText("Skipped")).toBeTruthy();
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByText("Email 2 of 3")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Next: Send 1 email →" }).getAttribute("href")).toBe("#/campaigns/current/send");
    const b = (await loadCurrentBatch())!;
    expect(b.drafts.map((d) => (isApproved(d) ? "approved" : d.state))).toEqual(["approved", "skipped", "drafted"]);
  });

  it("E opens the editor; saving a change undoes the approval", async () => {
    await seedBatch();
    const user = userEvent.setup();
    render(<ReviewStep />);
    await screen.findByText("Email 1 of 3");
    await user.click(screen.getByRole("button", { name: "Approve" }));
    await user.click(recipients().getByRole("button", { name: /Ann Lee/ }));
    expect(screen.getByRole("button", { name: "Undo approval" })).toBeTruthy();
    await user.keyboard("e");
    const subject = await screen.findByLabelText("Subject for Ann Lee");
    await user.type(subject, "!");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(recipients().getAllByText("To review")).toHaveLength(3));
  });

  it("a Must fix blocks Approve; Approve all remaining leaves it for you", async () => {
    await seedBatch(true);
    const user = userEvent.setup();
    render(<ReviewStep />);
    await screen.findByText("Email 1 of 3");
    expect(recipients().getByText("Must fix")).toBeTruthy();
    // The warning sits at its spot with a one-click fix; bulk approval lives under Details.
    expect(screen.queryByRole("button", { name: "Approve all 2 remaining" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Details" }));
    await user.click(screen.getByRole("button", { name: "Approve all 2 remaining" }));
    const dialog = screen.getByRole("dialog", { name: "Approve 2 emails?" });
    expect(within(dialog).getByText("1 email with a Must fix stays for you.")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Approve 2 emails" }));
    expect((await screen.findByRole("status")).textContent).toBe("2 emails approved.");
    expect(screen.getByText("Email 2 of 3")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Approve" })).toHaveProperty("disabled", true);
    await user.keyboard("a");
    const b = (await loadCurrentBatch())!;
    expect(b.drafts.filter(isApproved)).toHaveLength(2);
  });

  it("says when there's nothing to review", async () => {
    render(<ReviewStep />);
    expect(await screen.findByText("Nothing to review yet.")).toBeTruthy();
  });
});

describe("Review with nothing to approve (bug fix 9 Dec 2026)", () => {
  it("explains why instead of 0 of 0, and Use “Hello,” for all fixes it", async () => {
    await seedBatch();
    const b = (await loadCurrentBatch())!;
    await saveBatch({ ...b, drafts: b.drafts.map((x) => ({ ...x, fields: { ...x.fields, firstName: "" }, state: "skipped" as const, missing: "first_name" as const, subject: "", text: "" })) });
    const user = userEvent.setup();
    render(<ReviewStep />);
    expect(await screen.findByText("Nothing to approve yet")).toBeTruthy();
    expect(screen.queryByText(/0 of 0/)).toBeNull();
    const why = within(screen.getByRole("note", { name: "Why there is nothing to approve" }));
    expect(why.getByText(/3 emails have no first name in your list/)).toBeTruthy();
    await user.click(why.getByRole("button", { name: "Use “Hello,” for all 3" }));
    await waitFor(() => expect(screen.getByText("0 of 3 approved")).toBeTruthy());
    const after = (await loadCurrentBatch())!;
    expect(after.drafts.every((x) => x.state === "drafted" && x.text.startsWith("Hello,"))).toBe(true);
  });
});

describe("Review shows the finished email (UX redesign §5.3)", () => {
  it("To, Subject and one preview with greeting, body, signature and opt-out line; details hidden", async () => {
    await seedBatch();
    render(<ReviewStep />);
    const email = await screen.findByRole("article", { name: "Email to Ann Lee" });
    const body = within(email).getByLabelText("Message to Ann Lee").textContent!;
    expect(body).toMatch(/^Hi Ann,/);
    expect(body).toContain("Best regards,");
    expect(within(email).getByText("To")).toBeTruthy();
    expect(within(email).getByText("Subject")).toBeTruthy();
    // The opt-out line is part of the same preview.
    const { DEFAULT_OPT_OUT_LINE } = await import("@/shared/optout");
    expect(body).toContain(DEFAULT_OPT_OUT_LINE.split("\n")[0]!.slice(0, 20));
    // No labels, chips, model or evidence until Details.
    expect(within(email).queryByText(/Template \(your choice\)|Drafted|Written by/)).toBeNull();
    expect(within(email).getByRole("button", { name: "Edit" })).toBeTruthy();
    expect(within(email).getByRole("button", { name: "Skip" })).toBeTruthy();
    expect(within(email).getByRole("button", { name: "Approve" })).toBeTruthy();
    expect(within(email).getByRole("button", { name: "Next email" })).toBeTruthy();
  });

  it("a subject warning shows under the subject with its fix; Approve stays off until fixed", async () => {
    await seedBatch(true);
    const user = userEvent.setup();
    render(<ReviewStep />);
    await user.click(await screen.findByRole("button", { name: /Bo/ }));
    const email = screen.getByRole("article", { name: /Email to Bo/ });
    expect(within(email).getByRole("button", { name: "Approve" })).toHaveProperty("disabled", true);
    await user.click(within(email).getByRole("button", { name: "Edit subject" }));
    expect(screen.getByLabelText(/Subject for Bo/)).toBeTruthy();
  });
});
