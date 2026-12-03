import { useEffect, useState } from "react";
import { SenderErrorMessage } from "@/components/SenderErrorMessage";
import { useSenderConnection } from "@/hooks/useSenderConnection";
import { AUTHORIZATION_HELP, statusLine, uncertainWarning } from "@/shared/statusText";
import { isSenderVersionSupported } from "@/utils/connection";
import { type SetupProgress, isSetupComplete, loadSetupProgress, openSetupPage } from "@/utils/setup";

/** M3 design §5: "Finish setup" until setup is complete, then a read-only status block. */
export function App() {
  const [progress, setProgress] = useState<SetupProgress | null>(null);
  useEffect(() => {
    void loadSetupProgress().then(setProgress);
  }, []);

  return (
    <main className="panel">
      <h1>Striker</h1>
      {progress === null ? (
        <p aria-busy="true">Loading…</p>
      ) : isSetupComplete(progress) ? (
        <SenderStatus />
      ) : (
        <section aria-labelledby="setup-h">
          <h2 id="setup-h">Finish setup</h2>
          <p>Connect Striker to a Google Sheet in your own account before your first campaign. It takes about 10–15 minutes.</p>
          <button type="button" className="primary" onClick={() => void openSetupPage()}>
            {progress.completed.length ? "Continue setup" : "Start setup"}
          </button>
        </section>
      )}
      <button type="button" onClick={() => void browser.runtime.openOptionsPage()}>
        Open settings
      </button>
    </main>
  );
}

function SenderStatus() {
  const conn = useSenderConnection();
  const { sender, status, error, busy } = conn;

  if (sender === undefined) return <p aria-busy="true">Checking your sender…</p>;
  if (sender === null) {
    return (
      <section aria-labelledby="status-h">
        <h2 id="status-h">Not connected</h2>
        <p>This browser isn't connected to your sender. Paste your connection code in the settings.</p>
      </section>
    );
  }

  const warning = status ? uncertainWarning(status.counts.uncertain) : null;
  return (
    <section aria-labelledby="status-h" aria-busy={busy}>
      <h2 id="status-h">Your sender</h2>
      {status && (
        <>
          <p className="status-line">{statusLine(status)}</p>
          <p>
            Sent today: {status.sentToday} of {status.dailyCap}
          </p>
          {status.devMode && <p className="muted">DEV_MODE is on: only allowlisted addresses receive mail.</p>}
          {warning && (
            <p className="warning" role="status">
              {warning}
            </p>
          )}
          {status.needsAuthorization && (
            <div className="notice" role="note">
              {AUTHORIZATION_HELP}
            </div>
          )}
          {!isSenderVersionSupported(status.version) && (
            <div className="notice" role="note">
              Update your sender: it is older than this extension. See Settings → Your sender.
            </div>
          )}
        </>
      )}
      {error && <SenderErrorMessage error={error} />}
      <button type="button" onClick={() => void conn.check()} disabled={busy}>
        {busy ? "Checking…" : "Refresh"}
      </button>
    </section>
  );
}
