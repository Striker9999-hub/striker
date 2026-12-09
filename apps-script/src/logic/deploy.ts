/**
 * M11 path A: Set up deploys the web app itself and updateSender replaces the
 * sender's own code, through the Apps Script API (script.googleapis.com).
 * Pure helpers; `deploy.ts` one level up makes the calls.
 */

/**
 * Why a call to the Apps Script API failed, in the words the dialog and the
 * extension show:
 * - not_enabled: the user's "Google Apps Script API" setting is off;
 * - blocked: Google refused (a Workspace admin, or the API off for the project);
 * - failed: anything else (network, quota, unexpected answer).
 */
export type DeployProblem = "not_enabled" | "blocked" | "failed";

export function classifyApiError(status: number, text: string): DeployProblem {
  if (status === 403 && /Apps Script API|usersettings/i.test(text)) return "not_enabled";
  if (status === 403 || status === 401) return "blocked";
  return "failed";
}

/** The user's Apps Script setting that path A needs. */
export const APPS_SCRIPT_API_SETTING_URL = "https://script.google.com/home/usersettings";

/** 1.17.0: the Set up dialog's "Try again" when it still doesn't work. */
export const RETRY_HELP: Record<DeployProblem, string> = {
  not_enabled: "The setting still looks off. Check it's On, wait a minute, then Try again.",
  blocked: "Google didn't allow Striker to deploy itself. Use a personal Gmail account, or deploy by hand.",
  failed: "That didn't work just now. Try again in a minute, or deploy by hand.",
};

export const DEPLOY_HELP: Record<DeployProblem, string> = {
  not_enabled:
    "The Google Apps Script API setting is off. Turn it on at script.google.com/home/usersettings, then run Striker → Set up again. Or deploy by hand below.",
  blocked:
    "Google didn't allow Striker to deploy itself. Your organisation's Google admin may block this; use a personal Gmail account, or deploy by hand below.",
  failed: "Striker couldn't deploy itself just now. Run Striker → Set up again in a minute, or deploy by hand below.",
};

interface EntryPoint {
  entryPointType?: string;
  webApp?: { url?: string };
}

export interface Deployment {
  deploymentId?: string;
  deploymentConfig?: { versionNumber?: number };
  entryPoints?: EntryPoint[];
}

/** The web app /exec URL of a deployment, or null. */
export function webAppUrlOf(d: Deployment | null | undefined): string | null {
  const url = d?.entryPoints?.find((e) => e.entryPointType === "WEB_APP")?.webApp?.url;
  return typeof url === "string" ? url : null;
}

/**
 * The deployment to reuse: the one Set up remembered, else the one serving
 * `currentUrl` (a web app deployed by hand before path A existed).
 */
export function pickDeployment(list: readonly Deployment[], rememberedId: string | null, currentUrl: string): Deployment | null {
  if (rememberedId) {
    const d = list.find((x) => x.deploymentId === rememberedId);
    if (d) return d;
  }
  if (currentUrl) return list.find((x) => webAppUrlOf(x) === currentUrl) ?? null;
  return null;
}

export interface ScriptFile {
  name: string;
  type: string;
  source: string;
}

/**
 * The project's files with the sender code and manifest replaced; other
 * files the user added are kept. Null when the project has no "Code" file
 * (not a Striker sender as copied from the template).
 */
export function replaceSenderFiles(files: readonly ScriptFile[], code: string, manifest: string): ScriptFile[] | null {
  if (!files.some((f) => f.name === "Code" && f.type === "SERVER_JS")) return null;
  const out = files
    .filter((f) => f.type !== "JSON" || f.name === "appsscript")
    .map(({ name, type, source }) => {
      if (name === "Code" && type === "SERVER_JS") return { name, type, source: code };
      if (name === "appsscript" && type === "JSON") return { name, type, source: manifest };
      return { name, type, source };
    });
  if (!out.some((f) => f.name === "appsscript")) out.push({ name: "appsscript", type: "JSON", source: manifest });
  return out;
}

/** The SENDER_VERSION a bundle declares, or null. */
export function bundleVersion(code: string): string | null {
  return /var SENDER_VERSION = "(\d+\.\d+\.\d+)";/.exec(code)?.[1] ?? null;
}
