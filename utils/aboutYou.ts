/**
 * "About you" (UX redesign §10.1, approved 9 Dec 2026): role, years of
 * experience and 2–3 real achievements. Filled from the resume when one is
 * confirmed, editable, or typed. The Writer uses only these facts about the
 * sender, and the claim check holds every email to them.
 */
import type { EvidenceItem } from "./draftStore";
import type { Profile } from "./profile";

export interface AboutYou {
  role: string;
  /** Whole years of experience, or null when not given. */
  years: number | null;
  /** 1–3 real achievements, one line each. */
  achievements: string[];
  /** Filled from the resume (the user may have edited it since). */
  fromResume?: true;
  savedAt: string;
}

export const ABOUT_LIMITS = { role: 120, achievement: 200, achievements: 3, years: 60 } as const;

const line = (s: unknown, max: number) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "");

export type AboutCheck = { ok: true; about: Omit<AboutYou, "savedAt"> } | { ok: false; message: string };

/** Checks what the user typed: a role and at least one achievement. */
export function checkAbout(input: { role: unknown; years: unknown; achievements: unknown; fromResume?: boolean }): AboutCheck {
  const role = line(input.role, ABOUT_LIMITS.role);
  if (!role) return { ok: false, message: "Write your role, for example “Backend engineer”." };
  const rawYears = typeof input.years === "string" ? input.years.trim() : input.years;
  let years: number | null = null;
  if (rawYears !== "" && rawYears !== null && rawYears !== undefined) {
    const n = Number(rawYears);
    if (!Number.isInteger(n) || n < 0 || n > ABOUT_LIMITS.years) return { ok: false, message: `Years of experience: a whole number from 0 to ${ABOUT_LIMITS.years}, or leave it empty.` };
    years = n;
  }
  const achievements = (Array.isArray(input.achievements) ? input.achievements : []).map((a) => line(a, ABOUT_LIMITS.achievement)).filter(Boolean).slice(0, ABOUT_LIMITS.achievements);
  if (achievements.length === 0) return { ok: false, message: "Add at least one real achievement: something you did, with a result if you can." };
  return { ok: true, about: { role, years, achievements, ...(input.fromResume ? { fromResume: true as const } : {}) } };
}

const YEAR = /\b(19[5-9]\d|20\d\d)\b/;

/** About you from a confirmed resume: headline or latest job, years since the first job, the first 3 achievements or highlights. */
export function aboutFromProfile(p: Profile, now = new Date()): Omit<AboutYou, "savedAt"> {
  const role = line(p.headline || p.experience[0]?.title || "", ABOUT_LIMITS.role);
  const starts = p.experience.map((j) => Number(YEAR.exec(j.start ?? "")?.[1])).filter((y) => Number.isFinite(y) && y > 0);
  const years = starts.length ? Math.max(0, Math.min(ABOUT_LIMITS.years, now.getFullYear() - Math.min(...starts))) : null;
  const achievements = [...p.achievements.map((a) => a.text), ...p.experience.flatMap((j) => j.highlights.map((h) => h.text))]
    .map((t) => line(t, ABOUT_LIMITS.achievement))
    .filter(Boolean)
    .slice(0, ABOUT_LIMITS.achievements);
  return { role, years, achievements, fromResume: true };
}

/** The only facts about the sender the Writer gets (ids r, y, a1–a3). */
export function aboutItems(a: Pick<AboutYou, "role" | "years" | "achievements">): EvidenceItem[] {
  const out: EvidenceItem[] = [];
  if (a.role) out.push({ id: "r", text: `Role: ${a.role}` });
  if (a.years !== null) out.push({ id: "y", text: `Years of experience: ${a.years}` });
  a.achievements.forEach((t, i) => out.push({ id: `a${i + 1}`, text: `Achievement: ${t}` }));
  return out;
}

export function restoreAbout(raw: unknown): AboutYou | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const c = checkAbout({ role: r.role, years: r.years, achievements: r.achievements, fromResume: r.fromResume === true });
  return c.ok ? { ...c.about, savedAt: typeof r.savedAt === "string" ? r.savedAt : "" } : null;
}
