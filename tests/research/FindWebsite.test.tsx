// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { ResearchApp } from "@/entrypoints/research/ResearchApp";
import { FindWebsiteSection } from "@/entrypoints/options/OptionsApp";
import { saveNewList } from "@/utils/contacts";
import type { ValidContact } from "@/utils/contactRules";
import { loadOverrides, loadResearch } from "@/utils/researchStore";
import { summaryTransport } from "@/utils/researchSummary";
import { saveGeminiKey } from "@/utils/settings";
import { permissionsApi } from "@/utils/siteAccess";
import { siteTransport } from "@/utils/siteReader";
import { loadFinds, useExactMatchesItem } from "@/utils/websiteFinder";
import { geminiReply, restoreGemini, useFakeGemini } from "../helpers/fakeGemini";
import { fakeSiteFetch } from "../helpers/fakeSite";

const origSite = { ...siteTransport };
const origSummary = { ...summaryTransport };
const origPerm = { ...permissionsApi };
let requested: string[][];
let granted: Set<string>;

const contact = (email: string, over: Partial<ValidContact> = {}): ValidContact & { row: number } => ({ email, emailRaw: email, warnings: [], info: [], row: 2, ...over });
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
    "https://tailscale.com/": { body: page("Tailscale", "<p>Tailscale connects your devices with a secure private network.</p><p>Tailscale is built on WireGuard and written in Go.</p>") },
  }).fetch;
  summaryTransport.sleep = async () => undefined;
  summaryTransport.lastAt = 0;
  await saveNewList({
    name: "Leads",
    fileName: "leads.csv",
    rejected: 0,
    contacts: [
      contact("avery@gmail.com", { company: "Tailscale", location: "London, UK" }),
      contact("bo@gmail.com", { company: "Zetaqux" }),
      contact("cy@gmail.com", { company: "Linear" }),
    ],
  });
});
afterEach(() => {
  cleanup();
  Object.assign(siteTransport, origSite);
  Object.assign(summaryTransport, origSummary);
  Object.assign(permissionsApi, origPerm);
  restoreGemini();
});

const row = (name: string) => within(screen.getByRole("region", { name: "Companies" })).getByText(name, { selector: "strong" }).closest("li")!;

describe("Research page: finding websites (M5.1)", () => {
  it("looks for websites without a Gemini key, lists the exact match, and Confirm all saves it", async () => {
    const user = userEvent.setup();
    render(<ResearchApp />);
    await screen.findByText("Tailscale", { selector: "strong" });
    expect(within(row("Tailscale")).getByText("No website · Striker will look for it")).toBeTruthy();
    expect((within(row("Tailscale")).getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
    expect(within(row("Linear")).getByText("Common name · template")).toBeTruthy();
    expect((within(row("Linear")).getByRole("checkbox") as HTMLInputElement).disabled).toBe(true);

    await user.click(screen.getByRole("button", { name: "Look for 2 websites" }));
    // One prompt, candidates only; the common name is never asked for (W8, W9).
    expect(requested).toHaveLength(1);
    expect(requested[0]).toContain("https://*.tailscale.com/*");
    expect(requested[0]).toContain("https://*.tailscale.co.uk/*");
    expect(requested[0]).toContain("https://*.zetaqux.io/*");
    expect(requested[0]!.some((o) => o.includes("linear"))).toBe(false);
    expect((await screen.findByRole("status")).textContent).toBe("Websites: 1 website found for you to confirm, 1 company without a clear match get your template.");
    expect(granted.size).toBe(0);

    const found = screen.getByRole("region", { name: "Found websites" });
    expect(found.textContent).toContain("tailscale.com");
    expect(found.textContent).toContain('homepage shows "Tailscale"');
    expect(within(row("Zetaqux")).getByText("No website found · template")).toBeTruthy();
    expect(within(row("Tailscale")).getByText("Found tailscale.com · confirm above")).toBeTruthy();
    // Not used until confirmed.
    expect(await loadOverrides()).toEqual({});

    await user.click(within(found).getByRole("button", { name: "Confirm all" }));
    expect((await screen.findByRole("status")).textContent).toBe("1 website saved. Add your Gemini API key in Settings, then research them.");
    expect(await loadOverrides()).toEqual({ "name:tailscale": "tailscale.com" });
    await waitFor(() => expect(screen.queryByRole("region", { name: "Found websites" })).toBeNull());
    expect(within(row("Tailscale")).getByText(/tailscale\.com · 1 contact/)).toBeTruthy();
  });

  it("an unticked row gets the template and isn't used", async () => {
    const user = userEvent.setup();
    render(<ResearchApp />);
    await user.click(await screen.findByRole("button", { name: "Look for 2 websites" }));
    const found = await screen.findByRole("region", { name: "Found websites" });
    await user.click(within(found).getByRole("checkbox"));
    await user.click(within(found).getByRole("button", { name: "Confirm all (0 of 1)" }));
    expect((await screen.findByRole("status")).textContent).toBe("1 company will get your template.");
    expect(await loadOverrides()).toEqual({});
    expect((await loadFinds())["name:tailscale"]!.dismissed).toBe(true);
    await waitFor(() => expect(within(row("Tailscale")).getByText("Not used (unticked) · template")).toBeTruthy());
  });

  it("with the setting on, an exact match is used and researched in the same run, with one prompt", async () => {
    await saveGeminiKey("AIzaTestKey123");
    await useExactMatchesItem.setValue(true);
    const g = useFakeGemini([
      geminiReply({
        companies: [
          {
            id: "tailscale.com",
            facts: [
              { kind: "product", text: "Connects devices with a private network.", quote: "Tailscale connects your devices with a secure private network.", url: "https://tailscale.com/", basis: "stated" },
              { kind: "technology", text: "Built on WireGuard, written in Go.", quote: "Tailscale is built on WireGuard and written in Go.", url: "https://tailscale.com/", basis: "stated" },
            ],
          },
        ],
      }),
    ]);
    const user = userEvent.setup();
    render(<ResearchApp />);
    expect(await screen.findByText(/Exact matches are used and researched without asking/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Look for 2 websites" }));
    expect((await screen.findByRole("status")).textContent).toMatch(/^Websites: 1 website found and used, 1 company without a clear match get your template\. 1 company researched\./);
    expect(requested).toHaveLength(1);
    expect(g.prompts).toHaveLength(1);
    expect(await loadOverrides()).toEqual({ "name:tailscale": "tailscale.com" });
    expect((await loadResearch("name:tailscale"))!.status).toBe("ready");
    expect(screen.queryByRole("region", { name: "Found websites" })).toBeNull();
    expect(granted.size).toBe(0);
  });
});

describe("Settings: Use exact matches without asking (W3)", () => {
  it("is off by default and saves the choice", async () => {
    const user = userEvent.setup();
    render(<FindWebsiteSection />);
    const box = (await screen.findByRole("checkbox", { name: "Use exact matches without asking" })) as HTMLInputElement;
    expect(box.checked).toBe(false);
    await user.click(box);
    expect(await useExactMatchesItem.getValue()).toBe(true);
    expect(screen.getByRole("status").textContent).toBe("Exact matches will be used without asking.");
  });
});
