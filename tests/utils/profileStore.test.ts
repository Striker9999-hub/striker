import { beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { validateProfile, type Profile } from "@/utils/profile";
import {
  PROFILE_STORAGE_KEYS,
  confirmProfile,
  discardDraft,
  loadConfirmedProfile,
  loadConsent,
  loadPreferences,
  loadProfileState,
  loadReadiness,
  loadSample,
  loadTemplate,
  saveConsent,
  saveDraft,
  savePreferences,
  saveSample,
  saveTemplate,
  updateConfirmed,
  updateDraft,
} from "@/utils/profileStore";
import { deleteAllLocalData } from "@/utils/settings";

const NOW = new Date("2026-12-06T10:00:00.000Z");
const profile = (name: string): Profile =>
  validateProfile({ name, headline: "Engineer", skills: [{ name: "TypeScript", evidence: "TypeScript", check: "found" }] }, "resume").profile;

const PREFS = {
  yourName: "Jane Doe",
  targetRoles: ["Engineer"],
  seniority: "senior" as const,
  opportunityType: "both" as const,
  locations: ["Germany"],
  openToRelocation: false,
  remote: "any" as const,
  availability: { kind: "now" as const },
  signature: "Jane Doe",
  optOutLine: "If the timing isn't right, just let me know and I'll hold off for now.",
};
const SAMPLE = { text: "Hi Anna,\nI build things.\nBest,\nJane", greeting: "Hi {first_name},", closing: "Best,", callToAction: "", tone: "friendly" as const };

beforeEach(() => fakeBrowser.reset());

describe("profile drafts and confirmation", () => {
  it("keeps the confirmed profile in use until a new draft is confirmed", async () => {
    expect(await loadProfileState()).toEqual({ confirmed: null, draft: null });
    await saveDraft(profile("Jane"), { source: "pdf", fileName: "cv.pdf", flagged: 1 }, NOW);
    expect(await loadConfirmedProfile()).toBeNull();
    const confirmed = await confirmProfile(profile("Jane"), NOW);
    expect(confirmed.confirmedAt).toBe(NOW.toISOString());
    expect((await loadProfileState()).draft).toBeNull();

    await saveDraft(profile("Jane v2"), { source: "docx", flagged: 0 }, NOW);
    const state = await loadProfileState();
    expect(state.confirmed?.name).toBe("Jane");
    expect(state.draft).toMatchObject({ name: "Jane v2", source: "docx", flagged: 0, extractedAt: NOW.toISOString() });
    expect(await loadConfirmedProfile()).toMatchObject({ name: "Jane" });

    await updateDraft({ ...profile("Jane v3") });
    expect((await loadProfileState()).draft?.name).toBe("Jane v3");
    await discardDraft();
    expect(await loadProfileState()).toMatchObject({ confirmed: { name: "Jane" }, draft: null });
  });

  it("saves edits to the confirmed profile and keeps it confirmed", async () => {
    expect(await updateConfirmed(profile("x"))).toBeNull();
    await confirmProfile(profile("Jane"), NOW);
    const edited = await updateConfirmed({ ...profile("Jane"), headline: "Staff Engineer" });
    expect(edited).toMatchObject({ headline: "Staff Engineer", confirmedAt: NOW.toISOString() });
    expect((await loadConfirmedProfile())?.headline).toBe("Staff Engineer");
  });

  it("never stores resume text, and ignores tampered values", async () => {
    await saveDraft(profile("Jane"), { source: "paste", flagged: 0 }, NOW);
    const raw = JSON.stringify(await browser.storage.local.get(null));
    expect(raw).not.toMatch(/resumeText|"text":"Jane Doe\\nSenior/);
    await browser.storage.local.set({ profile: { confirmed: { name: "No date" }, draft: "junk" } });
    expect(await loadProfileState()).toEqual({ confirmed: null, draft: null });
  });
});

describe("sample, preferences, consent and readiness", () => {
  it("round-trips and reports readiness", async () => {
    expect(await loadReadiness()).toEqual({ about: false, profile: false, sample: false, preferences: false, ready: false, template: false, draftWaiting: false });
    await saveSample(SAMPLE, NOW);
    expect(await loadSample()).toEqual({ ...SAMPLE, savedAt: NOW.toISOString() });
    await savePreferences(PREFS, NOW);
    expect(await loadPreferences()).toEqual({ ...PREFS, savedAt: NOW.toISOString() });
    await saveDraft(profile("Jane"), { source: "pdf", flagged: 0 }, NOW);
    expect(await loadReadiness()).toMatchObject({ profile: false, ready: false, draftWaiting: true });
    await confirmProfile(profile("Jane"), NOW);
    // Ready = About you (here filled from the resume when it has a role and an achievement) and your name and signature.
    const r = await loadReadiness();
    expect(r).toMatchObject({ profile: true, sample: true, preferences: true, template: false, draftWaiting: false });
    expect(r.ready).toBe(r.about);
    await saveTemplate({ subject: "Hello from a {job_title} fan", body: "Hi {first_name},\n\nI like {company}.\n\nBest regards,", fallbacks: { first_name: { mode: "text", text: "there" } } }, NOW);
    expect(await loadTemplate()).toMatchObject({ subject: "Hello from a {job_title} fan", savedAt: NOW.toISOString() });
    expect((await loadReadiness()).template).toBe(true);
    // A stored template that no longer passes the checks is ignored.
    await browser.storage.local.set({ emailTemplate: { subject: "Re: hi", body: "Hi {name}," } });
    expect(await loadTemplate()).toBeNull();
  });

  it("asks for consent once, and Delete all data clears everything", async () => {
    expect(await loadConsent()).toBeNull();
    await saveConsent(NOW);
    expect(await loadConsent()).toBe(NOW.toISOString());
    await saveSample(SAMPLE, NOW);
    await savePreferences(PREFS, NOW);
    await confirmProfile(profile("Jane"), NOW);
    await saveTemplate({ subject: "Hi", body: "Hi {first_name},\n\nBest,", fallbacks: {} }, NOW);
    await deleteAllLocalData();
    const left = await browser.storage.local.get(null);
    expect(PROFILE_STORAGE_KEYS.filter((k) => k in left)).toEqual([]);
    expect(await loadConsent()).toBeNull();
  });
});
