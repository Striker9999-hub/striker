/**
 * Setup wizard state (M3 design §3). Progress is saved after every step so
 * closing the tab never loses work (NFR08); everything stays in
 * chrome.storage.local and is cleared by delete-all.
 */
import { openApp, ROUTES } from "./appNav";
import { storage } from "wxt/utils/storage";

export const STEP_IDS = ["welcome", "copy", "script", "tabs", "deploy", "url", "code", "connect", "pace", "ai", "test", "done"] as const;

/** The written setup guide, the same steps with screenshots (docs/setup-guide.md). */
export const SETUP_GUIDE_URL = "https://github.com/Striker9999-hub/striker/blob/main/docs/setup-guide.md";

/**
 * Opened by Chrome right after the extension is removed: removing it does
 * not stop the sender in the user's Google account, so this page says how
 * to pause or turn it off. The URL carries no data. Moves to GitHub Pages
 * with the guide (docs/guide/README.md).
 */
export const UNINSTALL_URL = "https://github.com/Striker9999-hub/striker/blob/main/docs/guide/stopping.md";

/** Sets the uninstall page (no permission needed). Never throws: a browser without the API just skips it. */
export async function setUninstallPage(): Promise<void> {
  try {
    await browser.runtime.setUninstallURL?.(UNINSTALL_URL);
  } catch {
    // not supported here
  }
}
export type StepId = (typeof STEP_IDS)[number];

export interface SetupProgress {
  step: StepId;
  completed: StepId[];
  /** Set when the user finishes the last step. */
  completedAt?: string;
}

/** NFR07: the cap the user started with, and when; M8's ramp-up starts from it. */
export interface StartingCap {
  dailySends: number;
  setAt: string;
}

export const setupProgressItem = storage.defineItem<SetupProgress | null>("local:setupProgress", { fallback: null });
export const startingCapItem = storage.defineItem<StartingCap | null>("local:startingCap", { fallback: null });

/** NFR07: new or rarely used Gmail accounts start at 10 a day. */
export const SUGGESTED_CAP_NEW_ACCOUNT = 10;

const isStep = (v: unknown): v is StepId => typeof v === "string" && (STEP_IDS as readonly string[]).includes(v);

/** Stored progress, repaired if malformed; starts at "welcome". */
export async function loadSetupProgress(): Promise<SetupProgress> {
  const p = await setupProgressItem.getValue();
  if (!p || !isStep(p.step)) return { step: "welcome", completed: [] };
  const completed = Array.isArray(p.completed) ? [...new Set(p.completed.filter(isStep))] : [];
  return { step: p.step, completed, ...(typeof p.completedAt === "string" ? { completedAt: p.completedAt } : {}) };
}

/** Moves to `next`, recording `done` as completed. */
export async function saveSetupStep(progress: SetupProgress, done: StepId | null, next: StepId): Promise<SetupProgress> {
  const completed = done && !progress.completed.includes(done) ? [...progress.completed, done] : progress.completed;
  const updated: SetupProgress = { ...progress, step: next, completed };
  await setupProgressItem.setValue(updated);
  return updated;
}

export async function markSetupComplete(progress: SetupProgress, now = new Date()): Promise<SetupProgress> {
  const completed = progress.completed.includes("done") ? progress.completed : [...progress.completed, "done" as const];
  const updated: SetupProgress = { step: "done", completed, completedAt: now.toISOString() };
  await setupProgressItem.setValue(updated);
  return updated;
}

export function isSetupComplete(progress: SetupProgress | null): boolean {
  return Boolean(progress?.completedAt);
}

export async function recordStartingCap(dailySends: number, now = new Date()): Promise<StartingCap> {
  const cap = { dailySends, setAt: now.toISOString().slice(0, 10) };
  await startingCapItem.setValue(cap);
  return cap;
}

/** The template Sheet (its bound script comes with the copy). Owner and releases: decided at the release stage. */
export const TEMPLATE_SHEET_ID: string = (import.meta.env?.WXT_TEMPLATE_SHEET_ID as string | undefined) ?? "";

export function templateCopyUrl(id = TEMPLATE_SHEET_ID): string | null {
  return /^[A-Za-z0-9_-]{25,}$/.test(id) ? `https://docs.google.com/spreadsheets/d/${id}/copy` : null;
}


/** Opens a page in a new tab (tabs.create needs no permission). */
export async function openTab(url: string): Promise<void> {
  await browser.tabs.create({ url });
}

/** Opens the setup guide in the Striker app (M9 U12). */
export async function openSetupPage(): Promise<void> {
  await openApp(ROUTES.setup);
}

/** runtime.onInstalled: open the wizard on first install only (not on updates). */
export async function onInstalled(details: { reason: string }): Promise<void> {
  if (details.reason !== "install") return;
  if (isSetupComplete(await setupProgressItem.getValue())) return;
  await openSetupPage();
}
