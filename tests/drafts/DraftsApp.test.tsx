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
import { connectSender } from "@/utils/connection";
import { CODE, fakeTransport, status } from "../utils/fakeSender";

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

  it("explains what's missing and deletes an unqueued campaign (= discard)", async () => {
    await seedDrafting({ template: false, key: false });
    const user = userEvent.setup();
    render(<DraftsApp />);
    expect(await screen.findByText(/No email template yet/)).toBeTruthy();
    expect(screen.getByText(/for AI drafts\./)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Create 2 drafts" }));
    const bo = await screen.findByRole("listitem", { name: "Draft for Bo" });
    expect(bo.textContent).toContain("Save an email template on the Profile page first.");
    expect(screen.getByRole("button", { name: /Draft 1 remaining email/ })).toHaveProperty("disabled", true);
    await user.click(screen.getByRole("button", { name: "Delete campaign" }));
    const dialog = screen.getByRole("dialog", { name: "Delete this campaign? This can't be undone." });
    expect(within(dialog).queryByRole("checkbox")).toBeNull(); // nothing was sent: nothing to forget
    await user.click(within(dialog).getByRole("button", { name: "Delete campaign" }));
    await screen.findByRole("button", { name: "Create 2 drafts" });
    expect(await loadCurrentBatch()).toBeNull();
  });
});

describe("Review (§9, D12)", () => {
  async function drafted(over: object = {}) {
    await seedDrafting();
    const g = useFakeGemini([replyForPrompt(() => g.prompts.at(-1)!, over)]);
    const user = userEvent.setup();
    render(<DraftsApp />);
    await user.click(await screen.findByRole("button", { name: "Create 2 drafts" }));
    await screen.findByRole("status");
    return { user, g };
  }
  const ann = () => screen.getByRole("listitem", { name: "Draft for Ann Lee" });

  it("shows sender, recipient, the full email with signature and opt-out, and the evidence", async () => {
    const { user } = await drafted();
    expect(ann().textContent).toContain("From: Jane Doe · To: Ann Lee <ann@acme.example>");
    await user.click(within(ann()).getByText("Full email as it will be sent"));
    expect(ann().querySelectorAll("pre")[1]!.textContent).toMatch(/Best regards,\n\nJane Doe\nhttps:\/\/jane\.dev\n\nIf the timing isn't right, just let me know/);
    await user.click(within(ann()).getByText("Why this email (evidence)"));
    expect(ann().textContent).toContain("Streams telemetry through Kafka.");
    expect(ann().textContent).toContain("“We stream telemetry through Kafka.”");
    expect(within(ann()).getByRole("link", { name: "https://acme.example/eng" })).toBeTruthy();
    expect(ann().textContent).toContain("Your experience: Achievement: Built a streaming platform on Kafka at Luxoft");
    expect(ann().textContent).toContain("Unknown: hiring status");
  });

  it("blocks unsupported terms until accepted one by one, and hiring claims until edited", async () => {
    const { user } = await drafted({ body: "I scaled Kubernetes and Terraform at Luxoft, and I saw you're hiring.\n\nWould you be open to a short chat?" });
    const checks = () => within(ann()).getByRole("list", { name: "Checks for Ann Lee" });
    expect(checks().textContent).toContain("Must fix: “Kubernetes” isn't in the research or your profile.");
    expect(checks().textContent).toContain("Must fix: “Terraform” isn't");
    expect(checks().textContent).toContain("Must fix: The email says or implies the company is hiring");
    await user.click(within(ann()).getByRole("button", { name: "Accept “Kubernetes”: it's true" }));
    await waitFor(() => expect(checks().textContent).not.toContain("“Kubernetes”"));
    expect(checks().textContent).toContain("“Terraform”");
    expect((await loadCurrentBatch())!.drafts.find((d) => d.mode === "ai")!.ai!.accepted).toEqual(["Kubernetes"]);

    await user.click(within(ann()).getByRole("button", { name: "Edit" }));
    const text = within(ann()).getByLabelText("Email to Ann Lee (greeting to closing)");
    await user.clear(text);
    await user.click(text);
    await user.paste("Hi Ann,\n\nI scaled Kubernetes at Luxoft and would like to hear about your team.\n\nBest regards,");
    await user.click(within(ann()).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(within(ann()).getByText("Edited")).toBeTruthy());
    expect(within(ann()).queryByRole("list", { name: "Checks for Ann Lee" })?.textContent ?? "").not.toMatch(/Must fix/);
  });

  it("refuses a fake Re: typed into the subject", async () => {
    const { user } = await drafted();
    await user.click(within(ann()).getByRole("button", { name: "Edit" }));
    const subject = within(ann()).getByLabelText("Subject for Ann Lee");
    await user.clear(subject);
    await user.type(subject, "Re: Kafka");
    await user.click(within(ann()).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(within(ann()).getByRole("list", { name: "Checks for Ann Lee" }).textContent).toContain("Must fix: Don't start with “Re:”"));
  });

  it("switches to the template, skips and includes again, and leaves weak research for later", async () => {
    const { user } = await drafted();
    await user.click(within(ann()).getByRole("button", { name: "Use template instead" }));
    await waitFor(() => expect(ann().textContent).toContain("Template (your choice)"));
    expect(ann().textContent).toContain("Backend engineer interested in Acme");

    await user.click(within(ann()).getByRole("button", { name: "Skip" }));
    await waitFor(() => expect(ann().textContent).toContain("Skipped by you."));
    await user.click(within(ann()).getByRole("button", { name: "Include again" }));
    await waitFor(() => expect(within(ann()).getByText("Drafted")).toBeTruthy());

    const bo = () => screen.getByRole("listitem", { name: "Draft for Bo" });
    await user.click(within(bo()).getByRole("button", { name: "Retry research later" }));
    await waitFor(() => expect(bo().textContent).toContain("research this company again on the Research page"));
    expect(within(bo()).getByText("Research later")).toBeTruthy();
  });

  it("regenerates one draft for one request, asking first when it was edited", async () => {
    const { user, g } = await drafted();
    await user.click(within(ann()).getByRole("button", { name: "Edit" }));
    await user.type(within(ann()).getByLabelText("Subject for Ann Lee"), " soon");
    await user.click(within(ann()).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(within(ann()).getByText("Edited")).toBeTruthy());
    await user.click(within(ann()).getByRole("button", { name: "Regenerate · 1 request" }));
    await user.click(within(screen.getByRole("dialog", { name: "Regenerate this email?" })).getByRole("button", { name: "Cancel" }));
    expect(g.prompts).toHaveLength(1);

    const g2 = useFakeGemini([replyForPrompt(() => g2.prompts.at(-1)!, { subject: "A fresh subject" })]);
    await user.click(within(ann()).getByRole("button", { name: "Regenerate · 1 request" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Regenerate · 1 request" }));
    await waitFor(() => expect(ann().textContent).toContain("A fresh subject"));
    expect(g2.prompts).toHaveLength(1);
    expect(within(ann()).queryByText("Edited")).toBeNull();
  });
});

describe("Approve (§9, §10, D2, D13, D14)", () => {
  it("needs every Must fix resolved and the review confirmed, then queues the batch in the Sheet", async () => {
    await seedDrafting();
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    const t = fakeTransport([{ ok: true, data: status({ devMode: true }) }]);
    const g = useFakeGemini([replyForPrompt(() => g.prompts.at(-1)!, { body: "I scaled Terraform at Luxoft.\n\nWould you be open to a short chat?" })]);
    const user = userEvent.setup();
    render(<DraftsApp />);
    await user.click(await screen.findByRole("button", { name: "Create 2 drafts" }));
    await screen.findByRole("status");

    const summary = screen.getByLabelText("Approval summary");
    expect(summary.textContent).toContain("2 emails ready to queue.");
    expect(summary.textContent).toContain("Must fix first: Ann Lee.");
    expect(summary.textContent).toContain("Test mode is on: only your test addresses receive email");
    expect(summary.textContent).toMatch(/About 2 on .* \(estimate; your Sheet decides/);
    const approve = screen.getByRole("button", { name: "Approve and queue 2 emails" });
    expect(approve).toHaveProperty("disabled", true);
    expect(screen.getByLabelText("I've reviewed these 2 emails.")).toHaveProperty("disabled", true);

    const ann = screen.getByRole("listitem", { name: "Draft for Ann Lee" });
    await user.click(within(ann).getByRole("button", { name: "Accept “Terraform”: it's true" }));
    await waitFor(() => expect(screen.getByLabelText("Approval summary").textContent).not.toContain("Must fix first"));
    expect(approve).toHaveProperty("disabled", true);
    await user.click(screen.getByLabelText("I've reviewed these 2 emails."));

    const before = t.calls.length;
    fakeTransport([{ ok: true, data: { added: 2, duplicates: [], rejected: [] } }]);
    await user.click(screen.getByRole("button", { name: "Approve and queue 2 emails" }));
    expect((await screen.findByRole("status")).textContent).toMatch(/^Queued 2 emails in your Sheet\. About 2 on /);
    expect(before).toBe(1);
    expect(await loadCurrentBatch()).toBeNull();
    // Back to a new batch: queued contacts are left out from now on.
    await waitFor(() => expect(screen.getByText(/ann@acme.example/).closest("li")!.textContent).toContain("Already queued by Striker"));
  });

  it("can't queue without a connected sender", async () => {
    await seedDrafting();
    const g = useFakeGemini([replyForPrompt(() => g.prompts.at(-1)!)]);
    const user = userEvent.setup();
    render(<DraftsApp />);
    await user.click(await screen.findByRole("button", { name: "Create 2 drafts" }));
    await screen.findByRole("status");
    expect(screen.getByLabelText("Approval summary").textContent).toContain("Your sender isn't connected");
    await user.click(screen.getByLabelText("I've reviewed these 2 emails."));
    expect(screen.getByRole("button", { name: "Approve and queue 2 emails" })).toHaveProperty("disabled", true);
  });
});
