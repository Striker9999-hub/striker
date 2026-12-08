// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { ResearchApp } from "@/entrypoints/research/ResearchApp";
import { saveNewList } from "@/utils/contacts";
import type { ValidContact } from "@/utils/contactRules";
import { loadResearch, loadOverrides } from "@/utils/researchStore";
import { summaryTransport } from "@/utils/researchSummary";
import { saveGeminiKey } from "@/utils/settings";
import { permissionsApi } from "@/utils/siteAccess";
import { siteTransport } from "@/utils/siteReader";
import { geminiReply, restoreGemini, TIMEOUT, useFakeGemini } from "../helpers/fakeGemini";
import { fakeSiteFetch } from "../helpers/fakeSite";

const origSite = { ...siteTransport };
const origSummary = { ...summaryTransport };
const origPerm = { ...permissionsApi };
let requested: string[][];
let granted: Set<string>;

const contact = (email: string, over: Partial<ValidContact> = {}): ValidContact & { row: number } => ({ email, emailRaw: email, warnings: [], info: [], row: 2, ...over });

async function seed() {
  await saveNewList({
    name: "Leads",
    fileName: "leads.csv",
    rejected: 0,
    contacts: [
      contact("ann@acme.example", { company: "Acme Robotics", firstName: "Ann", lastName: "Lee" }),
      contact("bob@acme.example", { company: "Acme Robotics" }),
      contact("bo@beta.example", { company: "Beta" }),
      // A common name with a personal address: never looked for (M5.1 W8).
      contact("cy@gmail.com", { company: "Blue Ocean" }),
    ],
  });
}

const page = (title: string, body: string) => `<html><head><title>${title}</title></head><body><main>${body}</main></body></html>`;

beforeEach(async () => {
  fakeBrowser.reset();
  requested = [];
  granted = new Set();
  permissionsApi.request = async (o) => {
    requested.push(o);
    o.forEach((x) => granted.add(x));
    return true;
  };
  permissionsApi.optionalOrigins = () => ["https://*/*"];
  let t = 0;
  permissionsApi.now = () => (t += 1000);
  permissionsApi.contains = async (o) => o.every((x) => granted.has(x));
  permissionsApi.remove = async (o) => {
    o.forEach((x) => granted.delete(x));
    return true;
  };
  siteTransport.sleep = async () => undefined;
  siteTransport.fetch = fakeSiteFetch({
    "https://acme.example/": { body: page("Acme Robotics", "<p>Acme Robotics builds warehouse robots. Our planner is written in Rust.</p>") },
    "https://beta.example/": { body: page("Gamma Logistics", "<p>We move parcels across Europe with electric vans.</p><p>Depots in nine countries handle next-day delivery.</p><p>Founded in 2011, we employ 900 drivers.</p><p>Shops connect through our shipping API and track every parcel in real time from pickup to doorstep.</p>") },
  }).fetch;
  summaryTransport.sleep = async () => undefined;
  summaryTransport.lastAt = 0;
  await seed();
});
afterEach(() => {
  cleanup();
  Object.assign(siteTransport, origSite);
  Object.assign(summaryTransport, origSummary);
  Object.assign(permissionsApi, origPerm);
  restoreGemini();
});

const row = (name: string) => screen.getByText(name, { selector: "strong" }).closest("li")!;

describe("Research page", () => {
  it("lists companies by domain, ticks the ones to research and estimates both parts", async () => {
    render(<ResearchApp />);
    await screen.findByText("Acme Robotics", { selector: "strong" });
    expect(within(row("Acme Robotics")).getByText(/acme\.example · 2 contacts/)).toBeTruthy();
    expect(within(row("Blue Ocean")).getByText("Common name · template")).toBeTruthy();
    expect((within(row("Blue Ocean")).getByRole("checkbox") as HTMLInputElement).disabled).toBe(true);
    const estimate = await screen.findByLabelText("Estimate");
    expect(estimate.textContent).toContain("Research: about 1 request (2 companies, 4 per request).");
    expect(estimate.textContent).toContain("Drafting these 3 contacts later (M6): about 1 request (estimate).");
    expect(estimate.textContent).toContain("Used today: 0 of your 20.");
    expect(screen.getByText(/Gemini requests today: 0 of your 20/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Research 2 companies" })).toHaveProperty("disabled", true);
    expect(screen.getByText(/Add your Gemini API key in/)).toBeTruthy();
  });

  it("researches, holds a doubtful site, and confirms it with Confirm all checked", async () => {
    await saveGeminiKey("AIzaTestKey123");
    const g = useFakeGemini([
      geminiReply({
        companies: [
          {
            id: "acme.example",
            facts: [
              { kind: "product", text: "Builds warehouse robots.", quote: "Acme Robotics builds warehouse robots.", url: "https://acme.example/", basis: "stated" },
              { kind: "technology", text: "Its planner is written in Rust.", quote: "Our planner is written in Rust.", url: "https://acme.example/", basis: "stated" },
            ],
          },
        ],
      }),
    ]);
    const user = userEvent.setup();
    render(<ResearchApp />);
    await user.click(await screen.findByRole("button", { name: "Research 2 companies" }));
    expect(requested).toEqual([["https://*.acme.example/*", "https://*.beta.example/*"]]);
    expect((await screen.findByRole("status")).textContent).toBe("1 company researched, 1 held for you to check. Gemini requests this run: 1 (1 batch). Model: gemini-9.1-flash. Times: 0 s.");
    expect(g.prompts).toHaveLength(1);
    expect(granted.size).toBe(0);

    expect(within(row("Acme Robotics")).getByText(/^Ready · /)).toBeTruthy();
    await user.click(within(row("Acme Robotics")).getByText("Details"));
    expect(within(row("Acme Robotics")).getByText("Builds warehouse robots.")).toBeTruthy();
    expect(within(row("Acme Robotics")).getByText(/Right company: checked by name: Acme Robotics/)).toBeTruthy();

    const held = screen.getByRole("region", { name: "Check these companies" });
    expect(held.textContent).toContain("The company's name from your list isn't on the homepage.");
    expect(within(held).getByRole("button", { name: "Confirm all checked" })).toHaveProperty("disabled", true);
    await user.click(within(held).getByRole("checkbox"));
    await user.click(within(held).getByRole("button", { name: "Confirm all checked" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Check these companies" })).toBeNull());
    expect((await loadResearch("beta.example"))!.userConfirmed).toBe(true);
    expect(within(row("Beta")).getByText(/confirmed by you/)).toBeTruthy();
    expect((within(row("Beta")).getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole("button", { name: "Research 1 company" })).toBeTruthy();
  });

  it("asks Chrome for access inside the click, before anything is awaited (user gesture)", async () => {
    await saveGeminiKey("AIzaTestKey123");
    useFakeGemini([]);
    render(<ResearchApp />);
    const button = await screen.findByRole("button", { name: "Research 2 companies" });
    fireEvent.click(button);
    // Checked synchronously after the click: an await before the request would lose Chrome's gesture.
    expect(requested).toEqual([["https://*.acme.example/*", "https://*.beta.example/*"]]);
    await waitFor(() => expect(screen.queryByRole("status") ?? screen.queryByRole("alert")).toBeTruthy());
  });

  it("shows Chrome's own error instead of calling it a refusal", async () => {
    await saveGeminiKey("AIzaTestKey123");
    permissionsApi.request = async () => {
      throw new Error("This function must be called during a user gesture");
    };
    const user = userEvent.setup();
    render(<ResearchApp />);
    await user.click(await screen.findByRole("button", { name: "Research 2 companies" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Chrome didn't show its access prompt: This function must be called during a user gesture");
  });

  it("does nothing when Chrome access is refused", async () => {
    await saveGeminiKey("AIzaTestKey123");
    permissionsApi.request = async () => false;
    const g = useFakeGemini([]);
    const user = userEvent.setup();
    render(<ResearchApp />);
    await user.click(await screen.findByRole("button", { name: "Research 2 companies" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Chrome access to the sites wasn't given, so nothing was researched.");
    expect(g.prompts).toHaveLength(0);
  });

  it("adds a note and a website for a company without one", async () => {
    const user = userEvent.setup();
    render(<ResearchApp />);
    await screen.findByText("Blue Ocean", { selector: "strong" });
    const gamma = row("Blue Ocean");
    await user.click(within(gamma).getByText("Details"));
    await user.type(within(gamma).getByLabelText("Add a note about Blue Ocean"), "They sell to hospitals.");
    await user.click(within(gamma).getByRole("button", { name: "Add note" }));
    await waitFor(() => expect(within(row("Blue Ocean")).getByText("They sell to hospitals.")).toBeTruthy());

    await user.click(within(row("Blue Ocean")).getByRole("button", { name: "Add a website" }));
    await user.type(within(row("Blue Ocean")).getByLabelText("Website for Blue Ocean"), "linkedin.com/company/blueocean");
    await user.click(within(row("Blue Ocean")).getByRole("button", { name: "Save website" }));
    expect(within(row("Blue Ocean")).getByRole("alert").textContent).toContain("doesn't read social");
    await user.clear(within(row("Blue Ocean")).getByLabelText("Website for Blue Ocean"));
    await user.type(within(row("Blue Ocean")).getByLabelText("Website for Blue Ocean"), "www.blueocean.example/de");
    await user.click(within(row("Blue Ocean")).getByRole("button", { name: "Save website" }));
    await waitFor(() => expect(within(row("Blue Ocean")).getByText(/blueocean\.example · 1 contact/)).toBeTruthy());
    expect(await loadOverrides()).toEqual({ "name:blue ocean": "blueocean.example" });
    expect((within(row("Blue Ocean")).getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
  });

  it("marks a timed-out company Failed, keeps it ticked, and retries from the kept pages without a new Chrome prompt", async () => {
    await saveGeminiKey("AIzaTestKey123");
    useFakeGemini([TIMEOUT, TIMEOUT]);
    const user = userEvent.setup();
    render(<ResearchApp />);
    await user.click(await screen.findByRole("button", { name: "Research 2 companies" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "0 companies researched, 1 held for you to check, 1 failed and stay ticked to try again. Gemini requests this run: 2 (1 batch, 1 with shorter text after a timeout). Model: gemini-9.1-flash. Times: 0 s (timed out); 0 s (timed out).",
    );
    await waitFor(() => expect(within(row("Acme Robotics")).getByText(/^Failed — try again · /)).toBeTruthy());
    expect((within(row("Acme Robotics")).getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
    await user.click(within(row("Acme Robotics")).getByText("Details"));
    expect(within(row("Acme Robotics")).getByText(/Research failed: Couldn't summarise: Google Gemini didn't answer in time/)).toBeTruthy();
    expect(within(row("Acme Robotics")).queryByText(/Nothing found/)).toBeNull();

    const g = useFakeGemini([
      geminiReply({
        companies: [
          {
            id: "acme.example",
            facts: [
              { kind: "product", text: "Builds warehouse robots.", quote: "Acme Robotics builds warehouse robots.", url: "https://acme.example/", basis: "stated" },
              { kind: "technology", text: "Its planner is written in Rust.", quote: "Our planner is written in Rust.", url: "https://acme.example/", basis: "stated" },
            ],
          },
        ],
      }),
    ]);
    const fetched = requested.length;
    await user.click(screen.getByRole("button", { name: "Research 1 company" }));
    expect((await screen.findByRole("status")).textContent).toBe("1 company researched. Gemini requests this run: 1 (1 batch). Model: gemini-9.1-flash. Times: 0 s.");
    // Pages from the first try were reused: no new Chrome prompt.
    expect(requested.length).toBe(fetched);
    expect(g.prompts).toHaveLength(1);
    expect(within(row("Acme Robotics")).getByText(/^Ready · /)).toBeTruthy();
  });

  it("shows no mismatch warning for a personal email with a website", async () => {
    await saveNewList({
      name: "Personal",
      fileName: "p.csv",
      rejected: 0,
      contacts: [contact("dee@gmail.com", { company: "Delta Freight", website: "https://www.delta.example/" })],
    });
    const user = userEvent.setup();
    render(<ResearchApp />);
    await screen.findByText("Delta Freight", { selector: "strong" });
    expect(within(row("Delta Freight")).getByText(/delta\.example · 1 contact/)).toBeTruthy();
    expect((within(row("Delta Freight")).getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
    await user.click(within(row("Delta Freight")).getByText("Details"));
    expect(within(row("Delta Freight")).queryByText(/different domains/)).toBeNull();
  });
});
