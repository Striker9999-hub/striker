/**
 * Recipient time zones for contact import (M4 design §3.1–§3.3). Pure.
 *
 * Accepts IANA names ("Europe/Berlin") and place text ("Berlin, Germany",
 * "Sydney, NSW", "Austin, TX", "UK"). A country with one time zone maps from
 * its name alone; a country with several maps only when a region or city
 * settles it. Anything else is "unknown" with a reason. Never guessed.
 */
import { isValidTimeZone } from "@/shared/limits";
import { AMBIGUOUS_ALONE, COMMON_ZONES, COUNTRIES, type CountryTz } from "./tzData";

export type ZoneResult =
  | { ok: true; zone: string; via: "time_zone" | "place" }
  /** The location named only a multi-zone country: its main zone (tzData mainZone). */
  | { ok: true; zone: string; via: "country_main"; country: string }
  /** "remote": a remote job with no place that settles a zone (the fallback zone is used, with a warning). */
  | { ok: false; reason: "several_zones" | "ambiguous" | "unrecognized" | "invalid_time_zone" | "remote"; place?: string };

/** Common area names the place index can't read (normalised, as normalizePlace gives them). */
const AREA_ALIASES: ReadonlyMap<string, string> = new Map([
  ["sf bay", "America/Los_Angeles"], // "SF Bay Area"
  ["bay", "America/Los_Angeles"], // "Bay Area", "Greater Bay Area"
  ["san francisco bay", "America/Los_Angeles"],
  ["east bay", "America/Los_Angeles"],
  ["south bay", "America/Los_Angeles"],
  ["silicon valley", "America/Los_Angeles"],
]);

/** "Remote", "Remote - US", "Anywhere", "Work from home": words that name no place. */
const REMOTE_WORDS = /\b(?:fully\s+|100%\s*)?(?:remote|anywhere|worldwide|work\s+from\s+home|wfh)\b/gi;

/** Lower-case, no accents or dots, "saint" → "st", "Greater …"/"… Area" removed. */
export function normalizePlace(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[.'’]/g, "")
    .replace(/[-_]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^greater /, "")
    .replace(/ (metropolitan area|metro area|area|metroplex|metropolitan|metro)$/, "")
    .replace(/^saint /, "st ")
    .replace(/ saint /g, " st ")
    .trim();
}

interface Indexed {
  country: CountryTz;
  regions: Map<string, string | null>;
  cities: Map<string, string>;
}

const INDEX: Indexed[] = COUNTRIES.map((country) => ({
  country,
  regions: new Map(Object.entries(country.regions ?? {}).map(([k, v]) => [normalizePlace(k), v])),
  cities: new Map(Object.entries(country.cities ?? {}).map(([k, v]) => [normalizePlace(k), v])),
}));

const BY_COUNTRY_NAME = new Map<string, Indexed>();
for (const entry of INDEX) for (const n of entry.country.names) BY_COUNTRY_NAME.set(normalizePlace(n), entry);

const AMBIGUOUS = new Set(AMBIGUOUS_ALONE.map(normalizePlace));

/** Cities listed in exactly one country, usable without a country. */
const BARE_CITIES = new Map<string, string>();
{
  const seen = new Map<string, Set<string>>();
  for (const entry of INDEX) {
    for (const [city, zone] of entry.cities) {
      seen.set(city, (seen.get(city) ?? new Set()).add(zone));
      BARE_CITIES.set(city, zone);
    }
  }
  for (const [city, zones] of seen) {
    const countries = INDEX.filter((e) => e.cities.has(city)).length;
    if (zones.size > 1 || countries > 1 || AMBIGUOUS.has(city)) BARE_CITIES.delete(city);
  }
}

const ALL_ZONES: readonly string[] = (() => {
  try {
    return Intl.supportedValuesOf("timeZone");
  } catch {
    return COMMON_ZONES.map((z) => z.zone);
  }
})();
const ZONE_BY_LOWER = new Map(ALL_ZONES.map((z) => [z.toLowerCase(), z]));

/** An IANA name, in its usual spelling, or null. */
export function ianaZone(text: string | undefined): string | null {
  const v = (text ?? "").trim();
  if (!v.includes("/") && !/^(utc|gmt|etc\/)/i.test(v)) return null;
  if (!isValidTimeZone(v)) return null;
  return ZONE_BY_LOWER.get(v.toLowerCase()) ?? v;
}

/** Splits "Austin, TX" or "Austin TX" into normalised parts. */
function placeParts(text: string): string[] {
  const parts = text.split(/[,;|]/).map(normalizePlace).filter(Boolean);
  if (parts.length === 1) {
    const words = parts[0]!.split(" ");
    const last = words.at(-1)!;
    if (words.length > 1 && (BY_COUNTRY_NAME.has(last) || INDEX.some((e) => e.regions.has(last)))) {
      return [words.slice(0, -1).join(" "), last];
    }
  }
  return parts;
}

/** Each part, and each part joined with the next ("cambridge ma"). */
function cityCandidates(parts: readonly string[]): string[] {
  const out = [...parts];
  for (let i = 0; i + 1 < parts.length; i++) out.push(`${parts[i]} ${parts[i + 1]}`);
  return out;
}

interface Reading {
  entry: Indexed;
  region?: string;
}

/** One way to read the text: which zone (or why none). */
function zoneFor(reading: Reading, parts: readonly string[]): { zone: string | null; byCity: boolean } {
  const { entry } = reading;
  for (const c of cityCandidates(parts)) {
    const zone = entry.cities.get(c);
    if (zone) return { zone, byCity: true };
  }
  const regionKeys = reading.region !== undefined ? [reading.region] : parts.filter((p) => entry.regions.has(p));
  for (const key of regionKeys) {
    const zone = entry.regions.get(key);
    if (zone) return { zone, byCity: false };
  }
  return { zone: entry.country.zone ?? null, byCity: false };
}

/**
 * The country a place text names, by its display name ("United Kingdom"
 * for "London, UK"), or null. Only a country named in the text, or a
 * region that belongs to one country ("Sydney, NSW"); a city alone or an
 * ambiguous word ("Georgia") gives null. Never guessed (M5.1 design §2).
 */
export function countryOf(text: string | undefined): string | null {
  const parts = placeParts((text ?? "").trim());
  if (parts.length === 0) return null;
  const countryPart = [...parts].reverse().find((p) => BY_COUNTRY_NAME.has(p));
  if (countryPart) {
    if (parts.length === 1 && AMBIGUOUS.has(countryPart)) return null;
    const entry = BY_COUNTRY_NAME.get(countryPart)!;
    const alsoRegion = INDEX.some((e) => e !== entry && e.regions.has(countryPart));
    if (alsoRegion && AMBIGUOUS.has(countryPart)) {
      // "Atlanta, Georgia" vs "Tbilisi, Georgia": only a city settles it.
      const byCity = INDEX.filter((e) => cityCandidates(parts).some((c) => e.cities.has(c)));
      return byCity.length === 1 ? byCity[0]!.country.names[0]! : null;
    }
    return entry.country.names[0]!;
  }
  const last = parts.at(-1)!;
  const owners = INDEX.filter((e) => e.regions.has(last));
  return owners.length === 1 && !(parts.length === 1 && AMBIGUOUS.has(last)) ? owners[0]!.country.names[0]! : null;
}

/** Resolves place text (no IANA names; see resolveTimeZone). */
export function resolvePlace(text: string | undefined): ZoneResult {
  const raw = (text ?? "").trim();
  const alias = AREA_ALIASES.get(normalizePlace(raw));
  if (alias) return { ok: true, zone: alias, via: "place" };
  if (REMOTE_WORDS.test(raw)) {
    REMOTE_WORDS.lastIndex = 0;
    // "Remote, Germany" still says where; "Remote" or "Remote, US" doesn't.
    const rest = raw.replace(REMOTE_WORDS, " ").replace(/[()[\]\-–—/]+/g, " ").replace(/^[\s,;|]+|[\s,;|]+$/g, "").trim();
    const r = rest ? resolvePlace(rest) : null;
    return r?.ok ? r : { ok: false, reason: "remote", place: raw };
  }
  return resolveKnownPlace(raw);
}

function resolveKnownPlace(raw: string): ZoneResult {
  const parts = placeParts(raw);
  if (parts.length === 0) return { ok: false, reason: "unrecognized" };

  // Readings: a country named in the text (last one wins), else a region.
  const readings: Reading[] = [];
  const countryPart = [...parts].reverse().find((p) => BY_COUNTRY_NAME.has(p));
  if (countryPart) {
    readings.push({ entry: BY_COUNTRY_NAME.get(countryPart)! });
    // A country name that is also a region elsewhere ("Georgia").
    for (const e of INDEX) if (e !== readings[0]!.entry && e.regions.has(countryPart)) readings.push({ entry: e, region: countryPart });
  } else {
    const last = parts.at(-1)!;
    for (const e of INDEX) if (e.regions.has(last)) readings.push({ entry: e, region: last });
  }

  if (readings.length === 0) {
    for (const c of cityCandidates(parts)) {
      const zone = BARE_CITIES.get(c);
      if (zone) return { ok: true, zone, via: "place" };
    }
    if (parts.some((p) => AMBIGUOUS.has(p))) return { ok: false, reason: "ambiguous", place: raw };
    return { ok: false, reason: "unrecognized", place: raw };
  }

  // A lone ambiguous word ("Georgia", "Washington", "Victoria") is never read one way.
  if (parts.length === 1 && AMBIGUOUS.has(parts[0]!)) return { ok: false, reason: "ambiguous", place: raw };
  const answers = readings.map((r) => ({ r, ...zoneFor(r, parts) }));
  const byCity = answers.filter((a) => a.byCity && a.zone);
  if (byCity.length === 1) return { ok: true, zone: byCity[0]!.zone!, via: "place" };
  if (readings.length > 1) {
    const zones = new Set(answers.map((a) => a.zone));
    if (zones.size === 1 && answers[0]!.zone) return { ok: true, zone: answers[0]!.zone, via: "place" };
    return { ok: false, reason: "ambiguous", place: raw };
  }
  const only = answers[0]!;
  if (only.zone) return { ok: true, zone: only.zone, via: "place" };
  // Only the country named ("Spain", "USA, United States"): its main zone.
  // A region or city that doesn't settle it ("Texas", "Paris, TX") stays unknown.
  const country = only.r.entry.country;
  if (country.mainZone && parts.every((p) => BY_COUNTRY_NAME.get(p) === only.r.entry)) return { ok: true, zone: country.mainZone, via: "country_main", country: country.names[0]! };
  return { ok: false, reason: "several_zones", place: raw };
}

export interface ZoneInputs {
  /** A "Time zone" column. */
  timeZone?: string;
  /** "Location", "City", "State", "Country" columns, in that order. */
  places?: readonly (string | undefined)[];
}

/**
 * The contact's zone from its own columns: a valid "Time zone" value wins,
 * then the place text (location, or city + state + country joined).
 */
export function resolveTimeZone(input: ZoneInputs): ZoneResult | null {
  const tz = input.timeZone?.trim();
  const places = (input.places ?? []).map((p) => p?.trim() ?? "").filter(Boolean);
  if (tz) {
    const zone = ianaZone(tz);
    if (zone) return { ok: true, zone, via: "time_zone" };
  }
  if (places.length) {
    const asIana = places.length === 1 ? ianaZone(places[0]) : null;
    if (asIana) return { ok: true, zone: asIana, via: "time_zone" };
    return resolvePlace(places.join(", "));
  }
  return tz ? { ok: false, reason: "invalid_time_zone", place: tz } : null;
}

/** "Spain's main time zone — add a city to be exact" (FR03, preview label for country_main). */
export function countryMainLabel(location: string | undefined): string {
  const country = countryOf(location);
  if (!country) return "The country's main time zone — add a city to be exact";
  return `${country}${country.endsWith("s") ? "'" : "'s"} main time zone — add a city to be exact`;
}

/** "America/New_York" → "New York"; "America/Argentina/Buenos_Aires" → "Buenos Aires". */
export function zoneCity(zone: string): string {
  return (zone.split("/").at(-1) ?? zone).replace(/_/g, " ");
}

/** Common zones first, then every other IANA zone, for the list-default picker. */
export function zoneChoices(): { zone: string; label: string }[] {
  const common = new Set(COMMON_ZONES.map((z) => z.zone));
  return [
    ...COMMON_ZONES.map((z) => ({ zone: z.zone, label: `${z.label} – ${z.zone}` })),
    ...ALL_ZONES.filter((z) => !common.has(z)).map((zone) => ({ zone, label: zone.replace(/_/g, " ") })),
  ];
}

/** Why a place couldn't be read, for the preview. */
export function zoneProblemMessage(r: Extract<ZoneResult, { ok: false }>): string {
  const p = r.place ? `"${r.place}"` : "The location";
  switch (r.reason) {
    case "several_zones":
      return `${p} spans more than one time zone; add a city to pin it down.`;
    case "ambiguous":
      return `${p} could be more than one place; add the state or country.`;
    case "unrecognized":
      return `Couldn't tell the time zone from ${p}.`;
    case "invalid_time_zone":
      return `${p} isn't a time zone name like Europe/Berlin.`;
    case "remote":
      return `${p} is a remote role with no place; pick a time zone for this contact.`;
  }
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Mon–Fri 09:00–17:00 Berlin" (days compressed into ranges). */
export function localWindowText(window: { days: readonly number[]; start: string; end: string }, zone: string): string {
  const days = [...new Set(window.days)].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b);
  const ranges: string[] = [];
  for (let i = 0; i < days.length; i++) {
    let j = i;
    while (j + 1 < days.length && days[j + 1] === days[j]! + 1) j++;
    ranges.push(j > i + 1 ? `${DAY_NAMES[days[i]!]}–${DAY_NAMES[days[j]!]}` : days.slice(i, j + 1).map((d) => DAY_NAMES[d]).join(", "));
    i = j;
  }
  return `${ranges.join(", ")} ${window.start}–${window.end} ${zoneCity(zone)}`;
}

/** "9", "17", "9:30" from "09:00", "17:00", "09:30". */
const shortHour = (t: string) => t.replace(/^0(?=\d)/, "").replace(/:00$/, "");

/** One line for a contact's sending hours: "New York, Mon–Fri 9–17". */
export function zoneLine(window: { days: readonly number[]; start: string; end: string }, zone: string): string {
  const days = localWindowText(window, zone).split(` ${window.start}–`)[0];
  return `${zoneCity(zone)}, ${days} ${shortHour(window.start)}–${shortHour(window.end)}`;
}

/** Every place name Striker knows: countries, regions (not 2-letter codes), cities, and IANA zone cities. */
const KNOWN_PLACES: ReadonlySet<string> = (() => {
  const out = new Set<string>();
  for (const e of INDEX) {
    for (const n of e.country.names) if (normalizePlace(n).length > 3) out.add(normalizePlace(n));
    for (const k of e.regions.keys()) if (k.length > 3) out.add(k);
    for (const k of e.cities.keys()) out.add(k);
  }
  for (const z of ALL_ZONES) if (z.includes("/")) out.add(normalizePlace(zoneCity(z)));
  for (const a of AMBIGUOUS) out.add(a);
  return out;
})();

/**
 * True when the text is only a place ("London", "Berlin, Germany", "Texas"):
 * a company cell that looks like a city usually means the columns were
 * mapped wrong (draft quality fixes, 9 Dec 2026). A name with other words
 * ("London Stock Exchange", "Berlin Labs") is not a place.
 */
export function looksLikePlace(text: string | undefined): boolean {
  const parts = (text ?? "").split(/[,;|]/).map(normalizePlace).filter(Boolean);
  return parts.length > 0 && parts.every((p) => KNOWN_PLACES.has(p));
}
