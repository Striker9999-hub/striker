import { beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { aboutFromProfile, aboutItems, checkAbout } from "@/utils/aboutYou";
import type { Profile } from "@/utils/profile";
import { confirmProfile, loadAboutForWriter, loadReadiness, saveAboutYou, savePreferences } from "@/utils/profileStore";

const PROFILE = {
  name: "Jane Doe",
  headline: "Backend engineer",
  skills: [{ name: "Kafka", origin: "own" }],
  experience: [
    { title: "Senior Engineer", company: "Luxoft", start: "Mar 2019", end: "", origin: "own", highlights: [{ text: "Cut p99 latency by 40%", origin: "own" }] },
    { title: "Engineer", company: "Acme", start: "2016", end: "2019", origin: "own", highlights: [{ text: "Built the billing service", origin: "own" }] },
  ],
  projects: [],
  achievements: [{ text: "Speaker at KafkaConf 2024", origin: "own" }],
  education: [],
} as unknown as Profile;

beforeEach(() => fakeBrowser.reset());

describe("About you (UX redesign §10.1)", () => {
  it("is filled from the resume: headline, years since the first job, first 3 achievements", () => {
    expect(aboutFromProfile(PROFILE, new Date("2026-12-09"))).toEqual({
      role: "Backend engineer",
      years: 10,
      achievements: ["Speaker at KafkaConf 2024", "Cut p99 latency by 40%", "Built the billing service"],
      fromResume: true,
    });
  });
  it("needs a role and one achievement; years are optional", () => {
    expect(checkAbout({ role: " ", years: "", achievements: ["x"] })).toMatchObject({ ok: false });
    expect(checkAbout({ role: "Engineer", years: "", achievements: ["", " "] })).toMatchObject({ ok: false, message: expect.stringMatching(/achievement/) });
    expect(checkAbout({ role: "Engineer", years: "abc", achievements: ["x"] })).toMatchObject({ ok: false });
    expect(checkAbout({ role: "Engineer", years: "", achievements: ["a", "b", "c", "d"] })).toEqual({ ok: true, about: { role: "Engineer", years: null, achievements: ["a", "b", "c"] } });
  });
  it("gives the Writer only these items", () => {
    expect(aboutItems({ role: "Engineer", years: 5, achievements: ["Did X"] })).toEqual([
      { id: "r", text: "Role: Engineer" },
      { id: "y", text: "Years of experience: 5" },
      { id: "a1", text: "Achievement: Did X" },
    ]);
  });
  it("the Writer uses the saved About you, else the resume's; AI writing is ready with About you and your name", async () => {
    expect(await loadAboutForWriter()).toBeNull();
    await confirmProfile(PROFILE);
    expect((await loadAboutForWriter())!.role).toBe("Backend engineer");
    await saveAboutYou({ role: "Data engineer", years: 3, achievements: ["Moved 2 TB a day"] });
    expect(await loadAboutForWriter()).toMatchObject({ role: "Data engineer", achievements: ["Moved 2 TB a day"] });
    expect((await loadReadiness()).ready).toBe(false);
    await savePreferences({ yourName: "Jane", targetRoles: ["Backend Engineer"], seniority: "senior", opportunityType: "speculative", locations: ["Berlin"], openToRelocation: false, remote: "hybrid", availability: { kind: "now" }, signature: "Jane", optOutLine: "If the timing isn't right, just let me know and I'll hold off for now." });
    expect((await loadReadiness()).ready).toBe(true);
  });
});
