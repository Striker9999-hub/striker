// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { loadOverrides } from "@/utils/researchStore";
import { originPattern, permissionsApi } from "@/utils/siteAccess";
import { siteTransport } from "@/utils/siteReader";
import {
  awaitingConfirmation,
  confirmFound,
  findWebsites,
  forgetFind,
  isFreshFind,
  loadFinds,
  restoreFind,
  targetDomains,
  type FindTarget,
} from "@/utils/websiteFinder";
import type { RunEvent } from "@/utils/researchRun";
import { fakeSiteFetch, type FakeRoute } from "../helpers/fakeSite";

const origSite = { ...siteTransport };
const origPerm = { ...permissionsApi };
let granted: Set<string>;
const NOW = new Date("2026-12-07T10:00:00Z");

const page = (title: string, body = "We build things for teams around the world.") => `<html><head><title>${title}</title></head><body><main><h1>${title}</h1><p>${body}</p></main></body></html>`;
const ROUTES: Record<string, FakeRoute> = {
  "https://tailscale.com/": { body: page("Tailscale", "Tailscale makes secure networks easy for every team.") },
  "https://tailscale.io/": { redirectTo: "https://tailscale.com/", body: page("Tailscale") },
  "https://acmerobotics.com/": { body: page("Acme Robotics") },
  "https://acme-robotics.com/": { body: page("Acme Robotics") },
  "https://gammaworks.com/": { body: page("Gamma") },
  "https://deltaquill.co.uk/": { body: page("Deltaquill") },
};

const target = (key: string, name: string, locations: (string | undefined)[] = []): FindTarget => ({ company: { key, name }, locations });
const grantAll = (targets: FindTarget[]) => targets.flatMap(targetDomains).forEach((d) => granted.add(originPattern(d)));

beforeEach(() => {
  fakeBrowser.reset();
  granted = new Set();
  permissionsApi.contains = async (o) => o.every((x) => granted.has(x));
  permissionsApi.remove = async (o) => {
    o.forEach((x) => granted.delete(x));
    return true;
  };
  siteTransport.sleep = async () => undefined;
  siteTransport.fetch = fakeSiteFetch(ROUTES).fetch;
});
afterEach(() => {
  Object.assign(siteTransport, origSite);
  Object.assign(permissionsApi, origPerm);
});

describe("findWebsites (M5.1 §3, §5)", () => {
  const targets = [target("name:tailscale", "Tailscale"), target("name:acme robotics", "Acme Robotics"), target("name:gamma works", "Gamma Works"), target("name:zeta", "Zetaqux")];

  it("only a single exact match is offered; the rest go to the template", async () => {
    grantAll(targets);
    const events: RunEvent[] = [];
    const r = await findWebsites(targets, { useExact: false, now: () => NOW, onEvent: (e) => events.push(e) });
    expect(r.found).toEqual(["name:tailscale"]);
    expect(r.template).toEqual(["name:acme robotics", "name:gamma works", "name:zeta"]);
    const finds = await loadFinds();
    expect(finds["name:tailscale"]).toMatchObject({ result: "exact", match: { domain: "tailscale.com", matched: "Tailscale", title: "Tailscale" } });
    // tailscale.io redirects to another domain: a failed check, not a second match.
    expect(finds["name:tailscale"]!.candidates.find((c) => c.domain === "tailscale.io")!.outcome).toBe("failed_check");
    expect(finds["name:acme robotics"]!.result).toBe("several");
    expect(finds["name:gamma works"]!.result).toBe("uncertain");
    expect(finds["name:zeta"]!.result).toBe("none");
    // Nothing used without confirmation; every candidate's access given back.
    expect(await loadOverrides()).toEqual({});
    expect(granted.size).toBe(0);
    expect(events.filter((e) => e.stage === "finding")).toHaveLength(4);
  });

  it("only homepages are read", async () => {
    const site = fakeSiteFetch({ ...ROUTES, "https://tailscale.com/": { body: `<html><head><title>Tailscale</title></head><body><a href="/about">About</a><a href="/careers">Careers</a><p>Tailscale</p></body></html>` } });
    siteTransport.fetch = site.fetch;
    grantAll([targets[0]!]);
    await findWebsites([targets[0]!], { useExact: false, now: () => NOW });
    expect(site.calls.filter((u) => u.includes("/about") || u.includes("/careers"))).toEqual([]);
  });

  it("the country ending from the contact's location", async () => {
    const t = target("name:deltaquill", "Deltaquill", ["Leeds, UK"]);
    expect(targetDomains(t)).toContain("deltaquill.co.uk");
    grantAll([t]);
    const r = await findWebsites([t], { useExact: false, now: () => NOW });
    expect(r.found).toEqual(["name:deltaquill"]);
  });

  it("with the setting on, an exact match is saved and its access kept for research", async () => {
    grantAll(targets);
    const r = await findWebsites(targets, { useExact: true, now: () => NOW });
    expect(r.used).toEqual([{ key: "name:tailscale", domain: "tailscale.com" }]);
    expect(r.found).toEqual([]);
    expect(await loadOverrides()).toEqual({ "name:tailscale": "tailscale.com" });
    expect([...granted]).toEqual([originPattern("tailscale.com")]);
    expect((await loadFinds())["name:tailscale"]!.used).toBe("auto");
  });

  it("never uses an uncertain or several result, even with the setting on", async () => {
    grantAll(targets);
    await findWebsites(targets.slice(1), { useExact: true, now: () => NOW });
    expect(await loadOverrides()).toEqual({});
  });

  it("no access to any candidate: nothing saved, tried again next run", async () => {
    const r = await findWebsites([targets[0]!], { useExact: false, now: () => NOW });
    expect(r.noAccess).toEqual(["name:tailscale"]);
    expect(await loadFinds()).toEqual({});
  });

  it("stops when cancelled", async () => {
    grantAll(targets);
    const r = await findWebsites(targets, { useExact: false, now: () => NOW, cancelled: () => true });
    expect(r.notDone).toHaveLength(4);
  });
});

describe("found-websites list (W2)", () => {
  it("Confirm all saves ticked rows and dismisses unticked ones", async () => {
    const t = [target("name:tailscale", "Tailscale"), target("name:deltaquill", "Deltaquill", ["UK"])];
    grantAll(t);
    await findWebsites(t, { useExact: false, now: () => NOW });
    let finds = await loadFinds();
    expect(awaitingConfirmation(finds["name:tailscale"])).toBe(true);
    const used = await confirmFound(["name:tailscale"], ["name:deltaquill"]);
    expect(used).toEqual([{ key: "name:tailscale", domain: "tailscale.com" }]);
    expect(await loadOverrides()).toEqual({ "name:tailscale": "tailscale.com" });
    finds = await loadFinds();
    expect(finds["name:tailscale"]!.used).toBe("confirmed");
    expect(finds["name:deltaquill"]!.dismissed).toBe(true);
    expect(awaitingConfirmation(finds["name:deltaquill"])).toBe(false);
    // Confirming again changes nothing.
    expect(await confirmFound(["name:tailscale"], [])).toEqual([]);
  });

  it("Find again forgets the result; results are reused for 30 days", async () => {
    grantAll([target("name:tailscale", "Tailscale")]);
    await findWebsites([target("name:tailscale", "Tailscale")], { useExact: false, now: () => NOW });
    const f = (await loadFinds())["name:tailscale"]!;
    expect(isFreshFind(f, new Date("2027-01-05T10:00:00Z"))).toBe(true);
    expect(isFreshFind(f, new Date("2027-01-07T10:00:00Z"))).toBe(false);
    await forgetFind("name:tailscale");
    expect(await loadFinds()).toEqual({});
  });

  it("stored records are validated", () => {
    expect(restoreFind({ key: "k", result: "exact", checkedAt: NOW.toISOString(), candidates: [] })).toBeNull();
    expect(restoreFind({ key: "k", result: "nope", checkedAt: NOW.toISOString() })).toBeNull();
    const ok = restoreFind({ key: "k", name: "K", result: "none", checkedAt: NOW.toISOString(), candidates: [{ domain: "k.com", outcome: "unreachable" }, { domain: "<b>", outcome: "exact" }] });
    expect(ok?.candidates).toEqual([{ domain: "k.com", outcome: "unreachable" }]);
  });
});
