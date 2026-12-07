/**
 * Reads a company's public pages (M5 design §4, FR09, FR12, NFR15).
 *
 * - Pages are chosen here, from link text and paths: never by Gemini, never
 *   from instructions in a page.
 * - https HTML only, 2 MB and 15 s per page, redirects only within the
 *   company's domain, robots.txt respected, one page at a time per site.
 * - HTML is parsed with DOMParser (scripts never run, nothing is inserted
 *   into a Striker page), after renaming inline handlers. Hidden elements are
 *   removed before text is taken, so hidden text can't carry instructions.
 * - Nothing here is stored or logged; callers discard the text after use.
 */
import { isJobBoard, onDomain } from "./researchDomains";

export const READ_LIMITS = {
  /** Pages besides the homepage. */
  extraPages: 5,
  perKind: 2,
  maxBytes: 2 * 1024 * 1024,
  maxRobotsBytes: 256 * 1024,
  /** Characters of one company's pages sent to Gemini. */
  maxCompanyChars: 12_000,
} as const;

/** Swappable in tests. */
export const siteTransport = {
  fetch: (input: string, init?: RequestInit): Promise<Response> => globalThis.fetch(input, init),
  sleep: (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms)),
  timeoutMs: 15_000,
  pauseMs: 1_000,
};

export type PageKind = "home" | "about" | "product" | "careers" | "blog";

export type FetchFailure = "not_https" | "off_site" | "unreachable" | "timeout" | "http" | "not_html" | "too_large" | "robots";

export const FETCH_MESSAGES: Record<FetchFailure, string> = {
  not_https: "Not a secure (https) address.",
  off_site: "It redirects to a different website.",
  unreachable: "Couldn't reach the site.",
  timeout: "The site didn't answer within 15 seconds.",
  http: "The site answered with an error.",
  not_html: "Not a web page (for example a PDF).",
  too_large: "The page is larger than 2 MB.",
  robots: "The site's robots.txt asks automated readers not to read this page.",
};

type Fetched = { ok: true; url: string; html: string } | { ok: false; kind: FetchFailure; url?: string; status?: number };

// ---------------------------------------------------------------------------
// robots.txt

export interface RobotsRules {
  allow: string[];
  disallow: string[];
}

/** Rules that apply to every reader ("User-agent: *"). */
export function parseRobots(text: string): RobotsRules {
  const rules: RobotsRules = { allow: [], disallow: [] };
  let agents: string[] = [];
  let inRules = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const field = m[1]!.toLowerCase();
    const value = m[2]!.trim();
    if (field === "user-agent") {
      if (inRules) agents = [];
      inRules = false;
      agents.push(value.toLowerCase());
    } else if (field === "allow" || field === "disallow") {
      inRules = true;
      if (!agents.includes("*") || !value) continue;
      rules[field].push(value);
    }
  }
  return rules;
}

function robotsPattern(rule: string): RegExp {
  const anchored = rule.endsWith("$");
  const body = (anchored ? rule.slice(0, -1) : rule)
    .split("*")
    .map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${body}${anchored ? "$" : ""}`);
}

/** Longest matching rule wins; Allow wins a tie (RFC 9309). */
export function robotsAllows(rules: RobotsRules, pathAndQuery: string): boolean {
  let best = { len: -1, allow: true };
  for (const [list, allow] of [
    [rules.disallow, false],
    [rules.allow, true],
  ] as const) {
    for (const r of list) {
      if (!robotsPattern(r).test(pathAndQuery)) continue;
      if (r.length > best.len || (r.length === best.len && allow)) best = { len: r.length, allow };
    }
  }
  return best.allow;
}

// ---------------------------------------------------------------------------
// Fetching

async function readCapped(res: Response, maxBytes: number): Promise<Uint8Array | null> {
  const length = Number(res.headers.get("content-length"));
  if (Number.isFinite(length) && length > maxBytes) return null;
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    return buf.byteLength > maxBytes ? null : buf;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

function decode(bytes: Uint8Array, contentType: string): string {
  const charset = /charset\s*=\s*"?([\w-]+)/i.exec(contentType)?.[1];
  try {
    return new TextDecoder(charset ?? "utf-8").decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

async function fetchCapped(url: string, domain: string, accept: string, maxBytes: number, wantHtml: boolean): Promise<Fetched> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { ok: false, kind: "not_https" };
  }
  if (u.protocol !== "https:") return { ok: false, kind: "not_https" };
  if (!onDomain(u.hostname, domain)) return { ok: false, kind: "off_site", url };
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, siteTransport.timeoutMs);
  try {
    const res = await siteTransport.fetch(u.href, { method: "GET", credentials: "omit", redirect: "follow", headers: { accept }, signal: controller.signal });
    const finalUrl = res.url || u.href;
    const final = new URL(finalUrl);
    if (final.protocol !== "https:") return { ok: false, kind: "not_https", url: finalUrl };
    if (!onDomain(final.hostname, domain)) return { ok: false, kind: "off_site", url: finalUrl };
    if (!res.ok) return { ok: false, kind: "http", status: res.status, url: finalUrl };
    const type = res.headers.get("content-type") ?? "";
    if (wantHtml && !/text\/html|application\/xhtml\+xml/i.test(type)) return { ok: false, kind: "not_html", url: finalUrl };
    const bytes = await readCapped(res, maxBytes);
    if (!bytes) return { ok: false, kind: "too_large", url: finalUrl };
    return { ok: true, url: finalUrl, html: decode(bytes, type) };
  } catch {
    return { ok: false, kind: timedOut ? "timeout" : "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}

export const fetchPage = (url: string, domain: string): Promise<Fetched> => fetchCapped(url, domain, "text/html,application/xhtml+xml", READ_LIMITS.maxBytes, true);

async function fetchRobots(origin: string, domain: string): Promise<RobotsRules> {
  const r = await fetchCapped(`${origin}/robots.txt`, domain, "text/plain", READ_LIMITS.maxRobotsBytes, false);
  // Missing or unreadable robots.txt: no rules (RFC 9309 §2.3.1.3 for 4xx).
  return r.ok ? parseRobots(r.html) : { allow: [], disallow: [] };
}

// ---------------------------------------------------------------------------
// HTML → text

export interface PageLink {
  url: string;
  text: string;
  /** Inside nav, header or footer. */
  inNav: boolean;
}

export interface ParsedPage {
  url: string;
  title: string;
  /** Names the page gives itself: og:site_name, application-name, JSON-LD organisation, title segments. */
  names: string[];
  text: string;
  links: PageLink[];
  /** YYYY-MM-DD, when the page states one. */
  publishedAt?: string;
}

const REMOVE = "script, style, noscript, template, iframe, frame, object, embed, svg, canvas, form, select, textarea, input, button, dialog, head";
const HIDDEN_STYLE = /display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?:px|em|rem|%)?\s*(?:;|$|!)|opacity\s*:\s*0(?:\.0*)?\s*(?:;|$|!)|(?:left|top|text-indent)\s*:\s*-\d{3,}px/i;
const HIDDEN_CLASS = /(?:^|\s)(?:sr-only|visually-hidden|screen-reader-text|hidden|d-none|invisible)(?:\s|$)/i;
/** "hidden md:block" is shown on larger screens (Tailwind): not hidden text. */
const RESPONSIVE_SHOW = /(?:^|\s)(?:sm|md|lg|xl|2xl):(?:block|flex|grid|inline|inline-block|inline-flex|table|contents)(?:\s|$)/;
const BANNER = /cookie|consent|gdpr/i;
const BLOCKS = new Set(["P", "DIV", "SECTION", "ARTICLE", "MAIN", "ASIDE", "HEADER", "FOOTER", "NAV", "LI", "UL", "OL", "TR", "TABLE", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "PRE", "DL", "DT", "DD", "FIGURE", "FIGCAPTION", "BR", "HR", "ADDRESS"]);

function isHidden(el: Element): boolean {
  if (el.hasAttribute("hidden") || el.getAttribute("aria-hidden") === "true") return true;
  const style = el.getAttribute("style");
  if (style && HIDDEN_STYLE.test(style)) return true;
  const cls = el.getAttribute("class");
  if (cls && HIDDEN_CLASS.test(cls) && !RESPONSIVE_SHOW.test(cls)) return true;
  const idClass = `${el.id} ${cls ?? ""}`;
  return BANNER.test(idClass) && el.tagName !== "BODY" && el.tagName !== "MAIN";
}

function textOf(root: Node): string {
  const out: string[] = [];
  const walk = (n: Node) => {
    if (n.nodeType === 3) {
      out.push(n.nodeValue ?? "");
      return;
    }
    if (n.nodeType !== 1) return;
    const el = n as Element;
    const block = BLOCKS.has(el.tagName);
    if (block) out.push("\n");
    if (el.tagName === "LI") out.push("• ");
    if (el.tagName === "IMG") {
      const alt = el.getAttribute("alt")?.trim();
      if (alt) out.push(` ${alt} `);
    }
    for (const child of Array.from(el.childNodes)) walk(child);
    if (block) out.push("\n");
    else if (el.tagName === "TD" || el.tagName === "TH") out.push(" ");
  };
  walk(root);
  const lines: string[] = [];
  for (const raw of out.join("").split("\n")) {
    const line = raw.replace(/[\s ]+/g, " ").trim();
    if (!line || line === "•" || lines.at(-1) === line) continue;
    lines.push(line);
  }
  return lines.join("\n");
}

function validDate(raw: string | null | undefined, now: Date): string | undefined {
  if (!raw) return undefined;
  const m = /(\d{4})-(\d{2})-(\d{2})/.exec(raw) ?? /(\d{4})(\d{2})(\d{2})/.exec(raw);
  if (!m) return undefined;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCMonth() !== mo - 1 || y < 1995) return undefined;
  if (date.getTime() > now.getTime() + 36 * 3600_000) return undefined;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

function jsonLdObjects(doc: Document): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const visit = (v: unknown, depth: number) => {
    if (depth > 6 || out.length > 200) return;
    if (Array.isArray(v)) v.forEach((x) => visit(x, depth + 1));
    else if (v && typeof v === "object") {
      out.push(v as Record<string, unknown>);
      const graph = (v as Record<string, unknown>)["@graph"];
      if (graph) visit(graph, depth + 1);
    }
  };
  for (const s of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) {
    try {
      visit(JSON.parse(s.textContent ?? ""), 0);
    } catch {
      // ignore broken JSON-LD
    }
  }
  return out;
}

const ORG_TYPES = /^(?:Organization|Corporation|LocalBusiness|Company|NGO|EducationalOrganization|WebSite|Brand)$/;

function pageDate(doc: Document, url: string, ld: Record<string, unknown>[], now: Date): string | undefined {
  const meta = (sel: string) => doc.querySelector(sel)?.getAttribute("content");
  const candidates = [
    meta('meta[property="article:published_time"]'),
    meta('meta[name="article:published_time"]'),
    meta('meta[itemprop="datePublished"]'),
    meta('meta[name="date"]'),
    meta('meta[name="DC.date.issued"]'),
    meta('meta[name="publish-date"]'),
    ...ld.map((o) => (typeof o.datePublished === "string" ? o.datePublished : null)),
    ...ld.map((o) => (typeof o.dateModified === "string" ? o.dateModified : null)),
    doc.querySelector("article time[datetime], main time[datetime], time[datetime]")?.getAttribute("datetime"),
  ];
  for (const c of candidates) {
    const d = validDate(c, now);
    if (d) return d;
  }
  const path = /\/((?:19|20)\d{2})[/-](\d{2})(?:[/-](\d{2}))?(?:\/|-|$)/.exec(new URL(url).pathname);
  if (path) return validDate(`${path[1]}-${path[2]}-${path[3] ?? "01"}`, now);
  return undefined;
}

const TAG = /<[a-zA-Z][^>]*>/g;
const HANDLER_ATTR = /([\s/"'])on([a-z]+)(?=\s*=)/gi;

/**
 * Renames inline event-handler attributes (onclick, onerror, …) inside
 * tags to data-striker-on… before parsing. Nothing in a DOMParser document
 * runs either way; but Chrome checks Striker's Content Security Policy for
 * every handler attribute it parses and reports each as a blocked inline
 * handler on the extension's Errors page. Text outside tags is unchanged.
 */
export function withoutInlineHandlers(html: string): string {
  return html.replace(TAG, (tag) => tag.replace(HANDLER_ATTR, "$1data-striker-on$2"));
}

/**
 * Parses one page into text and links. The HTML goes only into an inert
 * DOMParser document (no scripts, no loads, no events) and is never
 * inserted into a Striker page (NFR15).
 */
export function parsePage(html: string, url: string, now = new Date()): ParsedPage {
  const doc = new DOMParser().parseFromString(withoutInlineHandlers(html), "text/html");
  const ld = jsonLdObjects(doc);
  const title = (doc.querySelector("title")?.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  const names = new Set<string>();
  const add = (v: unknown) => {
    if (typeof v === "string" && v.trim() && v.trim().length <= 120) names.add(v.replace(/\s+/g, " ").trim());
  };
  add(doc.querySelector('meta[property="og:site_name"]')?.getAttribute("content"));
  add(doc.querySelector('meta[name="application-name"]')?.getAttribute("content"));
  for (const o of ld) {
    const type = o["@type"];
    const types = Array.isArray(type) ? type : [type];
    if (types.some((t) => typeof t === "string" && ORG_TYPES.test(t))) add(o.name);
  }
  for (const seg of title.split(/\s+[|–—:·•»\-]\s+|\s*[|–—·•»]\s*/)) add(seg);
  const publishedAt = pageDate(doc, url, ld, now);

  const body = doc.body ?? doc.documentElement;
  for (const el of Array.from(body.querySelectorAll(REMOVE))) el.remove();
  for (const el of Array.from(body.querySelectorAll("*"))) if (el.isConnected && isHidden(el)) el.remove();

  const links: PageLink[] = [];
  const seen = new Set<string>();
  for (const a of Array.from(body.querySelectorAll("a[href]"))) {
    let href: URL;
    try {
      href = new URL(a.getAttribute("href")!, url);
    } catch {
      continue;
    }
    if (href.protocol !== "https:") continue;
    href.hash = "";
    href.search = "";
    if (seen.has(href.href)) continue;
    seen.add(href.href);
    const text = (a.textContent?.replace(/\s+/g, " ").trim() || a.getAttribute("aria-label") || a.getAttribute("title") || "").slice(0, 100);
    links.push({ url: href.href, text, inNav: !!a.closest("nav, header, footer") });
    if (links.length >= 500) break;
  }
  for (const el of Array.from(body.querySelectorAll("nav, footer"))) el.remove();
  const page: ParsedPage = { url, title, names: [...names], text: textOf(body), links };
  if (publishedAt) page.publishedAt = publishedAt;
  return page;
}

// ---------------------------------------------------------------------------
// Choosing pages

const KIND_WORDS: Record<Exclude<PageKind, "home">, RegExp> = {
  about: /\b(?:about(?:[\s-]us)?|company|team|our[\s-]story|who[\s-]we[\s-]are|mission|leadership|people|ueber[\s-]uns|über[\s-]uns|uber[\s-]uns|unternehmen|a[\s-]propos|à[\s-]propos|nosotros|quienes[\s-]somos)\b/i,
  product: /\b(?:products?|platform|features|solutions|services|how[\s-]it[\s-]works|technology|produkte?|leistungen|produits?|productos?)\b/i,
  careers: /\b(?:careers?|jobs?|join(?:[\s-]us)?|work[\s-]with[\s-]us|hiring|open[\s-](?:positions|roles)|vacanc(?:y|ies)|karriere|stellen(?:angebote)?|emplois?|carrières?|empleo|trabaja[\s-]con[\s-]nosotros)\b/i,
  blog: /\b(?:blog|engineering|tech(?:[\s-]blog)?|news|newsroom|press|insights|stories|updates|articles|aktuelles|actualités)\b/i,
};
const KIND_ORDER: readonly Exclude<PageKind, "home">[] = ["about", "product", "careers", "blog"];
const FILE_EXT = /\.(?:pdf|zip|jpe?g|png|gif|webp|svg|mp4|mp3|docx?|xlsx?|pptx?|xml|json|rss|atom)$/i;
const SKIP_PATH = /\/(?:login|log-in|signin|sign-in|signup|sign-up|register|account|cart|checkout|privacy|terms|legal|imprint|impressum|cookies?|datenschutz|agb)(?:\/|$)/i;

export interface PickedPage {
  url: string;
  kind: Exclude<PageKind, "home">;
}

export interface PickResult {
  pages: PickedPage[];
  /** A careers link pointing at a job board (R4: noted, not read). */
  careersElsewhere?: string;
}

/** Up to 5 same-site pages, at most 2 per kind, one of each kind first. */
export function pickPages(links: readonly PageLink[], domain: string, homeUrl: string): PickResult {
  const home = new URL(homeUrl);
  const scored = new Map<Exclude<PageKind, "home">, { url: string; score: number }[]>();
  let careersElsewhere: string | undefined;
  for (const l of links) {
    const u = new URL(l.url);
    const path = decodeURIComponent(u.pathname).replace(/[_/]+/g, " ");
    if (!onDomain(u.hostname, domain)) {
      if (!careersElsewhere && isJobBoard(u.hostname) && (KIND_WORDS.careers.test(l.text) || KIND_WORDS.careers.test(path))) careersElsewhere = u.hostname;
      continue;
    }
    if (u.pathname === home.pathname && u.hostname === home.hostname) continue;
    if (u.pathname === "/" || FILE_EXT.test(u.pathname) || SKIP_PATH.test(u.pathname)) continue;
    const depth = u.pathname.split("/").filter(Boolean).length;
    if (depth > 3) continue;
    for (const kind of KIND_ORDER) {
      const inPath = KIND_WORDS[kind].test(path);
      const inText = KIND_WORDS[kind].test(l.text);
      if (!inPath && !inText) continue;
      const score = (inPath ? 2 : 0) + (inText ? 1 : 0) + (l.inNav ? 2 : 0) - depth;
      const list = scored.get(kind) ?? [];
      if (!list.some((x) => x.url === u.href)) list.push({ url: u.href, score });
      scored.set(kind, list);
      break;
    }
  }
  for (const list of scored.values()) list.sort((a, b) => b.score - a.score);
  const pages: PickedPage[] = [];
  const taken = new Set<string>();
  for (let round = 0; round < READ_LIMITS.perKind; round++) {
    for (const kind of KIND_ORDER) {
      if (pages.length >= READ_LIMITS.extraPages) break;
      const next = (scored.get(kind) ?? []).filter((x) => !taken.has(x.url))[0];
      if (!next) continue;
      taken.add(next.url);
      pages.push({ url: next.url, kind });
    }
  }
  return careersElsewhere ? { pages, careersElsewhere } : { pages };
}

// ---------------------------------------------------------------------------
// Reading a site

export interface ReadPage {
  url: string;
  kind: PageKind;
  title: string;
  text: string;
  publishedAt?: string;
}

export type SiteRead =
  | {
      ok: true;
      domain: string;
      home: ParsedPage;
      pages: ReadPage[];
      skipped: { url: string; reason: FetchFailure }[];
      careersElsewhere?: string;
      retrievedAt: string;
    }
  | { ok: false; domain: string; kind: FetchFailure; redirectedTo?: string; status?: number; retrievedAt: string };

/**
 * Reads the homepage and up to 5 chosen pages of one company (only the
 * homepage with `homeOnly`). `startUrl`
 * (the list's website) is used when it's on the domain; else
 * https://domain/ and then https://www.domain/.
 */
export async function readSite(domain: string, startUrl?: string, now = new Date(), opts: { homeOnly?: boolean } = {}): Promise<SiteRead> {
  const retrievedAt = now.toISOString();
  const starts: string[] = [];
  if (startUrl) {
    try {
      const u = new URL(startUrl);
      if (onDomain(u.hostname, domain)) starts.push(`https://${u.hostname}/`);
    } catch {
      // ignore
    }
  }
  starts.push(`https://${domain}/`, `https://www.${domain}/`);
  let home: Extract<Fetched, { ok: true }> | null = null;
  let firstFailure: Extract<Fetched, { ok: false }> | null = null;
  let robots: RobotsRules = { allow: [], disallow: [] };
  for (const start of [...new Set(starts)]) {
    const origin = new URL(start).origin;
    robots = await fetchRobots(origin, domain);
    if (!robotsAllows(robots, "/")) {
      firstFailure ??= { ok: false, kind: "robots" };
      continue;
    }
    const r = await fetchPage(start, domain);
    if (r.ok) {
      home = r;
      if (new URL(r.url).origin !== origin) robots = await fetchRobots(new URL(r.url).origin, domain);
      break;
    }
    firstFailure ??= r;
    if (r.kind === "off_site") break;
  }
  if (!home) {
    const f = firstFailure ?? { ok: false as const, kind: "unreachable" as const };
    const out: SiteRead = { ok: false, domain, kind: f.kind, retrievedAt };
    if (f.kind === "off_site" && f.url) out.redirectedTo = new URL(f.url).hostname;
    if (f.status) out.status = f.status;
    return out;
  }
  const homePage = parsePage(home.html, home.url, now);
  const pages: ReadPage[] = [{ url: home.url, kind: "home", title: homePage.title, text: homePage.text, ...(homePage.publishedAt ? { publishedAt: homePage.publishedAt } : {}) }];
  const skipped: { url: string; reason: FetchFailure }[] = [];
  // Finding a website (M5.1): the homepage is enough for the identity check.
  if (opts.homeOnly) return { ok: true, domain, home: homePage, pages, skipped, retrievedAt };
  const picked = pickPages(homePage.links, domain, home.url);
  for (const p of picked.pages) {
    const u = new URL(p.url);
    if (!robotsAllows(robots, u.pathname + u.search)) {
      skipped.push({ url: p.url, reason: "robots" });
      continue;
    }
    await siteTransport.sleep(siteTransport.pauseMs);
    const r = await fetchPage(p.url, domain);
    if (!r.ok) {
      skipped.push({ url: p.url, reason: r.kind });
      continue;
    }
    const parsed = parsePage(r.html, r.url, now);
    pages.push({ url: r.url, kind: p.kind, title: parsed.title, text: parsed.text, ...(parsed.publishedAt ? { publishedAt: parsed.publishedAt } : {}) });
  }
  const out: SiteRead = { ok: true, domain, home: homePage, pages, skipped, retrievedAt };
  if (picked.careersElsewhere) out.careersElsewhere = picked.careersElsewhere;
  return out;
}

/**
 * Failures that may go away on their own (slow or busy site): the company
 * is marked failed and tried again, not "nothing found".
 */
export function isPassingFailure(kind: FetchFailure, status?: number): boolean {
  if (kind === "unreachable" || kind === "timeout") return true;
  return kind === "http" && (status === undefined || status === 429 || status >= 500);
}

export interface SentPage {
  url: string;
  kind: PageKind;
  title: string;
  publishedAt?: string;
  /** Exactly the text of this page that was sent (quotes are checked against it). */
  text: string;
}

const words = (line: string) => line.split(/\s+/).filter(Boolean).length;
/** A full sentence or a description, not a menu item, button or label. */
const isSentence = (line: string) => words(line) >= 6 || /[.!?…:]["')\]]?$/.test(line);

/**
 * Keeps the parts of a company's pages worth reading: a line already seen
 * (on this page or an earlier one: banners, menus, footers) is dropped, and
 * so are short scraps ("See feature", "Get started", "Hero") unless they head
 * a description on the next line.
 */
export function focusPages<P extends { text: string }>(pages: readonly P[]): P[] {
  const seen = new Set<string>();
  return pages.map((p) => {
    const lines = p.text.split("\n").map((l) => l.trim()).filter(Boolean);
    const kept: string[] = [];
    lines.forEach((line, i) => {
      const key = line.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      if (words(line) <= 3 && !isSentence(line)) {
        const next = lines[i + 1] ?? "";
        if (next.length < 40) return;
      }
      kept.push(line);
    });
    return { ...p, text: kept.join("\n") };
  });
}

/** Cuts a page to `n` characters, keeping full sentences before scraps, in page order. */
function fitPage(text: string, n: number): string {
  if (text.length <= n) return text;
  const lines = text.split("\n");
  const keep = new Set<number>();
  let used = 0;
  for (const pass of [true, false]) {
    lines.forEach((line, i) => {
      if (keep.has(i) || isSentence(line) !== pass || used + line.length + 1 > n) return;
      keep.add(i);
      used += line.length + 1;
    });
  }
  const out = lines.filter((_, i) => keep.has(i)).join("\n");
  return out || text.slice(0, n).replace(/\s+\S*$/, "");
}

/**
 * The text sent to Gemini for one company: at most 12,000 characters,
 * homepage first, shared fairly between pages, after focusPages. A page
 * longer than its share keeps its full sentences first. Each page is
 * labelled with its URL, kind and date.
 */
export function companyText(pages: readonly ReadPage[], maxChars: number = READ_LIMITS.maxCompanyChars): { text: string; sent: SentPage[] } {
  const header = (p: ReadPage) => `--- Page: ${p.url} (${p.kind}; ${p.publishedAt ? `published ${p.publishedAt}` : "date unknown"}) ---\n`;
  const usable = focusPages(pages).filter((p) => p.text.trim());
  let left = maxChars - usable.reduce((n, p) => n + header(p).length + 2, 0);
  const sent: SentPage[] = [];
  const sorted = [...usable].sort((a, b) => a.text.length - b.text.length);
  const share = new Map<string, number>();
  sorted.forEach((p, i) => {
    const n = Math.max(0, Math.min(p.text.length, Math.floor(left / (sorted.length - i))));
    share.set(p.url, n);
    left -= n;
  });
  const parts: string[] = [];
  for (const p of usable) {
    const n = share.get(p.url) ?? 0;
    if (n === 0 || n < Math.min(40, p.text.length)) continue;
    const text = fitPage(p.text, n);
    sent.push({ url: p.url, kind: p.kind, title: p.title, ...(p.publishedAt ? { publishedAt: p.publishedAt } : {}), text });
    parts.push(header(p) + text);
  }
  return { text: parts.join("\n\n"), sent };
}
