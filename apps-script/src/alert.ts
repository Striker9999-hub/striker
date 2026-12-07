import { todaysCap } from "./dailyCap";
import { isValidEmail } from "../../shared/email";
import type { PauseReason } from "../../shared/types";
import { capReached, countSendsToday } from "./logic/cap";
import { PAUSE_ALERT_CODE, buildPauseAlert, pauseAlertId } from "./logic/pauseAlert";
import type { Settings } from "./logic/settings";
import { ownerEmail, sendEmail } from "./sender";
import { appendLog, readLog, userTimeZone } from "./sheet";
import { claimPauseAlert } from "./state";

/**
 * M7 C12: after the sender pauses itself, emails the account owner once
 * (ALERT_EMAIL on). The recipient is the owner only, never from a request.
 * Counts toward the daily cap like the test email: logged "sending" first;
 * a failed send is logged "uncertain" and never retried. Pauses only happen
 * while sending, so this runs inside the sending window.
 */
export function alertPause(reason: PauseReason, settings: Settings, now: Date): void {
  if (reason === "user" || !settings.alertEmail) return;
  if (!claimPauseAlert()) return;
  const to = ownerEmail();
  if (!to || !isValidEmail(to)) {
    console.log("pause alert: no owner address");
    return;
  }
  if (capReached(countSendsToday(readLog(), now, userTimeZone()), todaysCap(settings, now, userTimeZone()))) {
    console.log("pause alert: cap reached, not sent");
    return;
  }
  const entry = { timestamp: now.toISOString(), queueId: pauseAlertId(now), to, code: PAUSE_ALERT_CODE };
  appendLog({ ...entry, status: "sending" });
  const email = buildPauseAlert(reason);
  try {
    sendEmail(to, email.subject, email.body);
    appendLog({ ...entry, status: "sent" });
    console.log(`pause alert sent: ${reason}`);
  } catch {
    appendLog({ ...entry, status: "uncertain" });
    console.log("pause alert failed");
  }
}
