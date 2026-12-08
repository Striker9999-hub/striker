/**
 * The outside world for end-to-end tests (UX redesign §11.4), served
 * through Playwright routing so nothing leaves the machine:
 *
 * - the sender: the real Apps Script bundle (apps-script/dist/Code.js)
 *   running in the fake Google runtime the unit tests use
 *   (tests/gas/harness.ts), behind the web app URL. It speaks the real
 *   protocol, secret check included;
 * - company websites on reserved `.example` domains;
 * - fake AI providers (Gemini and Groq) that answer from the prompt the
 *   way a careful model would: facts quoted from the pages, one personal
 *   line linking a fact to an About you item, a subject.
 *
 * Every other request is aborted.
 */
import type { BrowserContext, Route } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { GasRuntime, TEST_WEBAPP_URL } from "../tests/gas/harness";


export class FakeSender {
  rt: GasRuntime;
  /** While true, the web app doesn't answer (a network failure). */
  offline = false;
  actions: string[] = [];

  constructor(allowlist: string[]) {
    const code = readFileSync(resolve("apps-script/dist/Code.js"), "utf8");
    // The Sheet's clock starts at the real time, so its dates match the extension's. Send now ignores the window.
    this.rt = new GasRuntime(code, { startMs: Date.now(), seed: 7 });
    this.rt.setUp();
    // Test mode stays on: only these addresses can receive mail.
    this.rt.setSetting("DEV_ALLOWLIST", allowlist.join(","));
  }

  get secret(): string {
    return this.rt.props.get("SECRET")!;
  }

  /** What the extension stores after connecting (utils/connection.ts). */
  storedConnection() {
    const at = new Date().toISOString();
    return { url: TEST_WEBAPP_URL, secret: this.secret, connectedAt: at, lastCheck: { at, ok: true } };
  }

  /** One scheduler tick, a minute later. */
  tick(): void {
    this.rt.now += 60_000;
    this.rt.call("strikerTick");
  }

  sent() {
    return this.rt.sent;
  }

  async handle(route: Route): Promise<void> {
    const req = route.request();
    if (this.offline) return route.abort("internetdisconnected");
    if (req.method() !== "POST") return route.fulfill({ status: 200, body: "" });
    const body = req.postData() ?? "";
    try {
      this.actions.push(String((JSON.parse(body) as { action?: unknown }).action));
    } catch {
      /* the sender answers malformed requests itself */
    }
    const out = this.rt.doPost(body) as { response?: unknown; threw?: string };
    if (!("response" in out)) return route.fulfill({ status: 500, body: out.threw ?? "error" });
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(out.response) });
  }
}

/** Company websites: URL → HTML. Anything else on `.example` is a 404. */
export type Sites = Record<string, string>;

export function page(title: string, ...paragraphs: string[]): string {
  return `<!doctype html><html><head><title>${title}</title></head><body><main>${paragraphs.map((p) => `<p>${p}</p>`).join("")}</main></body></html>`;
}

// ---------------------------------------------------------------------------
// Fake AI

interface AiCall {
  system: string;
  prompt: string;
}

const sentenceCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Research: up to two facts per company, each quoting one sentence of a page word for word. */
function researchAnswer(prompt: string) {
  const companies = [...prompt.matchAll(/<<<PAGES id="([^"]+)" company="[^"]*"\n([\s\S]*?)\nPAGES>>>/g)].map(([, id, text]) => {
    const facts: object[] = [];
    let url = "";
    for (const line of text!.split("\n")) {
      const p = /^--- Page: (\S+)/.exec(line);
      if (p) {
        url = p[1]!;
        continue;
      }
      for (const sentence of line.match(/[^.!?]+[.!?]/g) ?? []) {
        const s = sentence.trim();
        if (facts.length < 2 && /\b(Kafka|Kubernetes|Go|API|Rust|Postgres)\b/.test(s)) facts.push({ kind: "technology", text: s, quote: s, url, basis: "stated" });
      }
    }
    return { id, facts };
  });
  return { companies };
}

/**
 * The personal line: the company's first fact, linked to the About you item
 * that shares a technology with it ("none" when nothing fits), and a subject.
 */
function linesAnswer(prompt: string) {
  const about = [...prompt.matchAll(/^\[(a\d+)\] (?:[^:\n]+: )?(.+)$/gm)].map(([, id, text]) => ({ id: id!, text: text! }));
  const companies = new Map(
    [...prompt.matchAll(/<<<COMPANY id="(C\d+)" name="([^"]*)"\n([\s\S]*?)\nCOMPANY>>>/g)].map(([, id, name, body]) => {
      const fact = /^\[(C\d+f\d+)\] \([^)]*\) (.+)$/m.exec(body!);
      return [id!, { name: name!, fact: fact ? { id: fact[1]!, text: fact[2]! } : null }];
    }),
  );
  const lines = [...prompt.matchAll(/^(\S+) at (C\d+); job title/gm)].flatMap(([, contactId, companyId]) => {
    const c = companies.get(companyId!);
    if (!c?.fact) return [];
    const words = c.fact.text.match(/\b[A-Z][A-Za-z]+\b/g) ?? [];
    const link = about.find((a) => words.some((w) => w !== c.name && a.text.includes(w)));
    const tech = words.find((w) => w !== c.name && link?.text.includes(w)) ?? words.find((w) => w !== c.name) ?? "your platform";
    const fact = c.fact.text.replace(/\.$/, "");
    const line = link ? `${fact}, and I ${link.text.charAt(0).toLowerCase()}${link.text.slice(1).replace(/\.$/, "")}.` : `${fact}.`;
    return [{ contact_id: contactId, line, fact_id: c.fact.id, profile_id: link?.id ?? "none", subject: sentenceCase(`${tech} work at ${c.name}`) }];
  });
  return { lines };
}

function answerFor(call: AiCall, schema: unknown): unknown {
  const props = (schema as { properties?: Record<string, unknown> } | undefined)?.properties ?? {};
  if ("companies" in props) return researchAnswer(call.prompt);
  if ("lines" in props) return linesAnswer(call.prompt);
  return {};
}

export class FakeAi {
  /** Gemini answers every request with its daily limit used up. */
  geminiQuota = false;
  calls: { provider: "gemini" | "groq"; kind: string }[] = [];

  private record(provider: "gemini" | "groq", schema: unknown) {
    const props = (schema as { properties?: Record<string, unknown> } | undefined)?.properties ?? {};
    this.calls.push({ provider, kind: "companies" in props ? "research" : "lines" in props ? "lines" : "other" });
  }

  async gemini(route: Route): Promise<void> {
    const url = route.request().url();
    if (route.request().method() === "GET") {
      return route.fulfill({ json: { models: [{ name: "models/gemini-9.1-flash", supportedGenerationMethods: ["generateContent"] }] } });
    }
    const body = JSON.parse(route.request().postData() ?? "{}") as {
      contents?: { parts?: { text?: string }[] }[];
      systemInstruction?: { parts?: { text?: string }[] };
      generationConfig?: { responseSchema?: unknown };
    };
    const schema = body.generationConfig?.responseSchema;
    this.record("gemini", schema);
    if (this.geminiQuota) {
      return route.fulfill({
        status: 429,
        json: { error: { code: 429, status: "RESOURCE_EXHAUSTED", details: [{ violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] }] } },
      });
    }
    void url;
    const call = { system: body.systemInstruction?.parts?.[0]?.text ?? "", prompt: body.contents?.[0]?.parts?.[0]?.text ?? "" };
    return route.fulfill({ json: { candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(answerFor(call, schema)) }] } }] } });
  }

  /** Groq speaks the OpenAI chat format; the JSON schema rides in response_format. */
  async groq(route: Route): Promise<void> {
    const req = route.request();
    if (req.method() === "GET") return route.fulfill({ json: { data: [{ id: "llama-9.1-70b-versatile", object: "model" }] } });
    const body = JSON.parse(req.postData() ?? "{}") as {
      messages?: { role: string; content: string }[];
      response_format?: { json_schema?: { schema?: unknown } };
    };
    const schema = body.response_format?.json_schema?.schema;
    this.record("groq", schema);
    const system = body.messages?.find((m) => m.role === "system")?.content ?? "";
    const prompt = body.messages?.find((m) => m.role === "user")?.content ?? "";
    // Its schema is JSON Schema (lowercase types); the properties are the same.
    const content = JSON.stringify(answerFor({ system, prompt }, schema ?? guessSchema(system)));
    return route.fulfill({ json: { choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content } }], usage: { prompt_tokens: 1, completion_tokens: 1 } } });
  }
}

/** Without a schema in the request, tell research from lines by the instructions. */
function guessSchema(system: string): unknown {
  if (system.includes("summarise public company web pages")) return { properties: { companies: {} } };
  if (system.includes("personal sentence")) return { properties: { lines: {} } };
  return {};
}

// ---------------------------------------------------------------------------

export interface World {
  sender: FakeSender;
  ai: FakeAi;
  sites: Sites;
  /** Sites that should fail like a network error. */
  down: Set<string>;
}

/** Installs the routes on a browser context. */
export async function installWorld(context: BrowserContext, world: World): Promise<void> {
  await context.route("**/*", async (route) => {
    const url = route.request().url();
    if (url.startsWith("chrome-extension://") || url.startsWith("data:") || url.startsWith("blob:")) return route.continue();
    if (url.startsWith(TEST_WEBAPP_URL)) return world.sender.handle(route);
    if (url.startsWith("https://generativelanguage.googleapis.com/")) return world.ai.gemini(route);
    if (url.startsWith("https://api.groq.com/")) return world.ai.groq(route);
    const host = new URL(url).hostname;
    if (host.endsWith(".example")) {
      if (world.down.has(host)) return route.abort("connectionrefused");
      const html = world.sites[url];
      return html === undefined
        ? route.fulfill({ status: 404, contentType: "text/html", body: "<html><body>Not found</body></html>" })
        : route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html });
    }
    return route.abort("blockedbyclient");
  });
}
