/**
 * M11 path A: calls the Apps Script API with the script's own token, so Set up
 * can deploy the web app and updateSender can replace the code, keep the same
 * deployment (URL and connection code unchanged) and undo it.
 * Needs the script.projects, script.deployments and script.external_request
 * scopes, and the user's "Google Apps Script API" setting on.
 */
import { isValidWebAppUrl } from "../../shared/connection";
import {
  type Deployment,
  type DeployProblem,
  type ScriptFile,
  classifyApiError,
  pickDeployment,
  replaceSenderFiles,
  webAppUrlOf,
} from "./logic/deploy";
import { readSettings } from "./sheet";
import * as state from "./state";

type Result<T> = { ok: true; data: T } | { ok: false; problem: DeployProblem };

/** Thrown by call(); no class fields, which Apps Script's parser rejects. */
class ApiFailure extends Error {
  get problem(): DeployProblem {
    return this.message as DeployProblem;
  }
}

function call<T>(method: "get" | "post" | "put", path: string, body?: unknown): T {
  const response = UrlFetchApp.fetch(`https://script.googleapis.com/v1/projects/${ScriptApp.getScriptId()}${path}`, {
    method,
    contentType: "application/json",
    headers: { Authorization: `Bearer ${ScriptApp.getOAuthToken()}` },
    muteHttpExceptions: true,
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  const status = response.getResponseCode();
  const text = response.getContentText();
  if (status < 200 || status >= 300) {
    console.log(`apps script api: ${method} ${path.split("?")[0]} -> ${status}`);
    throw new ApiFailure(classifyApiError(status, text));
  }
  return (text ? JSON.parse(text) : {}) as T;
}

function attempt<T>(fn: () => T): Result<T> {
  try {
    return { ok: true, data: fn() };
  } catch (e) {
    if (e instanceof ApiFailure) return { ok: false, problem: e.problem };
    console.log("apps script api: unexpected failure");
    return { ok: false, problem: "failed" };
  }
}

function listDeployments(): Deployment[] {
  return call<{ deployments?: Deployment[] }>("get", "/deployments").deployments ?? [];
}

function currentDeployment(): Deployment | null {
  return pickDeployment(listDeployments(), state.getDeploymentId(), (readSettings().WEBAPP_URL ?? "").trim());
}

function newVersion(description: string): number {
  const v = call<{ versionNumber?: number }>("post", "/versions", { description });
  if (typeof v.versionNumber !== "number") throw new ApiFailure("failed");
  return v.versionNumber;
}

function pointDeployment(id: string, versionNumber: number, description: string): Deployment {
  return call<Deployment>("put", `/deployments/${encodeURIComponent(id)}`, {
    deploymentConfig: { scriptId: ScriptApp.getScriptId(), versionNumber, manifestFileName: "appsscript", description },
  });
}

/**
 * Saves a version of the current code and deploys it as the web app: reuses
 * the deployment Set up made (or the one serving WEBAPP_URL), else creates
 * one. Returns the /exec URL.
 */
export function deployWebApp(description: string): Result<{ url: string }> {
  return attempt(() => {
    const existing = currentDeployment();
    const versionNumber = newVersion(description);
    const d = existing?.deploymentId
      ? pointDeployment(existing.deploymentId, versionNumber, description)
      : call<Deployment>("post", "/deployments", { versionNumber, manifestFileName: "appsscript", description });
    const url = webAppUrlOf(d) ?? webAppUrlOf(existing);
    if (!d.deploymentId || !isValidWebAppUrl(url)) throw new ApiFailure("failed");
    state.setDeploymentId(d.deploymentId);
    return { url };
  });
}

export type InstallError = DeployProblem | "no_deployment" | "not_a_sender";

/**
 * Replaces Code and appsscript with the bundle, saves a version and points
 * the same deployment at it. Returns the version it replaced, for Undo.
 * If a step after the code change fails, the old code is put back.
 */
export function installBundle(code: string, manifest: string, description: string): { ok: true; previous: number } | { ok: false; error: InstallError } {
  let restore: ScriptFile[] | null = null;
  try {
    const deployment = currentDeployment();
    const previous = deployment?.deploymentConfig?.versionNumber;
    if (!deployment?.deploymentId || typeof previous !== "number") return { ok: false, error: "no_deployment" };
    const head = call<{ files?: ScriptFile[] }>("get", "/content").files ?? [];
    const files = replaceSenderFiles(head, code, manifest);
    if (!files) return { ok: false, error: "not_a_sender" };
    call("put", "/content", { files });
    restore = head.map(({ name, type, source }) => ({ name, type, source }));
    const versionNumber = newVersion(description);
    pointDeployment(deployment.deploymentId, versionNumber, description);
    state.setDeploymentId(deployment.deploymentId);
    return { ok: true, previous };
  } catch (e) {
    if (restore) attempt(() => call("put", "/content", { files: restore }));
    return { ok: false, error: e instanceof ApiFailure ? e.problem : "failed" };
  }
}

/** Puts back the code of a saved version and points the deployment at it again. */
export function restoreVersion(versionNumber: number, description: string): { ok: true } | { ok: false; error: InstallError } {
  try {
    const deployment = currentDeployment();
    if (!deployment?.deploymentId) return { ok: false, error: "no_deployment" };
    const files = call<{ files?: ScriptFile[] }>("get", `/content?versionNumber=${versionNumber}`).files ?? [];
    if (!files.some((f) => f.name === "Code")) return { ok: false, error: "not_a_sender" };
    call("put", "/content", { files: files.map(({ name, type, source }) => ({ name, type, source })) });
    pointDeployment(deployment.deploymentId, versionNumber, description);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof ApiFailure ? e.problem : "failed" };
  }
}
