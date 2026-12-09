/**
 * Setup wizard state (M3 design §3). Progress is saved after every step so
 * closing the tab never loses work (NFR08); everything stays in
 * chrome.storage.local and is cleared by delete-all.
 */
import { openApp, ROUTES } from "./appNav";
import { loadSender } from "./connection";
import { storage } from "wxt/utils/storage";

/**
 * The wizard: copy the Sheet, connect it, done. The welcome page
 * (ROUTES.welcome) comes before it; the AI key, signature and test email
 * wait on the Finish setup page (ROUTES.finish).
 */
export const STEP_IDS = ["copy", "connect", "done"] as const;

/** Steps of the earlier 7-step wizard, mapped onto these. */
const OLD_STEPS: Record<string, StepId> = { api: "connect", ai: "done", you: "done", test: "done" };

/** The written setup guide, the same steps with screenshots (docs/setup-guide.md). */
export const SETUP_GUIDE_URL = "https://striker9999-hub.github.io/striker/setup.html";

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
  /** Path B: the user skipped the Apps Script API setting and deploys by hand. */
  manual?: true;
  /** Step 1: the name the user wants for their copy (Set up renames "Copy of Striker" to it). */
  sheetName?: string;
  /** The Sheet the wizard connected to, as the sender reported it (1.16.0). */
  sheet?: { name: string; url: string };
  /** "Set up another sender" from a finished setup: the wizard runs again, setup stays done. */
  another?: true;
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
const asStep = (v: unknown): StepId | null => (isStep(v) ? v : typeof v === "string" ? (OLD_STEPS[v] ?? null) : null);

/**
 * Stored progress, repaired if malformed; starts at "copy". Progress saved by
 * the older 12-step setup keeps only its finish: done stays done.
 */
export async function loadSetupProgress(): Promise<SetupProgress> {
  const p = await setupProgressItem.getValue();
  const completedAt = typeof p?.completedAt === "string" ? { completedAt: p.completedAt } : {};
  const step = asStep(p?.step);
  if (!p || !step) return { step: completedAt.completedAt ? "done" : STEP_IDS[0], completed: completedAt.completedAt ? ["done"] : [], ...completedAt };
  // Old completed steps: "api" counts as connect; "ai", "you" and "test" are on the Finish setup page now.
  const mapped = Array.isArray(p.completed) ? (p.completed as unknown[]).map((c) => (c === "api" ? "connect" : c)).filter(isStep) : [];
  // On an old "ai", "you" or "test" step the sender was connected already.
  if (!isStep(p.step) && step === "done") mapped.push("copy", "connect");
  const completed = [...new Set(mapped)];
  const sheet = p.sheet && typeof p.sheet.name === "string" && typeof p.sheet.url === "string" ? { sheet: { name: p.sheet.name, url: p.sheet.url } } : {};
  return {
    step,
    completed,
    ...(p.manual === true ? { manual: true as const } : {}),
    ...(typeof p.sheetName === "string" ? { sheetName: p.sheetName } : {}),
    ...sheet,
    ...(p.another === true ? { another: true as const } : {}),
    ...completedAt,
  };
}

/** Step 1's default and the limit Google allows for the name used here. */
export const DEFAULT_SHEET_NAME = "Striker";
export const MAX_SHEET_NAME = 100;

export function cleanSheetName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, MAX_SHEET_NAME);
}

export async function saveSetupProgress(progress: SetupProgress): Promise<SetupProgress> {
  await setupProgressItem.setValue(progress);
  return progress;
}

/** "Set up another sender": the wizard from step 1; setup itself stays done, the current sender stays connected. */
export async function startAnotherSender(progress: SetupProgress): Promise<SetupProgress> {
  const { completedAt } = progress;
  return saveSetupProgress({ step: STEP_IDS[0], completed: [], another: true, ...(completedAt ? { completedAt } : {}) });
}

export async function setManualDeploy(progress: SetupProgress, manual: boolean): Promise<SetupProgress> {
  const { manual: _old, ...rest } = progress;
  const updated: SetupProgress = manual ? { ...rest, manual: true } : rest;
  await setupProgressItem.setValue(updated);
  return updated;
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
  const { another: _another, ...rest } = progress;
  const updated: SetupProgress = { ...rest, step: "done", completed, completedAt: now.toISOString() };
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

/**
 * The template Sheet (its bound script, the sender, comes with every copy),
 * owned by the separate Striker Google account so no personal account is
 * shown. Shared "anyone with the link can view". The sender is pushed into
 * it at each sender release with that account's clasp login
 * (`clasp push --user striker`; script id
 * 1OBIqEg2odZwvAssSkV6W_MkA59jB5YQOZ0us6Dy5H7Kl91j9KXP23USE).
 * WXT_TEMPLATE_SHEET_ID overrides it for test builds.
 */
export const TEMPLATE_SHEET_ID: string =
  (import.meta.env?.WXT_TEMPLATE_SHEET_ID as string | undefined) ?? "1KzwM1_kBO2x-q1jUHf8SjN184Zvdva4vif-Zv0-Bl8E";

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

/** runtime.onInstalled: the welcome page on first install only (not on updates); it starts the wizard. */
export async function onInstalled(details: { reason: string }): Promise<void> {
  if (details.reason !== "install") return;
  if (isSetupComplete(await setupProgressItem.getValue())) return;
  // Already connected (storage kept): no wizard; the welcome page would say "You're already set up".
  if (await loadSender()) return;
  await openApp(ROUTES.welcome);
}

/** The privacy policy on GitHub Pages (docs/guide/privacy.md). */
export const PRIVACY_URL = "https://striker9999-hub.github.io/striker/privacy.html";

/** The Google setting path A needs (M11 §1.2). */
export const APPS_SCRIPT_API_SETTING_URL = "https://script.google.com/home/usersettings";
