/**
 * Test mode (DEV_MODE) on or off from Striker (sender 1.18.0), always after
 * a confirmation naming the Sheet. Off: queued emails to real recipients go
 * out at the usual pace; emails already skipped in test mode stay skipped.
 */
import { useState } from "react";
import { useConfirm } from "@/components/Dialog";
import { SenderErrorMessage } from "@/components/SenderErrorMessage";
import { type SenderConnection, useSenderConnection } from "@/hooks/useSenderConnection";
import { openApp, ROUTES } from "@/utils/appNav";
import { TEST_MODE_SENDER, isSenderVersionSupported } from "@/utils/connection";
import { type SenderError, callSender } from "@/utils/sender";

/** Asks, then switches; true when the Sheet now says `on`. */
export function useTestModeSwitch(conn: SenderConnection) {
  const [ask, dialog] = useConfirm();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SenderError | null>(null);
  const sheet = conn.status?.sheetName ? `“${conn.status.sheetName}”` : "your Sheet";
  async function change(on: boolean): Promise<boolean> {
    if (!conn.sender) return false;
    const ok = await ask(
      on
        ? {
            title: "Turn test mode on?",
            body: `Your sender in ${sheet} then emails only your test addresses; the others are skipped.`,
            confirmLabel: "Turn on test mode",
          }
        : {
            title: "Turn off test mode and send for real?",
            body: `Your sender in ${sheet} then emails real recipients: everything queued goes out at your usual pace, within the daily limit and business hours. Emails already skipped in test mode stay skipped.`,
            confirmLabel: "Send for real",
            danger: true,
          },
    );
    if (!ok) return false;
    setBusy(true);
    setError(null);
    try {
      const r = await callSender(conn.sender, "setTestMode", { on });
      if (!r.ok) {
        setError(r.error);
        return false;
      }
      await conn.check();
      return r.data.devMode === on;
    } finally {
      setBusy(false);
    }
  }
  return { change, busy, error, dialog };
}

/** Settings → Your sender: "Test mode: On … in “Striker”" with the switch. */
export function TestModeSwitch({ conn }: { conn: SenderConnection }) {
  const { change, busy, error, dialog } = useTestModeSwitch(conn);
  const status = conn.status;
  if (!status) return null;
  const supported = isSenderVersionSupported(status.version, TEST_MODE_SENDER);
  const on = status.devMode;
  return (
    <div className="test-mode">
      <span>
        {on ? `On: only your ${status.allowlistCount === 1 ? "test address receives" : `${status.allowlistCount} test addresses receive`} email` : "Off: real recipients receive email"}
        {status.sheetName && (
          <>
            {" "}
            · Sheet{" "}
            {status.sheetUrl ? (
              <a href={status.sheetUrl} target="_blank" rel="noreferrer">
                {status.sheetName}
              </a>
            ) : (
              status.sheetName
            )}
          </>
        )}
      </span>{" "}
      {supported ? (
        <button type="button" className="sm" role="switch" aria-checked={on} aria-label="Test mode" disabled={busy} onClick={() => void change(!on)}>
          {busy ? "Changing…" : on ? "Turn off" : "Turn on"}
        </button>
      ) : (
        <span className="muted">
          The switch needs sender {TEST_MODE_SENDER}.{" "}
          <button type="button" className="link" onClick={() => void openApp(ROUTES.settings)}>
            Update sender
          </button>
        </span>
      )}
      {error && <SenderErrorMessage error={error} />}
      {dialog}
    </div>
  );
}

/** After a test email arrived while test mode is on: the next step, one click (and a confirmation) away. */
export function SendForRealOffer({ conn }: { conn: SenderConnection }) {
  const { change, busy, error, dialog } = useTestModeSwitch(conn);
  const [done, setDone] = useState(false);
  const status = conn.status;
  if (!status || !isSenderVersionSupported(status.version, TEST_MODE_SENDER)) return null;
  if (done)
    return (
      <span className="status" role="status">
        Test mode is off: your sender now emails real recipients.
      </span>
    );
  if (!status.devMode) return null;
  return (
    <span className="send-for-real">
      <button type="button" disabled={busy} onClick={() => void change(false).then(setDone)}>
        {busy ? "Turning off…" : "Turn off test mode and send for real"}
      </button>
      {error && <SenderErrorMessage error={error} />}
      {dialog}
    </span>
  );
}

/** The offer where no connection is at hand (Review's "Send a test to myself"): reads the status once, when shown. */
export function SendForRealAfterTest() {
  const conn = useSenderConnection();
  return <SendForRealOffer conn={conn} />;
}
