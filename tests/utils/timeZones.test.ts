import { describe, expect, it } from "vitest";
import { isValidTimeZone } from "@/shared/limits";
import {
  countryMainLabel,
  ianaZone,
  localWindowText,
  normalizePlace,
  resolvePlace,
  resolveTimeZone,
  zoneChoices,
  zoneCity,
  zoneProblemMessage,
} from "@/utils/timeZones";
import { COMMON_ZONES, COUNTRIES } from "@/utils/tzData";

describe("time zone data", () => {
  it("uses only zone names the runtime accepts", () => {
    const zones = new Set<string>();
    for (const c of COUNTRIES) {
      if (c.zone) zones.add(c.zone);
      for (const z of Object.values(c.regions ?? {})) if (z) zones.add(z);
      for (const z of Object.values(c.cities ?? {})) zones.add(z);
    }
    for (const z of COMMON_ZONES) zones.add(z.zone);
    expect([...zones].filter((z) => !isValidTimeZone(z))).toEqual([]);
    expect(zones.size).toBeGreaterThan(150);
  });
});

describe("resolvePlace: resolves when the place settles one zone", () => {
  it.each([
    ["Berlin, Germany", "Europe/Berlin"],
    ["Germany", "Europe/Berlin"],
    ["UK", "Europe/London"],
    ["London", "Europe/London"],
    ["Zürich", "Europe/Zurich"],
    ["Sydney, NSW", "Australia/Sydney"],
    ["Perth, WA", "Australia/Perth"],
    ["Melbourne, VIC, Australia", "Australia/Melbourne"],
    ["Queensland", "Australia/Brisbane"],
    ["Austin, TX", "America/Chicago"],
    ["Austin TX", "America/Chicago"],
    ["El Paso, Texas", "America/Denver"],
    ["Boston, MA", "America/New_York"],
    ["Seattle, WA", "America/Los_Angeles"],
    ["Atlanta, Georgia", "America/New_York"],
    ["Tbilisi, Georgia", "Asia/Tbilisi"],
    ["Washington, DC", "America/New_York"],
    ["New York", "America/New_York"],
    ["Colorado", "America/Denver"],
    ["Greater New York City Area", "America/New_York"],
    ["San Francisco Bay Area", "America/Los_Angeles"],
    ["Cambridge, MA", "America/New_York"],
    ["Portland, OR", "America/Los_Angeles"],
    ["St. Petersburg, FL", "America/New_York"],
    ["Saint Petersburg, Russia", "Europe/Moscow"],
    ["Phoenix, Arizona", "America/Phoenix"],
    ["Toronto, Ontario, Canada", "America/Toronto"],
    ["Victoria, BC", "America/Vancouver"],
    ["Sydney, NS", "America/Halifax"],
    ["Alberta", "America/Edmonton"],
    ["Yellowknife, NT", "America/Yellowknife"],
    ["Darwin, NT", "Australia/Darwin"],
    ["São Paulo, SP, Brazil", "America/Sao_Paulo"],
    ["Belém, PA", "America/Belem"],
    ["Recife, PE", "America/Recife"],
    ["Mexico City", "America/Mexico_City"],
    ["Monterrey, Nuevo León, Mexico", "America/Monterrey"],
    ["Jalisco, Mexico", "America/Mexico_City"],
    ["Moscow, Russia", "Europe/Moscow"],
    ["Bali, Indonesia", "Asia/Makassar"],
    ["Jakarta", "Asia/Jakarta"],
    ["Madrid, Spain", "Europe/Madrid"],
    ["Tenerife, Spain", "Atlantic/Canary"],
    ["Auckland", "Pacific/Auckland"],
    ["Bengaluru, Karnataka, India", "Asia/Kolkata"],
    ["Tel Aviv-Yafo, Israel", "Asia/Jerusalem"],
    ["Dubai", "Asia/Dubai"],
    ["Singapore", "Asia/Singapore"],
    ["Kazakhstan", "Asia/Almaty"],
  ])("%s → %s", (text, zone) => {
    expect(resolvePlace(text)).toEqual({ ok: true, zone, via: "place" });
  });
});

describe("resolvePlace: a multi-zone country alone gets its main zone (FR03)", () => {
  it.each([
    ["Spain", "Europe/Madrid", "Spain"],
    ["Portugal", "Europe/Lisbon", "Portugal"],
    ["USA", "America/New_York", "United States"],
    ["United States", "America/New_York", "United States"],
    ["U.S.A., United States", "America/New_York", "United States"],
    ["Canada", "America/Toronto", "Canada"],
    ["Australia", "Australia/Sydney", "Australia"],
    ["Brazil", "America/Sao_Paulo", "Brazil"],
    ["Mexico", "America/Mexico_City", "Mexico"],
    ["Russia", "Europe/Moscow", "Russia"],
    ["Indonesia", "Asia/Jakarta", "Indonesia"],
    ["New Zealand", "Pacific/Auckland", "New Zealand"],
    ["Chile", "America/Santiago", "Chile"],
  ])("%s → %s", (text, zone, country) => expect(resolvePlace(text)).toEqual({ ok: true, zone, via: "country_main", country }));

  it("a city or settling region still wins", () => {
    expect(resolvePlace("Las Palmas, Spain")).toMatchObject({ via: "place" });
    expect(resolvePlace("Perth, Australia")).toEqual({ ok: true, zone: "Australia/Perth", via: "place" });
  });

  it("every multi-zone country has a main zone, and it's valid", () => {
    for (const c of COUNTRIES.filter((x) => !x.zone)) {
      expect(c.mainZone, c.names[0]).toBeTruthy();
      expect(isValidTimeZone(c.mainZone!), c.mainZone).toBe(true);
    }
  });

  it("labels it for the preview", () => {
    expect(countryMainLabel("Spain")).toBe("Spain's main time zone — add a city to be exact");
    expect(countryMainLabel("USA")).toBe("United States' main time zone — add a city to be exact");
  });
});

describe("resolvePlace: unknown instead of a guess", () => {
  it.each([
    // Multi-zone countries and regions without a city.
    ["Texas", "several_zones"],
    ["TX", "several_zones"],
    ["Paris, TX", "several_zones"],
    ["Arizona", "several_zones"],
    ["Florida", "several_zones"],
    ["Ontario", "several_zones"],
    ["London, ON", "several_zones"],
    ["NSW", "several_zones"],
    ["Western Australia", "several_zones"],
    ["Pernambuco", "several_zones"],
    ["Chihuahua, Mexico", "several_zones"],
    // Names meaning several places.
    ["Georgia", "ambiguous"],
    ["Washington", "ambiguous"],
    ["Victoria", "ambiguous"],
    ["Portland", "ambiguous"],
    ["Cambridge", "ambiguous"],
    ["St Petersburg", "ambiguous"],
    ["PA", "ambiguous"],
    ["WA", "ambiguous"],
    ["NT", "ambiguous"],
    // Not places.
    ["EMEA", "unrecognized"],
    ["", "unrecognized"],
  ])("%j → %s", (text, reason) => {
    expect(resolvePlace(text)).toMatchObject({ ok: false, reason });
  });
});

describe("remote roles and area names (1.18.0)", () => {
  it.each(["Remote", "Fully remote", "Worldwide", "Anywhere", "Remote (Europe)", "WFH"])("%j → remote, so the fallback zone is used with a warning", (text) => {
    expect(resolvePlace(text)).toEqual({ ok: false, reason: "remote", place: text });
  });

  it("a remote role that also names a place uses the place", () => {
    expect(resolvePlace("Remote - Germany")).toMatchObject({ ok: true, zone: "Europe/Berlin" });
    expect(resolvePlace("Remote, London, UK")).toMatchObject({ ok: true, zone: "Europe/London" });
  });

  it.each(["SF Bay Area", "Bay Area", "Greater Bay Area", "San Francisco Bay Area", "Silicon Valley", "East Bay", "South Bay"])("%j → Los Angeles", (text) => {
    expect(resolvePlace(text)).toEqual({ ok: true, zone: "America/Los_Angeles", via: "place" });
  });

  it("says what to do about a remote contact", () => {
    expect(zoneProblemMessage({ ok: false, reason: "remote", place: "Remote" })).toBe('"Remote" is a remote role with no place; pick a time zone for this contact.');
  });
});

describe("resolveTimeZone", () => {
  it("accepts IANA names in any case, in their usual spelling", () => {
    expect(resolveTimeZone({ timeZone: "europe/paris" })).toEqual({ ok: true, zone: "Europe/Paris", via: "time_zone" });
    expect(resolveTimeZone({ places: ["America/New_York"] })).toEqual({ ok: true, zone: "America/New_York", via: "time_zone" });
  });

  it("prefers a valid time zone column, then the places joined in order", () => {
    expect(resolveTimeZone({ timeZone: "Asia/Tokyo", places: ["Berlin", "Germany"] })).toMatchObject({ zone: "Asia/Tokyo" });
    expect(resolveTimeZone({ timeZone: "PST", places: ["Austin", "TX", "United States"] })).toEqual({ ok: true, zone: "America/Chicago", via: "place" });
    expect(resolveTimeZone({ places: [undefined, "Sydney", "NSW", "Australia"] })).toMatchObject({ zone: "Australia/Sydney" });
  });

  it("never reads abbreviations or offsets, and is null with nothing to read", () => {
    for (const tz of ["PST", "EST", "CET", "GMT+1", "UTC-5", "Eastern"]) {
      expect(resolveTimeZone({ timeZone: tz })).toMatchObject({ ok: false, reason: "invalid_time_zone" });
    }
    expect(resolveTimeZone({})).toBeNull();
    expect(resolveTimeZone({ timeZone: " ", places: ["", " "] })).toBeNull();
  });
});

describe("helpers", () => {
  it("normalises place text", () => {
    expect(normalizePlace(" Greater São Paulo Area ")).toBe("sao paulo");
    expect(normalizePlace("St. John's")).toBe("st johns");
    expect(normalizePlace("Saint-Étienne")).toBe("st etienne");
  });

  it("names zones by city and explains problems", () => {
    expect(zoneCity("America/New_York")).toBe("New York");
    expect(zoneCity("America/Argentina/Buenos_Aires")).toBe("Buenos Aires");
    expect(zoneProblemMessage({ ok: false, reason: "several_zones", place: "Texas" })).toBe('"Texas" spans more than one time zone; add a city to pin it down.');
    expect(zoneProblemMessage({ ok: false, reason: "ambiguous", place: "PA" })).toMatch(/could be more than one place/);
  });

  it("formats the local send window", () => {
    expect(localWindowText({ days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" }, "Europe/Berlin")).toBe("Mon–Fri 09:00–17:00 Berlin");
    expect(localWindowText({ days: [1, 3, 4, 5], start: "10:00", end: "16:00" }, "America/New_York")).toBe("Mon, Wed–Fri 10:00–16:00 New York");
  });

  it("lists common zones first, then every other zone once", () => {
    const choices = zoneChoices();
    expect(choices.slice(0, 5).map((c) => c.zone)).toEqual(["America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles"]);
    expect(choices.map((c) => c.zone)).toContain("Australia/Perth");
    expect(choices.find((c) => c.zone === "Asia/Singapore")!.label).toBe("Singapore – Asia/Singapore");
    expect(new Set(choices.map((c) => c.zone)).size).toBe(choices.length);
    expect(ianaZone("Pacific/Auckland")).toBe("Pacific/Auckland");
    expect(ianaZone("Berlin")).toBeNull();
  });
});
