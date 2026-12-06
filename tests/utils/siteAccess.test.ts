import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ACCESS_MESSAGES, hasSiteAccess, originPattern, permissionsApi, removeSiteAccess, requestSiteAccess } from "@/utils/siteAccess";

const original = { ...permissionsApi };
afterEach(() => Object.assign(permissionsApi, original));

function fake(grant = true) {
  const granted = new Set<string>();
  const log: [string, string[]][] = [];
  permissionsApi.request = async (o) => {
    log.push(["request", o]);
    if (grant) o.forEach((x) => granted.add(x));
    return grant;
  };
  permissionsApi.contains = async (o) => o.every((x) => granted.has(x));
  permissionsApi.remove = async (o) => {
    log.push(["remove", o]);
    o.forEach((x) => granted.delete(x));
    return true;
  };
  permissionsApi.optionalOrigins = () => ["https://*/*"];
  // The user takes a second to answer Chrome's prompt.
  let t = 0;
  permissionsApi.now = () => (t += 1000);
  return { granted, log };
}

describe("site access", () => {
  it("asks once for the companies' domains and subdomains", async () => {
    const f = fake();
    expect(await requestSiteAccess(["acme.com", "beta.io", "acme.com"])).toEqual({ ok: true });
    expect(f.log).toEqual([["request", ["https://*.acme.com/*", "https://*.beta.io/*"]]]);
    expect(await hasSiteAccess("beta.io")).toBe(true);
  });

  it("never asks for social or job-board sites", async () => {
    const f = fake();
    expect(await requestSiteAccess(["linkedin.com", "greenhouse.io"])).toMatchObject({ ok: false, reason: "nothing_to_ask" });
    await requestSiteAccess(["acme.com", "x.com"]);
    expect(f.log).toEqual([["request", ["https://*.acme.com/*"]]]);
  });

  it("calls Chrome synchronously, inside the click's user gesture", () => {
    const f = fake();
    void requestSiteAccess(["acme.com"]);
    // No await yet: Chrome must already have been asked.
    expect(f.log).toEqual([["request", ["https://*.acme.com/*"]]]);
  });

  it("tells a refusal apart from a Chrome error", async () => {
    fake(false);
    expect(await requestSiteAccess(["acme.com"])).toEqual({ ok: false, reason: "refused", message: ACCESS_MESSAGES.refused });
    permissionsApi.request = async () => {
      throw new Error("This function must be called during a user gesture");
    };
    expect(await requestSiteAccess(["acme.com"])).toEqual({
      ok: false,
      reason: "chrome_error",
      message: "Chrome didn't show its access prompt: This function must be called during a user gesture",
    });
    permissionsApi.request = () => {
      throw new Error("Invalid url pattern");
    };
    expect(await requestSiteAccess(["acme.com"])).toMatchObject({ reason: "chrome_error", message: expect.stringContaining("Invalid url pattern") });
  });

  it("tells an instant no apart from a refusal: Chrome never showed its prompt", async () => {
    fake(false);
    permissionsApi.now = () => 5;
    expect(await requestSiteAccess(["acme.com"])).toEqual({ ok: false, reason: "no_prompt", message: ACCESS_MESSAGES.no_prompt });
  });

  it("explains a copy of Striker loaded without optional site access", async () => {
    const f = fake();
    permissionsApi.optionalOrigins = () => [];
    expect(await requestSiteAccess(["acme.com"])).toEqual({ ok: false, reason: "not_in_manifest", message: ACCESS_MESSAGES.not_in_manifest });
    expect(f.log).toEqual([]);
  });

  it("gives a site back", async () => {
    const f = fake();
    await requestSiteAccess(["acme.com"]);
    await removeSiteAccess(["acme.com"]);
    expect(await hasSiteAccess("acme.com")).toBe(false);
    expect(f.log.at(-1)).toEqual(["remove", [originPattern("acme.com")]]);
  });
});

describe("manifest (R2)", () => {
  const config = readFileSync(resolve(process.cwd(), "wxt.config.ts"), "utf8");
  it("keeps permissions to storage and sidePanel, with site access optional only", () => {
    expect(config).toMatch(/permissions:\s*\["storage",\s*"sidePanel"\]/);
    expect(config).toMatch(/optional_host_permissions:\s*\["https:\/\/\*\/\*"\]/);
    expect(config).not.toMatch(/(?<!optional_)host_permissions:/);
  });
});
