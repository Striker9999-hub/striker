import { OPT_OUT_LINE } from "../../../shared/optout";
import type { PauseReason } from "../../../shared/types";

/** SendLog code for pause alerts; counted toward the cap, left out of the bounce check (M7 C12). */
export const PAUSE_ALERT_CODE = "pause_alert";

export function pauseAlertId(now: Date): string {
  return `alert-${now.toISOString()}`;
}

const WHY: Record<Exclude<PauseReason, "user">, string> = {
  quota: "Gmail's sending limit was reached.",
  auth: "The sender lost permission to send from this account.",
  bounces: "Several recent emails bounced.",
};

/**
 * Fixed content built here, sent only to the account owner (the recipient is
 * fixed by the sender, never taken from a request). No addresses or email
 * text from the Queue. Carries the opt-out line like every email (NFR16).
 */
export function buildPauseAlert(reason: Exclude<PauseReason, "user">): { subject: string; body: string } {
  return {
    subject: "Striker paused sending",
    body: [
      `Your Striker sender paused itself. ${WHY[reason]}`,
      "",
      "Nothing more will be sent until you resume. Open the Striker extension to see what happened and what to do.",
      "",
      "You get at most one of these emails per pause. Turn them off with ALERT_EMAIL in your Sheet's Settings tab or in the extension's Settings.",
      "",
      OPT_OUT_LINE,
    ].join("\n"),
  };
}
