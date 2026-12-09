/**
 * Preferences (FR08, M4 profile design §6) and the link rules they share
 * with drafting (NFR06, P6): https only, no link shorteners, tracking
 * parameters removed, at most 1 link in the signature (2 per email in M6).
 * Pure.
 */

import { cleanOptOutLine, DEFAULT_OPT_OUT_LINE, OPT_OUT_OFF, optOutLineProblem } from "@/shared/optout";
import { fixAllCaps } from "./nameCase";

export const SENIORITIES = [
  ["entry", "Entry level"],
  ["mid", "Mid level"],
  ["senior", "Senior"],
  ["lead", "Lead / Principal"],
  ["manager", "Manager"],
  ["director", "Director and above"],
] as const;
export type Seniority = (typeof SENIORITIES)[number][0];

export const OPPORTUNITY_TYPES = [
  ["advertised", "Advertised jobs"],
  ["speculative", "Speculative outreach"],
  ["both", "Both"],
] as const;
export type OpportunityType = (typeof OPPORTUNITY_TYPES)[number][0];

export const REMOTE_OPTIONS = [
  ["remote", "Remote"],
  ["hybrid", "Hybrid"],
  ["onsite", "On-site"],
  ["any", "Any"],
] as const;
export type RemotePreference = (typeof REMOTE_OPTIONS)[number][0];

export type Availability = { kind: "now" } | { kind: "from"; date: string } | { kind: "notice"; weeks: number };

export interface Preferences {
  yourName: string;
  targetRoles: string[];
  /** Optional since UX redesign §10.1: missing = not given. */
  seniority?: Seniority;
  opportunityType: OpportunityType;
  /** Countries or regions where the user can work. */
  locations: string[];
  openToRelocation: boolean;
  remote: RemotePreference;
  availability: Availability;
  portfolioUrl?: string;
  resumeUrl?: string;
  signature: string;
  /** Sender 1.7.0: the line added after the signature of every email (FR18, NFR16). Never empty, even when turned off. */
  optOutLine: string;
  /** Sender 1.12.0: the user turned the opt-out line off (Settings → Your email). Missing = on. */
  optOutOff?: true;
  savedAt: string;
}

export const PREFERENCE_LIMITS = {
  roles: 5,
  roleChars: 80,
  locations: 10,
  locationChars: 80,
  nameChars: 80,
  signatureLines: 6,
  signatureChars: 400,
  signatureLinks: 1,
  emailLinks: 2,
  noticeWeeks: 26,
} as const;

// ---------------------------------------------------------------------------
// Links

export const SHORTENERS = [
  "bit.ly",
  "bitly.com",
  "tinyurl.com",
  "t.co",
  "goo.gl",
  "ow.ly",
  "buff.ly",
  "is.gd",
  "v.gd",
  "rebrand.ly",
  "cutt.ly",
  "shorturl.at",
  "tiny.cc",
  "lnkd.in",
  "rb.gy",
  "bl.ink",
  "s.id",
  "t.ly",
  "shorte.st",
  "adf.ly",
  "qr.ae",
];

const TRACKING = /^(?:utm_[a-z_]*|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|_hsenc|_hsmi|mkt_tok|trk|trkinfo|yclid|twclid|li_fat_id)$/i;

export type LinkResult = { ok: true; url: string; removedTracking: string[] } | { ok: false; message: string };

/** One link the user enters: https only, no shorteners, tracking removed. */
export function cleanLink(input: string): LinkResult {
  let v = input.trim();
  if (!v) return { ok: false, message: "Enter a link." };
  if (/^http:\/\//i.test(v)) return { ok: false, message: "Use an https:// link." };
  if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = `https://${v}`;
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    return { ok: false, message: "That isn't a valid link." };
  }
  if (url.protocol !== "https:") return { ok: false, message: "Use an https:// link." };
  if (url.username || url.password) return { ok: false, message: "Links can't contain a user name or password." };
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (!host.includes(".")) return { ok: false, message: "That isn't a valid link." };
  if (SHORTENERS.includes(host)) return { ok: false, message: "Link shorteners aren't allowed (spam filters distrust them). Use the full link." };
  const removedTracking: string[] = [];
  for (const k of [...url.searchParams.keys()]) {
    if (TRACKING.test(k)) {
      if (!removedTracking.includes(k)) removedTracking.push(k);
      url.searchParams.delete(k);
    }
  }
  let out = url.toString();
  if (url.pathname === "/" && !url.search && !url.hash && !/\/$/.test(input.trim())) out = out.replace(/\/$/, "");
  return { ok: true, url: out, removedTracking };
}

/** Links written in free text: https://…, www.…, or a bare domain with a path or common ending. */
const TEXT_LINK = /(?<![@\w.-])(?:https?:\/\/[^\s<>()]+|www\.[^\s<>()]+|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|dev|io|net|org|me|co|app|ai|de|uk|xyz|page|site|info|tech|eu|fr|nl|ch|at|ca|us)(?:\/[^\s<>()]*)?)(?![@\w-])/gi;

/**
 * Links in free text. `names` are the contact's company name and website:
 * a bare word equal to one of them ("Fly.io", "Linear.app") is the company's
 * name, not a link. A scheme, "www." or a path still makes it a link.
 */
/**
 * The signature for a first email when links are turned off (Settings →
 * Your email, 9 Dec 2026): every link removed, and a line left with only a
 * label ("LinkedIn:") or nothing dropped. Follow-ups and replies keep the
 * signature as it is.
 */
export function signatureWithoutLinks(signature: string): string {
  const out: string[] = [];
  for (const line of signature.split("\n")) {
    if (!TEXT_LINK.test(line)) {
      TEXT_LINK.lastIndex = 0;
      out.push(line);
      continue;
    }
    TEXT_LINK.lastIndex = 0;
    const left = line.replace(TEXT_LINK, "").replace(/\s*[|·•,–-]\s*$/, "").replace(/^\s*[|·•,–-]\s*/, "").trim();
    if (left && !/^[\p{L} ]{1,20}:$/u.test(left)) out.push(left);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function linksInText(text: string, names: readonly (string | null | undefined)[] = []): string[] {
  const own = new Set(names.map(bareName).filter(Boolean));
  return (text.match(TEXT_LINK) ?? [])
    .map((l) => l.replace(/[.,;:!?)]+$/, ""))
    .filter((l) => !(own.has(bareName(l)) && !/^(?:https?:\/\/|www\.)|\//i.test(l)));
}

/** "Fly.io", "https://www.fly.io/" and "fly.io" → "fly.io"; spaces removed. */
function bareName(v: string | null | undefined): string {
  return (v ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/+$/, "")
    .replace(/\s+/g, "");
}

// ---------------------------------------------------------------------------
// Signature

export const SHORTENER_IN_TEXT = new RegExp(`(?<![\\w.-])(?:https?://)?(?:www\\.)?(?:${SHORTENERS.map((h) => h.replace(/\./g, "\\.")).join("|")})/`, "i");

/** For "does the signature contain your name": lower case, no accents, single spaces. */
const fold = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

export function signatureProblems(signature: string, yourName: string): string[] {
  const out: string[] = [];
  const lines = signature.split("\n").filter((l) => l.trim());
  if (lines.length === 0) return ["Add a signature with your name."];
  if (lines.length > PREFERENCE_LIMITS.signatureLines) out.push(`Keep the signature to ${PREFERENCE_LIMITS.signatureLines} lines.`);
  if (signature.length > PREFERENCE_LIMITS.signatureChars) out.push(`Keep the signature under ${PREFERENCE_LIMITS.signatureChars} characters.`);
  if (yourName.trim() && !fold(signature).includes(fold(yourName))) out.push("The signature must contain your name, so recipients know who is writing.");
  const links = linksInText(signature);
  if (links.length > PREFERENCE_LIMITS.signatureLinks) out.push(`Use at most ${PREFERENCE_LIMITS.signatureLinks} link in the signature (emails have at most ${PREFERENCE_LIMITS.emailLinks}).`);
  for (const l of links) if (/^http:\/\//i.test(l)) out.push(`Use https for ${l}.`);
  if (SHORTENER_IN_TEXT.test(signature)) out.push("Link shorteners aren't allowed (spam filters distrust them). Use the full link.");
  return out;
}

// ---------------------------------------------------------------------------
// Validation

export interface PreferencesForm {
  yourName: string;
  targetRoles: string;
  seniority: string;
  opportunityType: string;
  locations: string;
  openToRelocation: boolean;
  remote: string;
  availabilityKind: string;
  availableFrom: string;
  noticeWeeks: string;
  portfolioUrl: string;
  resumeUrl: string;
  signature: string;
  optOutLine: string;
  /** Add the opt-out line to every email (on by default). */
  optOutOn: boolean;
}

export type PreferencesResult =
  | { ok: true; preferences: Omit<Preferences, "savedAt">; notes: string[] }
  | { ok: false; errors: Partial<Record<keyof PreferencesForm, string>> };

const oneOf = <T extends string>(options: readonly (readonly [T, string])[], v: unknown): T | null => (options.some(([o]) => o === v) ? (v as T) : null);

/** "Product Manager, Product Owner" or one per line → trimmed, de-duplicated list. */
export function splitList(text: string): string[] {
  const seen = new Set<string>();
  return text
    .split(/[\n,;]/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()));
}

export function validatePreferences(form: PreferencesForm, today = new Date()): PreferencesResult {
  const L = PREFERENCE_LIMITS;
  const errors: Partial<Record<keyof PreferencesForm, string>> = {};
  const notes: string[] = [];

  // ALL CAPS (often copied from a resume header) becomes normal case.
  const typedName = form.yourName.replace(/\s+/g, " ").trim();
  const yourName = fixAllCaps(typedName);
  if (!yourName) errors.yourName = "Enter your name as recipients should see it.";
  else if (yourName.length > L.nameChars) errors.yourName = `Keep your name under ${L.nameChars} characters.`;

  const targetRoles = splitList(form.targetRoles);
  // Optional since the shorter setup (UX redesign §10.1): empty means "not given".
  if (targetRoles.length > L.roles) errors.targetRoles = `Add at most ${L.roles} roles.`;
  else if (targetRoles.some((r) => r.length > L.roleChars)) errors.targetRoles = `Keep each role under ${L.roleChars} characters.`;

  const seniority = form.seniority ? oneOf(SENIORITIES, form.seniority) : null;
  if (form.seniority && !seniority) errors.seniority = "Pick a seniority.";
  const opportunityType = oneOf(OPPORTUNITY_TYPES, form.opportunityType);
  if (!opportunityType) errors.opportunityType = "Pick an opportunity type.";
  const remote = oneOf(REMOTE_OPTIONS, form.remote);
  if (!remote) errors.remote = "Pick a remote preference.";

  const locations = splitList(form.locations);
  if (locations.length > L.locations) errors.locations = `Add at most ${L.locations} places.`;
  else if (locations.some((l) => l.length > L.locationChars)) errors.locations = `Keep each place under ${L.locationChars} characters.`;

  let availability: Availability | null = null;
  if (form.availabilityKind === "now") availability = { kind: "now" };
  else if (form.availabilityKind === "from") {
    const d = form.availableFrom;
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));
    if (!valid) errors.availableFrom = "Pick a date.";
    else if (d < today.toISOString().slice(0, 10)) errors.availableFrom = "Pick a date from today on, or choose “Available now”.";
    else availability = { kind: "from", date: d };
  } else if (form.availabilityKind === "notice") {
    const w = Number(form.noticeWeeks);
    if (!Number.isInteger(w) || w < 1 || w > L.noticeWeeks) errors.noticeWeeks = `Enter 1 to ${L.noticeWeeks} weeks.`;
    else availability = { kind: "notice", weeks: w };
  } else errors.availabilityKind = "Pick your availability.";

  const link = (field: "portfolioUrl" | "resumeUrl", label: string): string | undefined => {
    if (!form[field].trim()) return undefined;
    const r = cleanLink(form[field]);
    if (!r.ok) {
      errors[field] = r.message;
      return undefined;
    }
    if (r.removedTracking.length) notes.push(`${label}: removed tracking (${r.removedTracking.join(", ")}).`);
    return r.url;
  };
  const portfolioUrl = link("portfolioUrl", "Portfolio link");
  const resumeUrl = link("resumeUrl", "Resume link");

  const typedSignature = form.signature.replace(/\r\n?/g, "\n").replace(/[ \t]+$/gm, "").replace(/\n{2,}/g, "\n").trim();
  const signature = fixAllCaps(typedSignature);
  if (signature !== typedSignature || yourName !== typedName) notes.push("Changed capitals to normal case in your name and signature.");
  const sigProblems = signatureProblems(signature, yourName);
  if (sigProblems.length) errors.signature = sigProblems.join(" ");

  // Turned off, the line is kept for later (the default when it isn't usable).
  const optOutOn = form.optOutOn !== false;
  const optOutProblem = optOutOn ? optOutLineProblem(form.optOutLine) : null;
  if (optOutProblem) errors.optOutLine = optOutProblem;
  const optOutLine = cleanOptOutLine(form.optOutLine) || DEFAULT_OPT_OUT_LINE;

  if (Object.keys(errors).length) return { ok: false, errors };
  const preferences: Omit<Preferences, "savedAt"> = {
    yourName,
    targetRoles,
    opportunityType: opportunityType!,
    locations,
    openToRelocation: !!form.openToRelocation,
    remote: remote!,
    availability: availability!,
    signature,
    optOutLine,
  };
  if (!optOutOn) preferences.optOutOff = true;
  if (seniority) preferences.seniority = seniority;
  if (portfolioUrl) preferences.portfolioUrl = portfolioUrl;
  if (resumeUrl) preferences.resumeUrl = resumeUrl;
  return { ok: true, preferences, notes };
}

/** Preferences → the form's fields. */
export function toForm(p: Preferences | null, defaults: { yourName?: string } = {}): PreferencesForm {
  // Your saved name and signature always win; the resume's name is only the first default.
  const fromResume = defaults.yourName ? fixAllCaps(defaults.yourName.replace(/\s+/g, " ").trim()) : "";
  return {
    yourName: p?.yourName ?? fromResume,
    targetRoles: p?.targetRoles.join("\n") ?? "",
    seniority: p?.seniority ?? "",
    opportunityType: p?.opportunityType ?? "both",
    locations: p?.locations.join("\n") ?? "",
    openToRelocation: p?.openToRelocation ?? false,
    remote: p?.remote ?? "any",
    availabilityKind: p?.availability.kind ?? "now",
    availableFrom: p?.availability.kind === "from" ? p.availability.date : "",
    noticeWeeks: p?.availability.kind === "notice" ? String(p.availability.weeks) : "",
    portfolioUrl: p?.portfolioUrl ?? "",
    resumeUrl: p?.resumeUrl ?? "",
    signature: p?.signature ?? fromResume,
    // Preferences saved before 1.7.0 have none: they get the default line.
    optOutLine: p?.optOutLine || DEFAULT_OPT_OUT_LINE,
    optOutOn: p?.optOutOff !== true,
  };
}

/** The opt-out line each email is queued with: the user's (or the default), or OPT_OUT_OFF when turned off (sender 1.12.0). */
export function optOutLineOf(p: Pick<Preferences, "optOutLine" | "optOutOff"> | null | undefined): string {
  if (p?.optOutOff) return OPT_OUT_OFF;
  return p?.optOutLine || DEFAULT_OPT_OUT_LINE;
}

/** Shown when the opt-out line is turned off. */
export const OPT_OUT_OFF_NOTE = "Emails without an easy way to opt out get more spam reports.";

/** Stored value → Preferences, or null when it no longer passes the rules. Past "from" dates are kept (they just mean "now"). */
export function restorePreferences(raw: unknown): Preferences | null {
  if (typeof raw !== "object" || raw === null) return null;
  const v = raw as Partial<Preferences>;
  if (!Array.isArray(v.targetRoles) || !Array.isArray(v.locations) || typeof v.availability !== "object" || v.availability === null) return null;
  const form = toForm({ ...(v as Preferences) });
  const r = validatePreferences(form, new Date(0));
  if (!r.ok) return null;
  return { ...r.preferences, savedAt: typeof v.savedAt === "string" ? v.savedAt : "" };
}

export function availabilityText(a: Availability): string {
  if (a.kind === "now") return "Available now";
  if (a.kind === "from") return `Available from ${a.date}`;
  return `Notice period: ${a.weeks} week${a.weeks === 1 ? "" : "s"}`;
}
