// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { ResearchApp } from "@/entrypoints/research/ResearchApp";
import { saveNewList } from "@/utils/contacts";
import { saveNothing } from "@/utils/researchStore";
import { summaryTransport } from "@/utils/researchSummary";
import { saveGeminiKey } from "@/utils/settings";
import { permissionsApi } from "@/utils/siteAccess";
import { siteTransport } from "@/utils/siteReader";
import { geminiReply, restoreGemini, TIMEOUT, useFakeGemini } from "../helpers/fakeGemini";
import { fakeSiteFetch } from "../helpers/fakeSite";

const page = (t: string, b: string) => `<html><head><title>${t}</title></head><body><main>${b}</main></body></html>`;
beforeEach(async () => {
  fakeBrowser.reset();
  const granted = new Set<string>();
  permissionsApi.optionalOrigins = () => ["https://*/*"];
  let t = 0;
  permissionsApi.now = () => (t += 1000);
  permissionsApi.request = async (o) => (o.forEach((x) => granted.add(x)), true);
  permissionsApi.contains = async (o) => o.every((x) => granted.has(x));
  permissionsApi.remove = async (o) => (o.forEach((x) => granted.delete(x)), true);
  siteTransport.sleep = async () => undefined;
  siteTransport.fetch = fakeSiteFetch({
    "https://one.example/": { body: page("One", "<p>One builds warehouse robots for large retailers across the whole of Europe and Asia.</p><p>Our planner is written in Rust and runs on Kubernetes clusters in three regions.</p>") },
    "https://two.example/": { body: page("Two", "<p>Two builds parcel lockers for apartment buildings in many large cities worldwide.</p><p>Our firmware is written in C and our backend in Go with PostgreSQL storage.</p>") },
  }).fetch;
  summaryTransport.sleep = async () => undefined;
  summaryTransport.lastAt = 0;
  const c = (email: string, company: string) => ({ email, emailRaw: email, warnings: [], info: [], row: 2, company });
  await saveNewList({ name: "L", fileName: "l.csv", rejected: 0, contacts: [c("a@one.example", "One"), c("b@two.example", "Two")] });
  for (const k of ["one.example", "two.example"]) await saveNothing({ key: k, domain: k, name: k, note: "Couldn't summarise: old", researchedAt: new Date().toISOString() });
  await saveGeminiKey("AIzaTestKey123");
});
afterEach(() => { cleanup(); restoreGemini(); });
const row = (n: string) => screen.getByText(n, { selector: "strong" }).closest("li")!;

it("ticks a failed company after a run, even when the user had ticked it by hand", async () => {
  const fact = (id: string) => ({ kind: "product", text: "Builds warehouse robots.", quote: "builds warehouse robots", url: `https://${id}/`, basis: "stated" });
  useFakeGemini([TIMEOUT, geminiReply({ companies: [{ id: "one.example", facts: [fact("one.example")] }] }), TIMEOUT, TIMEOUT]);
  const user = userEvent.setup();
  render(<ResearchApp />);
  await screen.findByText("One", { selector: "strong" });
  await user.click(within(row("One")).getByRole("checkbox"));
  await user.click(within(row("Two")).getByRole("checkbox"));
  await user.click(screen.getByRole("button", { name: "Research 2 companies" }));
  await screen.findByRole("alert");
  await waitFor(() => expect(within(row("Two")).getByText(/^Failed — try again/)).toBeTruthy());
  expect((within(row("Two")).getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
});
