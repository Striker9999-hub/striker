/**
 * M11 one-click sender updates (docs/m11-polish-design.md §1.4), in Settings →
 * Your sender. Never silent: shows the current and new version and what
 * changes, installs only on Update (after a confirm), and offers Undo update.
 * Senders before 1.15.1 can't update themselves: they get the manual steps.
 */
import { type ReactNode, useState } from "react";
import { useConfirm } from "@/components/Dialog";
import { SenderErrorMessage } from "@/components/SenderErrorMessage";
import type { SenderConnection } from "@/hooks/useSenderConnection";
import { ONE_CLICK_UPDATE_SENDER, LATEST_SENDER_VERSION, isSenderVersionSupported, senderReleaseUrl, senderUpdateAdds, senderUpdateReady } from "@/utils/connection";
import type { SenderError } from "@/utils/sender";
import { installSenderUpdate, undoSenderUpdate } from "@/utils/senderBundle";
import { UPDATE_STEPS } from "./UpdateBanner";
import { LearnMore } from "./ui";

/** Codes after which the manual steps are the way forward. */
const MANUAL_FALLBACK = new Set(["not_enabled", "blocked", "no_deployment", "not_a_sender"]);

function ManualSteps({ version }: { version: string }) {
  return (
    <LearnMore summary="Update by hand">
      <p>
        You have {version}; the new one is {LATEST_SENDER_VERSION}. {UPDATE_STEPS}
      </p>
      <p>
        <a href={senderReleaseUrl()} target="_blank" rel="noreferrer">
          Download sender {LATEST_SENDER_VERSION} (Code.js and appsscript.json)
        </a>
      </p>
    </LearnMore>
  );
}

export function SenderUpdatePanel({ conn }: { conn: SenderConnection }): ReactNode {
  const [ask, dialog] = useConfirm();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SenderError | null>(null);
  const [done, setDone] = useState("");
  const { sender, status } = conn;
  if (!sender || !status) return null;

  const version = typeof status.version === "string" ? status.version : "an old version";
  const ready = senderUpdateReady(status.version);
  const oneClick = typeof status.version === "string" && isSenderVersionSupported(status.version, ONE_CLICK_UPDATE_SENDER);
  const undo = status.undoVersion ?? null;
  if (!ready && !undo && !done) return null;

  async function update() {
    const ok = await ask({
      title: `Update your sender to ${LATEST_SENDER_VERSION}?`,
      body: (
        <>
          <p>
            You have {version}. The update adds {senderUpdateAdds(status!.version) || "fixes"}.
          </p>
          <p>Your Sheet, queue, history and connection code stay as they are. You can undo the update afterwards.</p>
        </>
      ),
      confirmLabel: `Update to ${LATEST_SENDER_VERSION}`,
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      const r = await installSenderUpdate(sender!);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setDone(`Updated from ${r.data.from} to ${r.data.to}. If Google asks for access again, open the Sheet → Striker → Set up / repair and allow it.`);
      await conn.check();
    } finally {
      setBusy(false);
    }
  }

  async function undoUpdate() {
    const ok = await ask({
      title: `Go back to sender ${undo}?`,
      body: <p>Your sender's code and web app go back to {undo}. Your Sheet, queue and history stay as they are.</p>,
      confirmLabel: `Undo update (back to ${undo})`,
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      const r = await undoSenderUpdate(sender!);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setDone(`Back to sender ${r.data.restored}.`);
      await conn.check();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="notice action" role="note" aria-label="Sender update">
      <div>
        {ready && (
          <>
            <strong>A sender update is ready.</strong>
            {senderUpdateAdds(status.version) && ` It adds ${senderUpdateAdds(status.version)}.`} You have {version}; the new one is {LATEST_SENDER_VERSION}.
          </>
        )}
        {done && (
          <p className="status" role="status">
            {done}
          </p>
        )}
        {error && <SenderErrorMessage error={error} />}
        {ready && (!oneClick || (error?.detail && MANUAL_FALLBACK.has(error.detail))) && <ManualSteps version={version} />}
      </div>
      <div>
        {ready && oneClick && (
          <button type="button" className="sm primary" onClick={() => void update()} disabled={busy}>
            {busy ? "Updating…" : "Update sender"}
          </button>
        )}
        {undo && (
          <button type="button" className="sm" onClick={() => void undoUpdate()} disabled={busy}>
            Undo update (back to {undo})
          </button>
        )}
      </div>
      {dialog}
    </div>
  );
}
