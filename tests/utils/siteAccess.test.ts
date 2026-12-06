import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { hasSiteAccess, originPattern, permissionsApi, removeSiteAccess, requestSiteAccess } from "@/utils/siteAccess";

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
  return { granted, log };
}

describe("site access", () => {
  it("asks once for the companies' domains and subdomains", async () => {
    const f = fake();
    expect(await requestSiteAccess(["acme.com", "beta.io", "acme.com"])).toBe(true);
    expect(f.log).toEqual([["request", ["https://*.acme.com/*", "https://*.beta.io/*"]]]);
    expect(await hasSiteAccess("beta.io")).toBe(true);
  });

  it("never asks for social or job-board sites", async () => {
    const f = fake();
    expect(await requestSiteAccess(["linkedin.com", "greenhouse.io"])).toBe(false);
    await requestSiteAccess(["acme.com", "x.com"]);
    expect(f.log).toEqual([["request", ["https://*.acme.com/*"]]]);
  });

  it("reports a refusal or a failed request as not granted", async () => {
    fake(false);
    expect(await requestSiteAccess(["acme.com"])).toBe(false);
    permissionsApi.request = async () => {
      throw new Error("This function must be called during a user gesture");
    };
    expect(await requestSiteAccess(["acme.com"])).toBe(false);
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
