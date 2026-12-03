import { useId, useState } from "react";
import { ConnectForm } from "@/components/ConnectForm";
import { SenderErrorMessage } from "@/components/SenderErrorMessage";
import { AUTHORIZATION_HELP, statusLine, uncertainWarning } from "@/shared/statusText";
import type { SenderConnection } from "@/hooks/useSenderConnection";
import { isSenderVersionSupported, maskDeploymentId, maskSecret } from "@/utils/connection";

const UPDATE_STEPS =
  "Copy the new Code.js into your Apps Script project, then Deploy → Manage deployments → Edit → Version: New version → Deploy. " +
  "That keeps your URL and connection code. If Google asks for access again, open the Sheet → Striker → Set up / repair and allow it.";

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** M3 design §5: masked URL id, last check, version, test, replace, disconnect. */
export function ConnectionSection({ conn }: { conn: SenderConnection }) {
  const id = useId();
  const [replacing, setReplacing] = useState(false);
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  const [notice, setNotice] = useState("");

  const { sender, status, error, busy } = conn;

  if (sender === undefined) return <section aria-busy="true">Loading…</section>;

  const heading = (
    <h2 id={`${id}-h`}>Your sender</h2>
  );

  if (sender === null || replacing) {
    return (
      <section aria-labelledby={`${id}-h`}>
        {heading}
        <p className="muted">
          Striker sends email through a Google Sheet and script in your own Google account. Paste the connection code
          the Sheet showed you (Striker → Set up / repair).
        </p>
        <ConnectForm
          busy={busy}
          connect={conn.connect}
          onConnected={(o) => {
            setReplacing(false);
            setNotice(
              o.versionOk
                ? `Connected to your sender${o.status.version ? ` (version ${o.status.version})` : ""}.`
                : "Connected, but your sender needs an update.",
            );
          }}
          onCancel={sender ? () => setReplacing(false) : undefined}
        />
      </section>
    );
  }

  const version = status?.version ?? sender.lastCheck?.version;
  const needsUpdate = status !== null && !isSenderVersionSupported(status.version);
  const warning = status ? uncertainWarning(status.counts.uncertain) : null;

  return (
    <section aria-labelledby={`${id}-h`}>
      {heading}
      {notice && (
        <p className="status" role="status">
          {notice}
        </p>
      )}
      <dl className="facts">
        <dt>Deployment</dt>
        <dd>{maskDeploymentId(sender.url)}</dd>
        <dt>Secret</dt>
        <dd>{maskSecret(sender.secret)}</dd>
        <dt>Version</dt>
        <dd>{version ?? "unknown"}</dd>
        <dt>Last check</dt>
        <dd>
          {sender.lastCheck
            ? `${formatTime(sender.lastCheck.at)}, ${sender.lastCheck.ok ? "OK" : "failed"}`
            : "never"}
        </dd>
        {status && (
          <>
            <dt>Status</dt>
            <dd>{statusLine(status)}</dd>
            <dt>Sent today</dt>
            <dd>
              {status.sentToday} of {status.dailyCap}
            </dd>
            <dt>DEV_MODE</dt>
            <dd>
              {status.devMode
                ? `On: only the ${status.allowlistCount} allowlisted address${status.allowlistCount === 1 ? "" : "es"} receive mail`
                : "Off"}
            </dd>
            <dt>Sheet time zone</dt>
            <dd>{status.sheetTimeZone ?? "unknown"}</dd>
          </>
        )}
      </dl>
      {warning && (
        <p className="warning" role="status">
          {warning}
        </p>
      )}
      {status?.needsAuthorization && (
        <div className="notice" role="note">
          {AUTHORIZATION_HELP}
        </div>
      )}
      {needsUpdate && (
        <div className="notice" role="note">
          <strong>Update your sender.</strong> It is older than this extension (needs {"≥"} 1.1.0). {UPDATE_STEPS}
        </div>
      )}
      {error && <SenderErrorMessage error={error} />}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setNotice("");
          void conn.check();
        }}
      >
        {busy ? "Testing…" : "Test connection"}
      </button>
      <button type="button" onClick={() => setReplacing(true)}>
        Replace connection code
      </button>
      {!confirmingDisconnect ? (
        <button type="button" className="danger" onClick={() => setConfirmingDisconnect(true)}>
          Disconnect…
        </button>
      ) : (
        <div role="group" aria-label="Confirm disconnect">
          <p>
            This removes the URL and secret from this browser only. Your Sheet keeps running and sends what is already
            queued; pause it from the Sheet if you want it to stop.
          </p>
          <button
            type="button"
            className="danger"
            onClick={() => {
              setConfirmingDisconnect(false);
              setNotice("");
              void conn.disconnect();
            }}
          >
            Disconnect
          </button>
          <button type="button" onClick={() => setConfirmingDisconnect(false)}>
            Cancel
          </button>
        </div>
      )}
    </section>
  );
}
