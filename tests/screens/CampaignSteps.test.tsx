// @vitest-environment jsdom
import { fullAiDraftsItem } from "@/utils/draftStore";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { campaignStep } from "@/utils/campaignPlan";
import { draftTransport } from "@/utils/drafting";
import { loadCurrentBatch, type DraftBatch } from "@/utils/draftStore";
import { templateUnresearchedItem } from "@/utils/draftStore";
import { saveNothing } from "@/utils/researchStore";
import { saveGeminiKey } from "@/utils/settings";
import { loadAllContacts } from "@/utils/contacts";
import { ContactsStep } from "@/screens/campaign/ContactsStep";
import { PrepareStep } from "@/screens/campaign/PrepareStep";
import { CampaignFlow, stepStates } from "@/screens/CampaignFlow";
import { saveBatch, setCurrentBatch, loadBatch } from "@/utils/draftStore";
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

const batch = (states: [DraftBatch["drafts"][number]["mode"], DraftBatch["drafts"][number]["state"]][], queuedAt?: string): DraftBatch => ({
  id: "b",
  campaignId: "b",
  createdAt: "",
  updatedAt: "",
  drafts: states.map(([mode, state], i) => ({ id: `${i}`, listId: "L", contactId: `${i}`, email: `${i}@x.example`, fields: {}, company: { key: "x", name: "X", domain: null }, mode, state, subject: "", text: "", edited: false })),
  ...(queuedAt ? { queuedAt } : {}),
});

describe("campaign step (U3)", () => {
  it("comes from the batch", () => {
    expect(campaignStep(null)).toBe("recipients");
    expect(campaignStep(batch([["ai", "pending"], ["template", "drafted"]]))).toBe("write");
    expect(campaignStep(batch([["template", "needs_template"]]))).toBe("write");
    expect(campaignStep(batch([["ai", "drafted"], ["template", "skipped"]]))).toBe("review");
    expect(campaignStep(batch([["ai", "queued"]], "2026-12-07"))).toBe("send");
  });
  it("ticks the steps before the one reached", () => {
    expect(stepStates("recipients", "review")).toEqual(["current", "done", "todo", "todo"]);
    expect(stepStates("review", "review")).toEqual(["done", "done", "current", "todo"]);
  });
});

describe("Delete an unqueued campaign (= discard)", () => {
  it("asks, deletes the drafts and goes back to Campaigns", async () => {
    await saveBatch(batch([["ai", "drafted"]]));
    await setCurrentBatch("b");
    location.hash = "#/campaigns/current/review";
    const user = userEvent.setup();
    render(<CampaignFlow id="current" step="contacts" />);
    await user.click(await screen.findByRole("button", { name: "Delete campaign" }));
    const dialog = screen.getByRole("dialog", { name: "Delete this campaign? This can't be undone." });
    expect(dialog.textContent).toMatch(/Nothing has been sent/);
    expect(within(dialog).queryByRole("checkbox")).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Delete campaign" }));
    await waitFor(() => expect(location.hash).toBe("#/campaigns"));
    expect(await loadBatch("b")).toBeNull();
    expect(await loadCurrentBatch()).toBeNull();
  });

  it("isn't offered without a campaign in preparation", async () => {
    render(<CampaignFlow id="current" step="contacts" />);
    await screen.findByRole("heading", { name: "Campaign" });
    expect(screen.queryByRole("button", { name: "Delete campaign" })).toBeNull();
  });
});

describe("Contacts step", () => {
  it("counts who gets an email and follows the list tick", async () => {
    await seedDrafting();
    const user = userEvent.setup();
    render(<ContactsStep />);
    const sum = await screen.findByRole("region", { name: "Who gets an email" });
    expect(sum.textContent).toContain("3 emails to 3 companies");
    // Each person can be left out by hand.
    const rows = within(screen.getByRole("list", { name: "Recipients" })).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(screen.getByRole("link", { name: "Next: Write 3 emails →" }).getAttribute("href")).toBe("#/campaigns/current/write");
    await user.click(screen.getByRole("checkbox", { name: "Use Leads" }));
    await waitFor(() => expect(screen.getByRole("region", { name: "Who gets an email" }).textContent).toContain("0 emails"));
    await user.click(screen.getByRole("button", { name: "Next: Write emails →" }));
    expect(screen.getByRole("alert").textContent).toBe("Tick a list first: nobody gets this campaign yet.");
    // Unticking a list leaves it out; its contacts' ticks are kept, and ticking it again brings them back.
    const leads = (await loadAllContacts()).filter((x) => x.list.name === "Leads");
    expect(leads.every((x) => x.contact.selected)).toBe(true);
    expect(screen.getByText(/left out \(3 of 3 ticked, kept for later\)/)).toBeTruthy();
    await user.click(screen.getByRole("checkbox", { name: "Use Leads" }));
    await waitFor(() => expect(screen.getByRole("region", { name: "Who gets an email" }).textContent).toContain("3 emails"));
    const first = within(screen.getByRole("list", { name: "Recipients" })).getAllByRole("checkbox")[0]!;
    await user.click(first);
    await waitFor(() => expect(screen.getByRole("region", { name: "Who gets an email" }).textContent).toContain("2 emails"));
  });
});

describe("Write step (UX redesign §11.1)", () => {
  it("one button creates the batch and drafts it", async () => {
    await seedDrafting();
    await templateUnresearchedItem.setValue(true);
    // The default: your template plus one checked personal line, linking a company fact to About you.
    const g = useFakeGemini([
      () =>
        geminiReply({
          lines: [...g.prompts.at(-1)!.matchAll(/^(\S+) at C\d+; job title/gm)].map((m) => ({
            contact_id: m[1]!,
            line: "Your telemetry runs through Kafka; I built a streaming platform on Kafka at Luxoft.",
            fact_id: /\[(C\d+f\d+)\] \(technology/.exec(g.prompts.at(-1)!)![1],
            profile_id: "a1",
          })),
        }),
    ]);
    const user = userEvent.setup();
    render(<PrepareStep />);
    expect(await screen.findByRole("heading", { name: "3 emails to 3 companies" })).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Companies" })).getAllByText("Facts checked").length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: "Next: Write 3 emails →" }));
    // Ends with a plain summary, and each company says Ready.
    expect((await screen.findByRole("status")).textContent).toBe("3 emails ready: 1 with a personal line, 2 template only (1 with no facts found). Next: Review.");
    const companies = within(screen.getByRole("list", { name: "Companies" }));
    // Beta's research is thin (one fact): it was asked for a line too, which didn't pass and was dropped.
    expect(companies.getAllByText("Ready")).toHaveLength(2);
    expect(companies.getAllByText("No facts found: template used")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Next: Review 3 emails →" })).toBeTruthy();
    const b = (await loadCurrentBatch())!;
    expect(b.drafts.map((d) => d.state)).toEqual(["drafted", "drafted", "drafted"]);
    expect(b.drafts.map((d) => d.mode)).toEqual(["template", "template", "template"]);
    const lined = b.drafts.find((d) => d.personalLine)!;
    expect(lined.text).toContain("I built a streaming platform on Kafka at Luxoft.");
    expect(lined.personalLineAbout).toBe("Achievement: Built a streaming platform on Kafka at Luxoft");
    expect(g.systems[0]).toContain("one personal sentence per contact");
    expect(campaignStep(b)).toBe("review");
  });

  it("without a key, offers the template for unresearched companies, then drafts what it can", async () => {
    await seedDrafting({ key: false });
    await fullAiDraftsItem.setValue(true); // the full-AI mode (Advanced): what needs a key stays to write
    const user = userEvent.setup();
    render(<PrepareStep />);
    // Blocked: Next stays enabled and says why instead of doing nothing.
    await user.click(await screen.findByRole("button", { name: "Next: Write 3 emails →" }));
    expect((await screen.findByRole("alert")).textContent).toContain("need your AI key");
    expect(screen.getByText(/1 company can't be researched without your AI key/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Use template for it" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    await user.click(screen.getByRole("button", { name: "Next: Write 3 emails →" }));
    await waitFor(() => expect(screen.getByText(/1 email still to write\./)).toBeTruthy());
    await user.click(screen.getByRole("button", { name: "Next: Write 1 email →" }));
    expect((await screen.findByText(/Add your AI key in Settings/)).getAttribute("role")).toBe("alert");
    expect(campaignStep(await loadCurrentBatch())).toBe("write");
  });

  it("researches the companies that need it behind one prompt, then drafts", async () => {
    await seedDrafting();
    await fullAiDraftsItem.setValue(true);
    await saveGeminiKey("AIzaTestKey123");
    const { permissionsApi } = await import("@/utils/siteAccess");
    const { siteTransport } = await import("@/utils/siteReader");
    const { summaryTransport } = await import("@/utils/researchSummary");
    const { fakeSiteFetch } = await import("../helpers/fakeSite");
    const orig = { p: { ...permissionsApi }, s: { ...siteTransport }, m: { ...summaryTransport } };
    const requested: string[][] = [];
    const granted = new Set<string>();
    permissionsApi.request = async (o) => (requested.push(o), o.forEach((x) => granted.add(x)), true);
    permissionsApi.optionalOrigins = () => ["https://*/*"];
    permissionsApi.contains = async (o) => o.every((x) => granted.has(x));
    permissionsApi.remove = async () => true;
    siteTransport.sleep = async () => undefined;
    siteTransport.fetch = fakeSiteFetch({
      "https://new.example/": { body: "<html><head><title>Newco</title></head><body><main><p>Newco builds payment rails for small shops across Europe and Africa.</p><p>Our ledger service is written in Go and runs on Kubernetes.</p><p>We were founded in 2019 and employ 80 people.</p><p>Shops connect through our API.</p></main></body></html>" },
    }).fetch;
    summaryTransport.sleep = async () => undefined;
    summaryTransport.lastAt = 0;
    try {
      const g = useFakeGemini([
        () => geminiReply({ facts: [] }),
        () => geminiReply({ drafts: [...g.prompts.at(-1)!.matchAll(/^(\S+) at C\d+; job title/gm)].map((m) => acmeDraft(m[1]!)) }),
      ]);
      const user = userEvent.setup();
      render(<PrepareStep />);
      await user.click(await screen.findByRole("button", { name: "Next: Write 3 emails →" }));
      await screen.findByRole("status", {}, { timeout: 3000 });
      expect(requested).toHaveLength(1);
      const b = (await loadCurrentBatch())!;
      expect(b.drafts).toHaveLength(3);
      expect(b.drafts.every((d) => d.state === "drafted")).toBe(true);
    } finally {
      Object.assign(permissionsApi, orig.p);
      Object.assign(siteTransport, orig.s);
      Object.assign(summaryTransport, orig.m);
    }
  });
});

describe("Write step: per company fixes", () => {
  it("Skip on a company without facts leaves it out of this campaign", async () => {
    await seedDrafting();
    await saveNothing({ key: "beta.example", domain: "beta.example", name: "Beta", note: "The page had nothing usable.", researchedAt: new Date().toISOString() });
    const user = userEvent.setup();
    render(<PrepareStep />);
    const list = within(await screen.findByRole("list", { name: "Companies" }));
    const beta = list.getByText("Beta").closest("li")!;
    expect(within(beta).getByText("No facts found: template used")).toBeTruthy();
    await user.click(within(beta).getByRole("button", { name: "Skip" }));
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Companies" })).queryByText("Beta")).toBeNull());
    const all = await loadAllContacts();
    expect(all.find((x) => x.contact.email === "bo@beta.example")!.contact.selected).toBe(false);
  });
});

describe("campaign frame (UX redesign §3)", () => {
  it("old step links still open the right step, with one sentence saying what to do", async () => {
    await seedDrafting();
    render(<CampaignFlow id="current" step="prepare" />);
    expect(await screen.findByText("Write the emails: your template with a personal line for each company.")).toBeTruthy();
    expect((await screen.findByRole("link", { name: "← Back" })).getAttribute("href")).toBe("#/campaigns/current/recipients");
  });
});
