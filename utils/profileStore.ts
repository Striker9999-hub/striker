/**
 * Storage for the profile page (M4 profile design §7). chrome.storage.local
 * only. Kept: the confirmed profile, a draft profile awaiting confirmation,
 * the sample email, preferences, the email template (M6, FR30) and the
 * one-time Gemini consent. Not kept:
 * the resume file, its text, Gemini's raw reply (P4). Every loader
 * re-validates, so a stored value that no longer passes the rules is
 * ignored, never trusted. "Delete all data" clears all of it.
 */
import { openApp, ROUTES } from "./appNav";
import { aboutFromProfile, restoreAbout, type AboutYou } from "./aboutYou";
import { validateProfile, type Profile } from "./profile";
import { restorePreferences, type Preferences, signatureWithoutLinks } from "./preferences";
import type { ResumeSource } from "./resumeText";
import { restoreSample, type SampleEmail } from "./sampleEmail";
import { restoreTemplate, type EmailTemplate } from "./template";

export type ProfileSection = "resume" | "sample" | "template" | "preferences";

/** Opens Profile in the Striker app, at a section (M9). */
export async function openProfilePage(section?: ProfileSection): Promise<void> {
  await openApp(section ? `${ROUTES.profile}/${section}` : ROUTES.profile);
}

const KEYS = { profile: "profile", sample: "sampleEmail", template: "emailTemplate", preferences: "preferences", consent: "profileConsent", about: "aboutYou" } as const;

export interface ConfirmedProfile extends Profile {
  confirmedAt: string;
}
export interface DraftProfile extends Profile {
  extractedAt: string;
  source: ResumeSource;
  fileName?: string;
  /** How many items failed the quote check at extraction. */
  flagged: number;
}
export interface ProfileState {
  confirmed: ConfirmedProfile | null;
  draft: DraftProfile | null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : "");

async function get(key: string): Promise<unknown> {
  return (await browser.storage.local.get(key))[key];
}

function restoreConfirmed(raw: unknown): ConfirmedProfile | null {
  if (!isRecord(raw) || !str(raw.confirmedAt)) return null;
  return { ...validateProfile(raw, "own").profile, confirmedAt: str(raw.confirmedAt) };
}

function restoreDraft(raw: unknown): DraftProfile | null {
  if (!isRecord(raw) || !str(raw.extractedAt)) return null;
  const source: ResumeSource = raw.source === "pdf" || raw.source === "docx" ? raw.source : "paste";
  const d: DraftProfile = { ...validateProfile(raw, "own").profile, extractedAt: str(raw.extractedAt), source, flagged: Number.isInteger(raw.flagged) ? (raw.flagged as number) : 0 };
  if (str(raw.fileName)) d.fileName = str(raw.fileName).slice(0, 200);
  return d;
}

export async function loadProfileState(): Promise<ProfileState> {
  const raw = await get(KEYS.profile);
  if (!isRecord(raw)) return { confirmed: null, draft: null };
  return { confirmed: restoreConfirmed(raw.confirmed), draft: restoreDraft(raw.draft) };
}

async function saveState(state: ProfileState): Promise<void> {
  if (!state.confirmed && !state.draft) await browser.storage.local.remove(KEYS.profile);
  else await browser.storage.local.set({ [KEYS.profile]: { ...(state.confirmed ? { confirmed: state.confirmed } : {}), ...(state.draft ? { draft: state.draft } : {}) } });
}

/** A new draft from extraction. The confirmed profile stays in use until this one is confirmed. */
export async function saveDraft(profile: Profile, meta: { source: ResumeSource; fileName?: string; flagged: number }, now = new Date()): Promise<DraftProfile> {
  const state = await loadProfileState();
  const draft: DraftProfile = { ...profile, extractedAt: now.toISOString(), source: meta.source, flagged: meta.flagged };
  if (meta.fileName) draft.fileName = meta.fileName;
  await saveState({ ...state, draft });
  return draft;
}

/** Edits to the draft (not yet confirmed). */
export async function updateDraft(profile: Profile): Promise<void> {
  const state = await loadProfileState();
  if (!state.draft) return;
  await saveState({ ...state, draft: { ...state.draft, ...profile } });
}

export async function discardDraft(): Promise<void> {
  const state = await loadProfileState();
  await saveState({ ...state, draft: null });
}

/** Confirms a profile: it becomes the one drafting uses (FR06), and the draft is cleared. */
export async function confirmProfile(profile: Profile, now = new Date()): Promise<ConfirmedProfile> {
  const confirmed: ConfirmedProfile = { ...validateProfile(profile, "own").profile, confirmedAt: now.toISOString() };
  await saveState({ confirmed, draft: null });
  return confirmed;
}

/** Edits to the confirmed profile: saved straight away, and it stays confirmed. */
export async function updateConfirmed(profile: Profile): Promise<ConfirmedProfile | null> {
  const state = await loadProfileState();
  if (!state.confirmed) return null;
  const confirmed: ConfirmedProfile = { ...validateProfile(profile, "own").profile, confirmedAt: state.confirmed.confirmedAt };
  await saveState({ ...state, confirmed });
  return confirmed;
}

/** What drafting (M6) reads: the confirmed profile only. */
export async function loadConfirmedProfile(): Promise<ConfirmedProfile | null> {
  return (await loadProfileState()).confirmed;
}

export async function loadSample(): Promise<SampleEmail | null> {
  return restoreSample(await get(KEYS.sample));
}

export async function saveSample(sample: Omit<SampleEmail, "savedAt">, now = new Date()): Promise<SampleEmail> {
  const saved: SampleEmail = { ...sample, savedAt: now.toISOString() };
  await browser.storage.local.set({ [KEYS.sample]: saved });
  return saved;
}

export async function deleteSample(): Promise<void> {
  await browser.storage.local.remove(KEYS.sample);
}

/** The email template (FR30): for contacts whose research is weak, or when the user chooses it. */
export async function loadTemplate(): Promise<EmailTemplate | null> {
  return restoreTemplate(await get(KEYS.template));
}

export async function saveTemplate(template: Omit<EmailTemplate, "savedAt">, now = new Date()): Promise<EmailTemplate> {
  const saved: EmailTemplate = { ...template, savedAt: now.toISOString() };
  await browser.storage.local.set({ [KEYS.template]: saved });
  return saved;
}

export async function deleteTemplate(): Promise<void> {
  await browser.storage.local.remove(KEYS.template);
}

export async function loadPreferences(): Promise<Preferences | null> {
  return restorePreferences(await get(KEYS.preferences));
}

/** Settings → Your email: links in first emails (on by default). Off strips them from the signature of first emails only. */
export const FIRST_EMAIL_LINKS_KEY = "firstEmailLinks";

export async function loadFirstEmailLinks(): Promise<boolean> {
  return (await get(FIRST_EMAIL_LINKS_KEY)) !== false;
}

export async function saveFirstEmailLinks(on: boolean): Promise<void> {
  await browser.storage.local.set({ [FIRST_EMAIL_LINKS_KEY]: on });
}

/** The signature added to first emails, with or without its links. */
export async function loadFirstEmailSignature(prefs: Pick<Preferences, "signature"> | null): Promise<string> {
  const sig = prefs?.signature ?? "";
  return (await loadFirstEmailLinks()) ? sig : signatureWithoutLinks(sig);
}

export async function savePreferences(preferences: Omit<Preferences, "savedAt">, now = new Date()): Promise<Preferences> {
  const saved: Preferences = { ...preferences, savedAt: now.toISOString() };
  await browser.storage.local.set({ [KEYS.preferences]: saved });
  return saved;
}

/** The one-time agreement to send resume text to Gemini (P3). */
export async function loadConsent(): Promise<string | null> {
  const raw = await get(KEYS.consent);
  return isRecord(raw) && str(raw.at) ? str(raw.at) : null;
}

export async function saveConsent(now = new Date()): Promise<void> {
  await browser.storage.local.set({ [KEYS.consent]: { at: now.toISOString() } });
}

// ---------------------------------------------------------------------------
// About you (UX redesign §10.1): the only facts about the sender the Writer uses.

export async function loadAboutYou(): Promise<AboutYou | null> {
  return restoreAbout((await browser.storage.local.get(KEYS.about))[KEYS.about]);
}

export async function saveAboutYou(about: Omit<AboutYou, "savedAt">, now = new Date()): Promise<AboutYou> {
  const saved: AboutYou = { ...about, savedAt: now.toISOString() };
  await browser.storage.local.set({ [KEYS.about]: saved });
  return saved;
}

/** What the Writer uses: the saved About you, else one filled from the confirmed resume (when it has a role and an achievement). */
export async function loadAboutForWriter(now = new Date()): Promise<Pick<AboutYou, "role" | "years" | "achievements"> | null> {
  const saved = await loadAboutYou();
  if (saved) return saved;
  const profile = await loadConfirmedProfile();
  if (!profile) return null;
  const derived = aboutFromProfile(profile, now);
  return derived.role && derived.achievements.length ? derived : null;
}

export interface Readiness {
  /** About you is saved or can be filled from the resume: AI personal lines may start. */
  about: boolean;
  profile: boolean;
  sample: boolean;
  preferences: boolean;
  /** About you and your name and signature (preferences): AI writing may start. The sample email is optional. */
  ready: boolean;
  /** A template is saved (optional: needed for contacts whose research is weak, FR30). */
  template: boolean;
  /** A draft profile is waiting for confirmation. */
  draftWaiting: boolean;
}

export async function loadReadiness(): Promise<Readiness> {
  const [state, sample, preferences, template, about] = await Promise.all([loadProfileState(), loadSample(), loadPreferences(), loadTemplate(), loadAboutForWriter()]);
  const r = { about: !!about, profile: !!state.confirmed, sample: !!sample, preferences: !!preferences };
  return { ...r, ready: r.about && r.preferences, template: !!template, draftWaiting: !!state.draft };
}

/** Storage keys this module owns, for docs and tests. */
export const PROFILE_STORAGE_KEYS = Object.values(KEYS);
