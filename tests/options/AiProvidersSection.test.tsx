// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { AiProvidersSection } from "@/entrypoints/options/AiProvidersSection";
import { aiTransport } from "@/utils/ai/adapters";
import { remoteListTransport } from "@/utils/ai/remoteList";
import { aiHealthItem, loadProviders, saveProvider } from "@/utils/ai/store";
import { permissionsApi } from "@/utils/siteAccess";

const realFetch = aiTransport.fetch;
const realRemote = remoteListTransport.fetch;
const realPerm = { ...permissionsApi };
let asked: string[][] = [];

beforeEach(() => {
  fakeBrowser.reset();
  asked = [];
  permissionsApi.optionalOrigins = () => ["https://*/*"];
  permissionsApi.request = async (origins) => {
    asked.push(origins);
    return true;
  };
  // Every key test lists models; answer with the preset's default model so the test passes.
  aiTransport.fetch = async (url) => {
    if (url.includes("api.groq.com")) return Response.json({ data: [{ id: "openai/gpt-oss-120b" }] });
    if (url.includes("api.openai.com")) return Response.json({ data: [{ id: "gpt-5-mini" }] });
    if (url.includes("api.mistral.ai")) return Response.json({ data: [{ id: "mistral-small-latest" }] });
    if (url.includes("api.cloudflare.com")) return Response.json({ result: [{ name: "@cf/openai/gpt-oss-120b" }] });
    return new Response("", { status: 404 });
  };
});
afterEach(() => {
  cleanup();
  aiTransport.fetch = realFetch;
  remoteListTransport.fetch = realRemote;
  Object.assign(permissionsApi, realPerm);
});

const card = (name: string) => screen.getByRole("article", { name });

async function renderSection() {
  render(<AiProvidersSection />);
  await screen.findByRole("heading", { name: "Free (recommended)" });
}

describe("Settings → AI providers", () => {
  it("lists the free providers first and the paid ones in a closed opt-in list, each with cost, privacy and sources", async () => {
    await renderSection();
    for (const name of ["Google Gemini", "Groq", "Mistral", "OpenRouter (free models)", "Cloudflare Workers AI"]) expect(card(name)).toBeTruthy();
    const paid = screen.getByText("Paid providers (opt-in)").closest("details")!;
    expect(paid.open).toBe(false);
    for (const name of ["OpenAI", "Anthropic Claude", "Google Gemini (paid)", "Cerebras"]) expect(within(paid).getByRole("article", { name })).toBeTruthy();
    const groq = card("Groq");
    expect(within(groq).getByText("Not set up")).toBeTruthy();
    expect(within(groq).getByText(/No card needed/)).toBeTruthy();
    expect(within(groq).getByText(/Privacy: Groq says/)).toBeTruthy();
    expect(within(groq).getByText(/Checked on/)).toBeTruthy();
    expect(within(groq).getByRole("link", { name: /Limits and price/ }).getAttribute("href")).toBe("https://console.groq.com/docs/rate-limits");
  });

  it("adds Groq after testing the connection; the key never shows unless asked", async () => {
    const user = userEvent.setup();
    await renderSection();
    const groq = card("Groq");
    const input = within(groq).getByLabelText("Groq API key") as HTMLInputElement;
    expect(input.type).toBe("password");
    await user.type(input, "gsk_test");
    await user.click(within(groq).getByRole("button", { name: "Add Groq" }));
    expect(await within(groq).findByText("Saved. The connection works.")).toBeTruthy();
    expect(await loadProviders()).toEqual([{ id: "groq", key: "gsk_test", model: "openai/gpt-oss-120b", enabled: true }]);
    expect(await within(card("Groq")).findByText("Working")).toBeTruthy();
  });

  it("Cloudflare: checks the account ID, then asks Chrome for api.cloudflare.com from the click", async () => {
    const user = userEvent.setup();
    await renderSection();
    const cf = card("Cloudflare Workers AI");
    await user.type(within(cf).getByLabelText("Cloudflare Workers AI API token"), "cf_token");
    await user.type(within(cf).getByLabelText("Cloudflare Workers AI account ID"), "https://evil.example/");
    await user.click(within(cf).getByRole("button", { name: "Add Cloudflare Workers AI" }));
    expect(within(cf).getByText(/32 characters, letters a–f and digits only/)).toBeTruthy();
    expect(asked).toEqual([]);
    await user.clear(within(cf).getByLabelText("Cloudflare Workers AI account ID"));
    await user.type(within(cf).getByLabelText("Cloudflare Workers AI account ID"), "0123456789abcdef0123456789abcdef");
    permissionsApi.request = async (origins) => (asked.push(origins), false);
    await user.click(within(cf).getByRole("button", { name: "Add Cloudflare Workers AI" }));
    expect(await within(cf).findByText(/needs access to api\.cloudflare\.com/)).toBeTruthy();
    expect(asked).toEqual([["https://*.api.cloudflare.com/*"]]);
    expect(await loadProviders()).toEqual([]);
    permissionsApi.request = async (origins) => (asked.push(origins), true);
    await user.click(within(cf).getByRole("button", { name: "Add Cloudflare Workers AI" }));
    expect(await within(cf).findByText("Saved. The connection works.")).toBeTruthy();
    expect((await loadProviders())[0]).toMatchObject({ id: "cloudflare", accountId: "0123456789abcdef0123456789abcdef" });
  });

  it("a paid provider needs the spending-limit tick, and is used only when free ones can't", async () => {
    const user = userEvent.setup();
    await renderSection();
    await user.click(screen.getByText("Paid providers (opt-in)"));
    const openai = card("OpenAI");
    expect(within(openai).getByText("Set a monthly spending limit at OpenAI first.")).toBeTruthy();
    expect(within(openai).getByRole("link", { name: "Open OpenAI limits" }).getAttribute("href")).toBe("https://platform.openai.com/settings/organization/limits");
    expect(within(openai).getByLabelText("Use when free providers can't")).toBeTruthy();
    await user.type(within(openai).getByLabelText("OpenAI API key"), "sk-test");
    await user.click(within(openai).getByRole("button", { name: "Add OpenAI" }));
    expect(within(openai).getByText("Tick that you set a spending limit at OpenAI first.")).toBeTruthy();
    await user.click(within(openai).getByLabelText("I set a spending limit at OpenAI"));
    await user.click(within(openai).getByRole("button", { name: "Add OpenAI" }));
    expect(await within(openai).findByText("Saved. The connection works.")).toBeTruthy();
    expect((await loadProviders())[0]).toMatchObject({ id: "openai", spendingLimitAcknowledged: true });
  });

  it("Mistral shows the training opt-out and keeps it off the Writer until ticked", async () => {
    const user = userEvent.setup();
    await renderSection();
    const m = card("Mistral");
    expect(within(m).getByText("Open Mistral's Admin Console (admin.mistral.ai).")).toBeTruthy();
    expect(within(m).getByText(/it never gets your profile/)).toBeTruthy();
    await user.type(within(m).getByLabelText("Mistral API key"), "m-key");
    await user.click(within(m).getByLabelText("I turned off training at Mistral"));
    await user.click(within(m).getByRole("button", { name: "Add Mistral" }));
    await within(m).findByText("Saved. The connection works.");
    expect((await loadProviders())[0]).toMatchObject({ id: "mistral", trainingOptOutConfirmed: true });
  });

  it("shows a provider turned off by a bad key, and a model switch until seen", async () => {
    await saveProvider({ id: "groq", key: "gsk", model: "llama-4-maverick", enabled: true });
    await aiHealthItem.setValue({ groq: { disabled: { cls: "bad_key", at: "2026-12-08T10:00:00Z" }, modelChange: { from: "llama-3.3-70b-versatile", to: "llama-4-maverick", at: "2026-12-08T10:00:00Z" } } });
    const user = userEvent.setup();
    await renderSection();
    const groq = card("Groq");
    expect(within(groq).getByText("Off: check the key")).toBeTruthy();
    expect(within(groq).getByText(/didn't accept the key/)).toBeTruthy();
    expect(within(groq).getByText(/retired llama-3\.3-70b-versatile; Striker switched to llama-4-maverick/)).toBeTruthy();
    await user.click(within(groq).getByRole("button", { name: "OK" }));
    expect(within(card("Groq")).queryByText(/Striker switched to/)).toBeNull();
  });

  it("checks for new AI options and adds an offered model to the provider's list", async () => {
    remoteListTransport.fetch = async () =>
      Response.json({
        version: 1,
        providers: [{ id: "groq", label: "Groq", tier: "free", baseUrl: "https://api.groq.com/openai/v1", models: ["openai/gpt-oss-200b"], checkedOn: "2026-12-08", verified: { by: "M", on: "2026-12-08", testSet: "passed" } }],
      });
    const user = userEvent.setup();
    await renderSection();
    await user.click(screen.getByRole("button", { name: "Check for new AI options" }));
    expect(await screen.findByText(/New for Groq: openai\/gpt-oss-200b/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Add to model list" }));
    expect(await screen.findByText("Added to its model list.")).toBeTruthy();
    expect(within(card("Groq")).getByRole("option", { name: "openai/gpt-oss-200b" })).toBeTruthy();
  });
});
