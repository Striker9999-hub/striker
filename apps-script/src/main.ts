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
import { AUTHORIZATION_HELP, statusLine, uncertainWarning } from "../../shared/statusText";
import { tick } from "./scheduler";
import { getStatus, handleRequest } from "./webapp";
import { requireAllScopes } from "./auth";
import { ensureSheets, readSettings } from "./sheet";
import { generateSecret, getSecret } from "./state";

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

export function strikerShowStatus(): void {
  const s = getStatus(new Date());
  const urlProblem = webAppUrlProblem(readSettings().WEBAPP_URL);
  const warnings = [
    s.needsAuthorization && AUTHORIZATION_HELP,
    uncertainWarning(s.counts.uncertain),
    urlProblem && WEBAPP_URL_HELP[urlProblem],
  ].filter(
    (w): w is string => Boolean(w),
  );
  const lines = [
    statusLine(s, { timeZone: s.sheetTimeZone, windowTimeZone: true }),
    `DEV_MODE: ${s.devMode ? "ON (allowlist only)" : "OFF"}`,
    `Sent today: ${s.sentToday} of ${s.dailyCap}`,
    ...(warnings.length ? ["", ...warnings] : []),
    "",
    ...Object.entries(s.counts).map(([status, n]) => `${status}: ${n}`),
  ];
  SpreadsheetApp.getUi().alert("Striker status", lines.join("\n"), SpreadsheetApp.getUi().ButtonSet.OK);
}
