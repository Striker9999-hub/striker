/**
 * Campaign page (M7 design §2–§9): sender status with Pause/Resume, then
 * one section per campaign with its emails, then stats.
 */
import { useCallback, useEffect, useState } from "react";
import { SenderErrorMessage } from "@/components/SenderErrorMessage";
import { useVisibleInterval } from "@/hooks/useVisibleInterval";
import { statusLine } from "@/shared/statusText";
import type { SenderStatus } from "@/shared/types";
import { PAUSE_GUIDANCE, REFRESH_MS, canResume, resumeConfirmation, senderCall, updateBadge } from "@/utils/campaign";
import type { SenderError } from "@/utils/sender";

export function CampaignApp() {
  const [status, setStatus] = useState<SenderStatus | null>(null);
  const [error, setError] = useState<SenderError | null>(null);
  const [acting, setActing] = useState(false);

  const refresh = useCallback(async () => {
    const r = await senderCall("getStatus");
    if (r.ok) {
      setStatus(r.data);
      setError(null);
      void updateBadge(r.data);
    } else setError(r.error);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useVisibleInterval(() => void refresh(), REFRESH_MS);

  const control = async (action: "pause" | "resume") => {
    if (action === "resume" && status) {
      const question = resumeConfirmation(status.pauseReason);
      if (question && !confirm(question)) return;
    }
    setActing(true);
    try {
      const r = await senderCall(action);
      if (r.ok) {
        setStatus(r.data);
        setError(null);
        void updateBadge(r.data);
      } else setError(r.error);
    } finally {
      setActing(false);
    }
  };

  return (
    <main className="wide">
      <h1>Campaigns</h1>
      <section aria-labelledby="sender-h">
        <h2 id="sender-h">Your sender</h2>
        {status ? (
          <>
            <p className="status-line" role="status">
              {statusLine(status)}
            </p>
            {status.paused && <p className="muted">{PAUSE_GUIDANCE[status.pauseReason ?? "user"]}</p>}
            <p>
              Sent today: {status.sentToday} of {status.dailyCap}
              {status.devMode && " · DEV_MODE is on: only allowlisted addresses receive mail."}
            </p>
            {status.paused ? (
              <button type="button" className="primary" disabled={acting || !canResume(status)} onClick={() => void control("resume")}>
                {acting ? "Resuming…" : "Resume sending"}
              </button>
            ) : (
              <button type="button" disabled={acting} onClick={() => void control("pause")}>
                {acting ? "Pausing…" : "Pause sending"}
              </button>
            )}
          </>
        ) : (
          !error && <p aria-busy="true">Checking your sender…</p>
        )}
        {error && <SenderErrorMessage error={error} />}
      </section>
    </main>
  );
}
