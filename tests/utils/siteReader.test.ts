// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { readdirSync, statSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { companyText, parsePage, withoutInlineHandlers, parseRobots, pickPages, readSite, robotsAllows, siteTransport, type ReadPage } from "@/utils/siteReader";
import { fakeSiteFetch, type FakeRoute } from "../helpers/fakeSite";

const HOME = readFileSync(resolve(process.cwd(), "tests/fixtures/sites/acme-home.html"), "utf8");
const NOW = new Date("2026-12-06T12:00:00Z");
const D = "acmerobotics.example";
const original = { ...siteTransport };

function useSite(routes: Record<string, FakeRoute>) {
  const site = fakeSiteFetch(routes);
  siteTransport.fetch = site.fetch;
  return site;
}

beforeEach(() => {
  siteTransport.sleep = async () => undefined;
});
afterEach(() => Object.assign(siteTransport, original));

describe("parseRobots / robotsAllows", () => {
  const rules = parseRobots(`
# comment
User-agent: Googlebot
Disallow: /

User-agent: *
Disallow: /private
Disallow: /*.pdf$
Allow: /private/press
`);
  it("keeps only rules for every reader", () => expect(rules).toEqual({ allow: ["/private/press"], disallow: ["/private", "/*.pdf$"] }));
  it.each([
    ["/", true],
    ["/private/x", false],
    ["/private/press/1", true],
    ["/files/a.pdf", false],
    ["/files/a.pdf?x", true],
  ])("%s → %s", (path, ok) => expect(robotsAllows(rules, path)).toBe(ok));
  it("an empty Disallow allows everything", () => expect(robotsAllows(parseRobots("User-agent: *\nDisallow:"), "/x")).toBe(true));
  it("groups of several agents", () => expect(parseRobots("User-agent: a\nUser-agent: *\nDisallow: /x").disallow).toEqual(["/x"]));
});

describe("untrusted HTML (NFR15)", () => {
  const HOSTILE = `<html><head><title>Evil Corp</title></head>
<body onload="globalThis.__pwned='body'">
<img src="x.png" alt="Logo" onerror="globalThis.__pwned='img'">
<svg/onload="globalThis.__pwned='svg'"></svg>
<details open ontoggle="globalThis.__pwned='details'"><summary>More</summary>Hidden details</details>
<main><p ONCLICK="globalThis.__pwned='p'" title="carry on">Turn the switch on = off. We build robots online.</p>
<a href="/about" onmouseover = "globalThis.__pwned='a'">About us</a>
<video src="v.mp4" onerror="globalThis.__pwned='video'"></video></main>
</body></html>`;

  it("renames inline handlers inside tags only", () => {
    const out = withoutInlineHandlers(HOSTILE);
    expect(out).not.toMatch(/<[^>]*[\s/"']on[a-z]+\s*=/i);
    expect(out).toContain(`<svg/data-striker-onload="globalThis.__pwned='svg'">`);
    expect(out).toContain(`data-striker-onmouseover = "`);
    // Text and ordinary attributes are untouched.
    expect(out).toContain("Turn the switch on = off. We build robots online.");
    expect(out).toContain('title="carry on"');
    expect(withoutInlineHandlers('<div data-onfoo="1" aria-label="hold on">x</div>')).toBe('<div data-onfoo="1" aria-label="hold on">x</div>');
  });

  it("parses a page with onclick/onerror handlers without running or inserting anything", async () => {
    const parse = vi.spyOn(DOMParser.prototype, "parseFromString");
    const before = document.documentElement.outerHTML;
    const page = parsePage(HOSTILE, "https://evil.example/", NOW);
    await new Promise((r) => setTimeout(r, 20));
    expect(parse).toHaveBeenCalledTimes(1);
    expect(parse.mock.calls[0]![0]).not.toMatch(/<[^>]*[\s/"']on[a-z]+\s*=/i);
    parse.mockRestore();
    expect((globalThis as { __pwned?: string }).__pwned).toBeUndefined();
    expect(document.documentElement.outerHTML).toBe(before);
    expect(page.title).toBe("Evil Corp");
    expect(page.text).toContain("Turn the switch on = off. We build robots online.");
    expect(page.text).not.toContain("pwned");
    expect(page.links.map((l) => l.url)).toEqual(["https://evil.example/about"]);
  });

  it("is never inserted into Striker's pages: no HTML-inserting APIs in extension code", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = resolve(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(name)) files.push(p);
      }
    };
    for (const d of ["entrypoints", "components", "hooks", "utils", "shared"]) walk(resolve(process.cwd(), d));
    const banned = /\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|createContextualFragment|dangerouslySetInnerHTML|document\.write|setHTMLUnsafe|\son[A-Z]?[a-z]+="/;
    expect(files.filter((f) => banned.test(readFileSync(f, "utf8")))).toEqual([]);
  });
});

describe("parsePage", () => {
  const page = parsePage(HOME, `https://${D}/`, NOW);

  it("finds the names the page gives itself", () => {
    expect(page.title).toBe("Acme Robotics | Warehouse robots that plan their own routes");
    expect(page.names).toEqual(expect.arrayContaining(["Acme Robotics", "Acme Robotics GmbH", "Warehouse robots that plan their own routes"]));
  });

  it("keeps visible text and drops scripts, hidden text, banners, forms and navigation", () => {
    expect(page.text).toContain("Acme Robotics builds autonomous mobile robots for mid-sized warehouses.");
    expect(page.text).toContain("• Route planning");
    expect(page.text).toContain("Trusted by 40 warehouses in Europe.");
    for (const gone of ["Nobel", "attacker@evil", "every contact", "cookie", "document.cookie", "color:red", "search", "Log in", "Privacy"]) expect(page.text).not.toContain(gone);
  });

  it("collects https links without query or hash, marking navigation links", () => {
    expect(page.links).toContainEqual({ url: `https://${D}/careers`, text: "Careers", inNav: true });
    expect(page.links).toContainEqual({ url: `https://${D}/product/fleet-os`, text: "Fleet OS product", inNav: false });
    expect(page.links.some((l) => l.url.startsWith("http:"))).toBe(false);
  });

  it.each([
    ['<meta property="article:published_time" content="2025-03-14T09:00:00Z">', "/x", "2025-03-14"],
    ['<script type="application/ld+json">{"@type":"BlogPosting","datePublished":"2024-11-02"}</script>', "/x", "2024-11-02"],
    ['</head><body><article><time datetime="2023-07-01">July</time></article>', "/x", "2023-07-01"],
    ["", "/blog/2022/05/hello", "2022-05-01"],
    ['<meta name="date" content="2031-01-01">', "/x", undefined],
    ["", "/x", undefined],
  ])("date from %j at %s", (head, path, date) => {
    expect(parsePage(`<html><head>${head}</head><body>x</body></html>`, `https://${D}${path}`, NOW).publishedAt).toBe(date);
  });
});

describe("pickPages", () => {
  it("picks one of each kind first, at most 5, same site only, and notes a job board", () => {
    const page = parsePage(HOME, `https://${D}/`, NOW);
    const r = pickPages(page.links, D, `https://${D}/`);
    expect(r.pages).toEqual([
      { url: `https://${D}/about-us`, kind: "about" },
      { url: `https://${D}/platform`, kind: "product" },
      { url: `https://${D}/careers`, kind: "careers" },
      { url: `https://${D}/blog`, kind: "blog" },
      { url: `https://${D}/team`, kind: "about" },
    ]);
    expect(r.careersElsewhere).toBe("boards.greenhouse.io");
  });

  it("skips login, legal, files and other sites", () => {
    const links = ["/login", "/privacy", "/about.pdf", "https://evil.example/about", "/a/b/c/d/about"].map((p) => ({ url: new URL(p, `https://${D}/`).href, text: "About", inNav: true }));
    expect(pickPages(links, D, `https://${D}/`).pages).toEqual([]);
  });
});

describe("readSite", () => {
  const page = (title: string, body: string) => `<html><head><title>${title}</title></head><body><main>${body}</main></body></html>`;
  const routes = (): Record<string, FakeRoute> => ({
    [`https://${D}/robots.txt`]: { body: "User-agent: *\nDisallow: /blog", type: "text/plain" },
    [`https://${D}/`]: { body: HOME },
    [`https://${D}/about-us`]: { body: page("About", "<p>Founded in 2019 in Leipzig.</p>") },
    [`https://${D}/platform`]: { body: page("Platform", "<p>Fleet OS plans routes.</p>") },
    [`https://${D}/careers`]: { body: "%PDF", type: "application/pdf" },
    [`https://${D}/team`]: { fail: true },
  });

  it("reads the homepage and chosen pages, respecting robots.txt and limits", async () => {
    const site = useSite(routes());
    const r = await readSite(D, undefined, NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.pages.map((p) => [p.kind, p.url])).toEqual([
      ["home", `https://${D}/`],
      ["about", `https://${D}/about-us`],
      ["product", `https://${D}/platform`],
    ]);
    expect(r.skipped).toEqual([
      { url: `https://${D}/careers`, reason: "not_html" },
      { url: `https://${D}/blog`, reason: "robots" },
      { url: `https://${D}/team`, reason: "unreachable" },
    ]);
    expect(r.careersElsewhere).toBe("boards.greenhouse.io");
    expect(site.calls).not.toContain(`https://${D}/blog`);
    expect(site.calls.every((u) => u.startsWith(`https://${D}/`))).toBe(true);
  });

  it("refuses a homepage that redirects to another domain", async () => {
    useSite({ [`https://${D}/`]: { body: HOME, redirectTo: "https://acme-holdings.example/" } });
    expect(await readSite(D, undefined, NOW)).toMatchObject({ ok: false, kind: "off_site", redirectedTo: "acme-holdings.example" });
  });

  it("accepts a redirect to www and tries www when the bare domain fails", async () => {
    useSite({ [`https://${D}/`]: { fail: true }, [`https://www.${D}/`]: { body: page("Acme", "<p>Hello there.</p>") } });
    const r = await readSite(D, undefined, NOW);
    expect(r.ok && r.home.url).toBe(`https://www.${D}/`);
  });

  it("stops when robots.txt disallows everything", async () => {
    useSite({ [`https://${D}/robots.txt`]: { body: "User-agent: *\nDisallow: /", type: "text/plain" }, [`https://www.${D}/robots.txt`]: { body: "User-agent: *\nDisallow: /", type: "text/plain" } });
    expect(await readSite(D, undefined, NOW)).toMatchObject({ ok: false, kind: "robots" });
  });

  it("refuses pages over 2 MB", async () => {
    useSite({ [`https://${D}/`]: { body: "x".repeat(2 * 1024 * 1024 + 1) }, [`https://www.${D}/`]: { fail: true } });
    expect(await readSite(D, undefined, NOW)).toMatchObject({ ok: false, kind: "too_large" });
  });

  it("starts from the list's website host when it's on the domain", async () => {
    const site = useSite({ [`https://eu.${D}/`]: { body: page("Acme EU", "<p>Hallo.</p>") } });
    await readSite(D, `https://eu.${D}/de/start`, NOW);
    expect(site.calls).toContain(`https://eu.${D}/`);
  });
});

describe("companyText", () => {
  const p = (url: string, kind: ReadPage["kind"], text: string, publishedAt?: string): ReadPage => ({ url, kind, title: "", text, ...(publishedAt ? { publishedAt } : {}) });

  it("labels pages and records exactly what was sent", () => {
    const r = companyText([p("https://a.example/", "home", "Home text here that is long enough to keep around."), p("https://a.example/blog/1", "blog", "A post about Rust in production at Acme.", "2025-01-02")]);
    expect(r.text).toContain("--- Page: https://a.example/ (home; date unknown) ---\nHome text");
    expect(r.text).toContain("(blog; published 2025-01-02)");
    expect(r.sent.map((s) => s.text)).toEqual(["Home text here that is long enough to keep around.", "A post about Rust in production at Acme."]);
  });

  it("drops repeated banners, menus and short scraps, keeping headings of descriptions", () => {
    const home = "Visit us at ReInvent\nHow to find us →\nNetworking should be simple(r)\nTailscale makes it easy to overlay any network topology and monitor your tailnet.";
    const features = [
      "Visit us at ReInvent",
      "How to find us →",
      "Hero",
      "Auth keys",
      "Pre-authentication keys automatically register new nodes without signing in via a browser.",
      "See feature",
      "OAuth clients",
      "Create access tokens for scoped access to the Tailscale API.",
      "See feature",
      "Get startedContact sales",
    ].join("\n");
    const r = companyText([p("https://t.example/", "home", home), p("https://t.example/features", "product", features)]);
    expect(r.sent.map((x) => x.text)).toEqual([
      "Visit us at ReInvent\nHow to find us →\nNetworking should be simple(r)\nTailscale makes it easy to overlay any network topology and monitor your tailnet.",
      "Auth keys\nPre-authentication keys automatically register new nodes without signing in via a browser.\nOAuth clients\nCreate access tokens for scoped access to the Tailscale API.",
    ]);
  });

  it("keeps full sentences first when a page is over its share", () => {
    const text = ["Menu one", "Menu two", "We build a mesh VPN on WireGuard for teams of every size.", "Pricing", "Our control plane is written in Go and runs on many servers."].join("\n");
    const r = companyText([p("https://t.example/", "home", text)], 185);
    const sent = r.sent[0]!.text;
    expect(sent).toContain("We build a mesh VPN on WireGuard for teams of every size.");
    expect(sent).toContain("Our control plane is written in Go and runs on many servers.");
    expect(sent).not.toContain("Menu one");
    expect(r.text.length).toBeLessThanOrEqual(185);
  });

  it("stays within the limit, sharing it between pages", () => {
    const r = companyText([p("https://a.example/", "home", "alpha ".repeat(5000)), p("https://a.example/about", "about", "beta ".repeat(5000)), p("https://a.example/x", "product", "short text but more than forty characters long")], 12_000);
    expect(r.text.length).toBeLessThanOrEqual(12_000);
    expect(r.sent).toHaveLength(3);
    expect(r.sent[2]!.text).toBe("short text but more than forty characters long");
    expect(Math.abs(r.sent[0]!.text.length - r.sent[1]!.text.length)).toBeLessThan(10);
  });
});
