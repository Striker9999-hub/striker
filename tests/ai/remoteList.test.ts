import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { addOfferedModels, bundledList, checkForNewOptions, offersFrom, remoteListTransport, REMOTE_LIST_URL, validateRemoteList, type RemoteEntry } from "@/utils/ai/remoteList";

const FILE = resolve(__dirname, "../../docs/guide/ai-providers.json");
const realFetch = remoteListTransport.fetch;
beforeEach(() => fakeBrowser.reset());
afterEach(() => (remoteListTransport.fetch = realFetch));

const entry = (over: Partial<RemoteEntry> & Record<string, unknown> = {}) => ({
  id: "groq",
  label: "Groq",
  tier: "free",
  baseUrl: "https://api.groq.com/openai/v1",
  models: ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.6-27b"],
  checkedOn: "2026-12-08",
  verified: { by: "Maintainer", on: "2026-12-08", testSet: "passed" },
  ...over,
});
const list = (...providers: unknown[]) => ({ version: 1, providers });

describe("the published list", () => {
  it("docs/guide/ai-providers.json is the bundled list (regenerate: UPDATE_AI_LIST=1 npx vitest run tests/ai/remoteList.test.ts)", () => {
    const want = `${JSON.stringify(bundledList(), null, 2)}\n`;
    if (process.env.UPDATE_AI_LIST) writeFileSync(FILE, want);
    expect(readFileSync(FILE, "utf8")).toBe(want);
  });
  it("validates as-is", () => {
    const { entries, rejected } = validateRemoteList(bundledList());
    expect(rejected).toBe(0);
    expect(entries.length).toBe(bundledList().providers.length);
    expect(offersFrom(entries)).toEqual([]);
  });
});

describe("validateRemoteList: data only, verified only, allowed hosts only", () => {
  it("rejects entries that aren't verified, point elsewhere, or are malformed", () => {
    const bad = [
      entry({ verified: undefined }),
      entry({ verified: { by: "x", on: "2026-12-08", testSet: "failed" } }),
      entry({ baseUrl: "https://evil.example/v1" }),
      entry({ baseUrl: "http://api.groq.com/openai/v1" }),
      entry({ id: "Bad Id!" }),
      entry({ models: ["<script>"] }),
      entry({ models: "openai/gpt-oss-120b" as unknown as string[] }),
      entry({ checkedOn: "yesterday" }),
      entry({ label: "" }),
      "not an object",
    ];
    expect(validateRemoteList(list(...bad))).toEqual({ entries: [], rejected: bad.length });
    expect(validateRemoteList({ version: 2, providers: [entry()] }).entries).toEqual([]);
    expect(validateRemoteList("<html>").entries).toEqual([]);
  });
});

describe("offersFrom", () => {
  it("offers new models for known providers, new providers as 'with an update', newer details", () => {
    const { entries } = validateRemoteList(
      list(
        entry({ models: ["openai/gpt-oss-120b", "openai/gpt-oss-200b"], checkedOn: "2027-01-10" }),
        entry({ id: "newlab", label: "New Lab", baseUrl: "https://api.groq.com/openai/v1" }),
        entry({ id: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", models: ["google/gemma-4-31b-it:free", "meta-llama/llama-5:free", "x-ai/grok:free", "google/gemini-9-pro"] }),
      ),
    );
    expect(offersFrom(entries)).toEqual([
      { kind: "models", id: "groq", label: "Groq", models: ["openai/gpt-oss-200b"] },
      { kind: "details", id: "groq", label: "Groq", checkedOn: "2027-01-10" },
      { kind: "provider", label: "New Lab", tier: "free" },
      { kind: "models", id: "openrouter", label: "OpenRouter (free models)", models: ["meta-llama/llama-5:free"] },
    ]);
    expect(offersFrom(entries, { groq: ["openai/gpt-oss-200b"] }).filter((o) => o.kind === "models" && o.id === "groq")).toEqual([]);
  });
  it("never moves a known provider to another allowed host", () => {
    const { entries } = validateRemoteList(list(entry({ baseUrl: "https://api.mistral.ai/v1", models: ["sneaky"] })));
    expect(offersFrom(entries)).toEqual([]);
  });
});

describe("checkForNewOptions", () => {
  it("fetches the fixed URL without credentials and reports offers, minus models already added", async () => {
    const urls: string[] = [];
    remoteListTransport.fetch = async (url, init) => {
      urls.push(url);
      expect(init?.credentials).toBe("omit");
      return Response.json(list(entry({ models: ["openai/gpt-oss-200b"] })));
    };
    expect(await checkForNewOptions()).toEqual({ ok: true, rejected: 0, offers: [{ kind: "models", id: "groq", label: "Groq", models: ["openai/gpt-oss-200b"] }] });
    expect(urls).toEqual([REMOTE_LIST_URL]);
    await addOfferedModels("groq", ["openai/gpt-oss-200b"]);
    expect(await checkForNewOptions()).toEqual({ ok: true, rejected: 0, offers: [] });
  });
  it("falls back to the built-in list when the site is down or the data is bad", async () => {
    remoteListTransport.fetch = async () => new Response("", { status: 404 });
    expect(await checkForNewOptions()).toMatchObject({ ok: false, message: expect.stringContaining("built-in list") });
    remoteListTransport.fetch = async () => new Response("<html>");
    expect(await checkForNewOptions()).toMatchObject({ ok: false });
    remoteListTransport.fetch = async () => {
      throw new TypeError("offline");
    };
    expect(await checkForNewOptions()).toMatchObject({ ok: false, message: expect.stringContaining("connection") });
  });
});
