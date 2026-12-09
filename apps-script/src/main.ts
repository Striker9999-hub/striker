/**
 * Apps Script entry points. build:gas exposes these as top-level functions
 * (Apps Script only sees globals) that delegate to the bundled `Striker`.
 */
import {
  DEFAULT_DAILY_SENDS,
  DEFAULT_GAP_RANGE_MINUTES,
  DEFAULT_SEND_WINDOW,
  MAX_DAILY_SENDS,
  MIN_GAP_MINUTES,
} from "../../shared/limits";
import { WEBAPP_URL_HELP, type WebAppUrlProblem, formatConnectionCode, webAppUrlProblem } from "../../shared/connection";
import { AUTHORIZATION_HELP, statusLine, uncertainWarning, watchdogWarning } from "../../shared/statusText";
import { computeNextSendAt } from "./logic/gap";
import { parseSettings } from "./logic/settings";
import { tick } from "./scheduler";
import { getStatus, handleRequest } from "./webapp";
import { requireAllScopes } from "./auth";
import { deployWebApp } from "./deploy";
import { RETRY_HELP } from "./logic/deploy";
import { type SetupDialog, setupDialogHtml } from "./logic/setupDialog";
import { ensureSheets, readSettings, writeSettings } from "./sheet";
import { generateSecret, getSecret, isPaused, pause, resume, wakeNow } from "./state";
import { SENDER_VERSION } from "./version";

export const limits = {
  MAX_DAILY_SENDS,
  DEFAULT_DAILY_SENDS,
  MIN_GAP_MINUTES,
  DEFAULT_GAP_RANGE_MINUTES,
  DEFAULT_SEND_WINDOW,
};

const TICK_HANDLER = "strikerTick";

export function doPost(e?: GoogleAppsScript.Events.DoPost): GoogleAppsScript.Content.TextOutput {
  const response = handleRequest(e?.postData?.contents ?? "");
  return ContentService.createTextOutput(JSON.stringify(response)).setMimeType(ContentService.MimeType.JSON);
}

export function strikerTick(): void {
  tick();
}

export function onOpen(): void {
  SpreadsheetApp.getUi()
    .createMenu("Striker")
    .addItem("Set up / repair", "strikerSetup")
    .addItem("Show status", "strikerShowStatus")
    .addItem("Pause sending", "strikerPause")
    .addItem("Resume sending", "strikerResume")
    .addSeparator()
    .addItem("Generate new secret", "strikerNewSecret")
    .addToUi();
}

/** WEBAPP_URL from the Settings tab, or null after explaining what is wrong (M3 §2.4). */
function webAppUrlOrExplain(): string | null {
  const raw = readSettings().WEBAPP_URL;
  const problem = webAppUrlProblem(raw);
  if (problem === null) return (raw ?? "").trim();
  SpreadsheetApp.getUi().alert("Striker: web app URL needed", WEBAPP_URL_HELP[problem], SpreadsheetApp.getUi().ButtonSet.OK);
  return null;
}

/**
 * Menu: creates tabs, (re)installs the 1-minute trigger and, when no secret
 * exists yet and WEBAPP_URL is valid, creates one and shows the connection
 * code once. Repairing never rotates an existing secret.
 */
export function strikerSetup(): void {
  // Granular consent: without this, Google never asks for a scope added by
  // an update (seen live with userinfo.email, 3 Dec 2026).
  requireAllScopes();
  ensureSheets();
  for (const trigger of ScriptApp.getProjectTriggers()) {
    if (trigger.getHandlerFunction() === TICK_HANDLER) ScriptApp.deleteTrigger(trigger);
  }
  ScriptApp.newTrigger(TICK_HANDLER).timeBased().everyMinutes(1).create();
  wakeNow();
  if (getSecret()) {
    SpreadsheetApp.getUi().alert(
      "Striker is set up. The connection code was shown when the secret was created and isn't stored anywhere you can see. " +
        "If you lost it, use Striker → Generate new secret. That shows a new code; paste it into the extension, because the old one stops working.",
    );
    return;
  }
  // 1.15.0 (M11 path A): no URL yet, so Set up deploys the web app itself;
  // if Google doesn't let it, the dialog walks through deploying by hand (path B).
  if ((readSettings().WEBAPP_URL ?? "").trim() === "") {
    const deployed = deployWebApp(`Striker sender ${SENDER_VERSION}`);
    if (!deployed.ok) {
      showDialog({ kind: "url", sheetName: sheetName(), problem: deployed.problem });
      return;
    }
    writeSettings({ WEBAPP_URL: deployed.data.url });
    showCode(deployed.data.url, generateSecret(), true);
    return;
  }
  const url = webAppUrlOrExplain();
  if (url !== null) showCode(url, generateSecret());
}

const PASTED_URL_HELP: Record<WebAppUrlProblem, string> = {
  empty: "Paste the web app URL first.",
  dev: "That's the /dev test URL. Copy the Web app URL instead: Deploy → Manage deployments; it ends in /exec.",
  invalid: "That isn't a web app URL. It looks like https://script.google.com/macros/s/…/exec.",
};

/**
 * 1.15.0 path B: the Set up dialog's "Save and connect" (google.script.run).
 * Saves the pasted /exec URL and creates the secret; never rotates one.
 */
export function strikerSaveWebAppUrl(raw: unknown): { code: string } | { error: string } {
  const url = typeof raw === "string" ? raw.trim() : "";
  const problem = webAppUrlProblem(url);
  if (problem !== null) return { error: PASTED_URL_HELP[problem] };
  const lock = LockService.getScriptLock();
  lock.waitLock(30_000);
  try {
    if (getSecret()) return { error: "Striker is already connected. To connect again, use Striker → Generate new secret." };
    writeSettings({ WEBAPP_URL: url });
    wakeNow();
    return { code: formatConnectionCode(url, generateSecret()) };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 1.17.0: the Set up dialog's "Try again" after the Apps Script API
 * setting was off: deploys and creates the secret, never rotates one.
 */
export function strikerRetryDeploy(): { code: string } | { error: string } {
  const lock = LockService.getScriptLock();
  lock.waitLock(30_000);
  try {
    if (getSecret()) return { error: "Striker is already connected. To connect again, use Striker → Generate new secret." };
    let url = (readSettings().WEBAPP_URL ?? "").trim();
    if (url === "") {
      const deployed = deployWebApp(`Striker sender ${SENDER_VERSION}`);
      if (!deployed.ok) return { error: RETRY_HELP[deployed.problem] };
      url = deployed.data.url;
      writeSettings({ WEBAPP_URL: url });
    } else if (webAppUrlProblem(url) !== null) {
      return { error: "The WEBAPP_URL in the Settings tab isn't a web app URL. Clear it, then run Striker → Set up again." };
    }
    wakeNow();
    return { code: formatConnectionCode(url, generateSecret()) };
  } finally {
    lock.releaseLock();
  }
}

/** Refuses before rotating when WEBAPP_URL is unusable, so the old code keeps working. */
export function strikerNewSecret(): void {
  const url = webAppUrlOrExplain();
  if (url === null) return;
  const ui = SpreadsheetApp.getUi();
  const answer = ui.alert(
    "Generate a new secret?",
    "The extension stops working until you paste the new connection code into it.",
    ui.ButtonSet.OK_CANCEL,
  );
  if (answer === ui.Button.OK) showCode(url, generateSecret());
}

function sheetName(): string {
  return SpreadsheetApp.getActiveSpreadsheet().getName();
}

/** 1.15.0: the Set up dialog (connect button, code to copy, or path B). */
function showDialog(view: SetupDialog): void {
  const page = HtmlService.createHtmlOutput(setupDialogHtml(view)).setWidth(480).setHeight(460);
  SpreadsheetApp.getUi().showModalDialog(page, view.kind === "code" ? "Striker connection code" : "Striker: deploy the sender");
}

/** Shown once: the code isn't stored anywhere the owner can see it again. */
function showCode(url: string, secret: string, deployed = false): void {
  showDialog({ kind: "code", code: formatConnectionCode(url, secret), sheetName: sheetName(), deployed });
}

/**
 * 1.10.0: pause and resume from the Sheet, so sending can be stopped
 * without the extension (for example after removing it). Same effect as
 * the extension's buttons: resuming restarts the gap from now (FR22).
 */
export function strikerPause(): void {
  const ui = SpreadsheetApp.getUi();
  withLock(() => {
    pause("user");
    wakeNow();
  });
  ui.alert("Striker: sending paused", "Nothing is sent until you resume (Striker → Resume sending, or in the extension). Queued emails stay queued.", ui.ButtonSet.OK);
}

export function strikerResume(): void {
  const ui = SpreadsheetApp.getUi();
  if (!isPaused()) {
    ui.alert("Striker", "Sending isn't paused.", ui.ButtonSet.OK);
    return;
  }
  withLock(() => {
    const now = Date.now();
    resume(now, computeNextSendAt(now, parseSettings(readSettings()).send.gapRangeMinutes));
    wakeNow();
  });
  ui.alert("Striker: sending resumed", "Queued emails go out at the usual pace, inside the sending window.", ui.ButtonSet.OK);
}

/** Waits up to 30 s for the trigger or a request to finish, like the web app does. */
function withLock(fn: () => void): void {
  const lock = LockService.getScriptLock();
  lock.waitLock(30_000);
  try {
    fn();
  } finally {
    lock.releaseLock();
  }
}

export function strikerShowStatus(): void {
  const s = getStatus(new Date());
  const urlProblem = webAppUrlProblem(readSettings().WEBAPP_URL);
  const warnings = [
    s.needsAuthorization && AUTHORIZATION_HELP,
    uncertainWarning(s.counts.uncertain),
    watchdogWarning(s, new Date()),
    urlProblem && WEBAPP_URL_HELP[urlProblem],
  ].filter(
    (w): w is string => Boolean(w),
  );
  const lines = [
    statusLine(s, { timeZone: s.sheetTimeZone, windowTimeZone: true }),
    `DEV_MODE: ${s.devMode ? "ON (allowlist only)" : "OFF"}`,
    `Sent in the last 24 hours: ${s.sentToday} of ${s.dailyCap}`,
    ...(warnings.length ? ["", ...warnings] : []),
    "",
    ...Object.entries(s.counts).map(([status, n]) => `${status}: ${n}`),
  ];
  SpreadsheetApp.getUi().alert("Striker status", lines.join("\n"), SpreadsheetApp.getUi().ButtonSet.OK);
}
