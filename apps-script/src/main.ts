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
import { WEBAPP_URL_HELP, formatConnectionCode, webAppUrlProblem } from "../../shared/connection";
import { AUTHORIZATION_HELP, statusLine, uncertainWarning, watchdogWarning } from "../../shared/statusText";
import { computeNextSendAt } from "./logic/gap";
import { parseSettings } from "./logic/settings";
import { tick } from "./scheduler";
import { getStatus, handleRequest } from "./webapp";
import { requireAllScopes } from "./auth";
import { ensureSheets, readSettings } from "./sheet";
import { generateSecret, getSecret, isPaused, pause, resume, wakeNow } from "./state";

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
  const url = webAppUrlOrExplain();
  if (url !== null) showCode(url, generateSecret());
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

function showCode(url: string, secret: string): void {
  SpreadsheetApp.getUi().alert(
    "Striker connection code",
    `${formatConnectionCode(url, secret)}\n\nPaste this into the Striker extension. It will not be shown again.`,
    SpreadsheetApp.getUi().ButtonSet.OK,
  );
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
