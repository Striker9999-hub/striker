/**
 * Cards shared by Home and the side panel (M9 §3, §5): the one next step,
 * and sending (status, sent today, next time, Pause and Resume).
 */
import { useEffect, useState } from "react";
import { SenderErrorMessage } from "@/components/SenderErrorMessage";
import { Chip, Icon, ProgressBar } from "@/components/ui";
import type { SenderConnection } from "@/hooks/useSenderConnection";
import { useVisibleInterval } from "@/hooks/useVisibleInterval";
import { AUTHORIZATION_HELP, statusLine } from "@/shared/statusText";
import type { ContactOutcomes, QueueItemView, SenderStatus } from "@/shared/types";
import { openApp } from "@/utils/appNav";
import { canResume, PAUSE_GUIDANCE, REFRESH_MS, resumeConfirmation, senderCall, supportsCampaigns, updateBadge } from "@/utils/campaign";
import { isSenderVersionSupported } from "@/utils/connection";
import type { NextStep } from "@/utils/nextStep";
import type { SenderError } from "@/utils/sender";

export function NextStepCard({ step, compact }: { step: NextStep | null; compact?: boolean }) {
  return (
    <section className="card hero" aria-labelledby="next-h">
      <h2 id="next-h" style={{ fontSize: compact ? 14 : undefined }}>
        <Icon name="bolt" color="var(--yellow)" /> Next step
      </h2>
      {step ? (
        <button type="button" className={`accent${compact ? " block" : " lg"}`} onClick={() => void openApp(step.route)}>
          {step.label}
          <Icon name="arrow" />
        </button>
      ) : (
        <p aria-busy="true">…</p>
      )}
    </section>
  );
}

export function statusChip(status: SenderStatus | null, connected: boolean) {
  if (!connected) return <Chip tone="gray">Not connected</Chip>;
  if (!status) return <Chip tone="gray">Checking…</Chip>;
  if (status.paused) return <Chip tone={status.pauseReason === "user" ? "gray" : "yellow"}>Paused</Chip>;
  return (
    <Chip tone="green" dot>
      Running
    </Chip>
  );
}

/** Status line, sent today of the cap, Pause and Resume; warnings only when you need to act. */
export function SendingCard({ conn, extra }: { conn: SenderConnection; extra?: React.ReactNode }) {
  const { sender, status, error, busy } = conn;
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState<SenderError | null>(null);
  useVisibleInterval(() => {
    if (!busy && !acting) void conn.check();
  }, REFRESH_MS);
  useEffect(() => {
    if (status) void updateBadge(status);
  }, [status]);

  const control = async (action: "pause" | "resume") => {
    if (action === "resume" && status) {
      const question = resumeConfirmation(status.pauseReason);
      if (question && !confirm(question)) return;
    }
    setActing(true);
    setActionError(null);
    try {
      const r = await senderCall(action);
      if (r.ok) conn.update(r.data);
      else setActionError(r.error);
    } finally {
      setActing(false);
    }
  };

  if (sender === undefined) return <p aria-busy="true">Checking your sender…</p>;
  if (sender === null) {
    return (
      <section className="card" aria-labelledby="sending-h">
        <h2 id="sending-h">Sending {statusChip(null, false)}</h2>
        <p className="muted">This browser isn't connected to your sender. Paste your connection code in Settings.</p>
      </section>
    );
  }
  return (
    <section className="card" aria-labelledby="sending-h" aria-busy={busy}>
      <h2 id="sending-h">
        Sending {statusChip(status, true)} {status?.devMode && <Chip tone="gray">Test mode</Chip>}
      </h2>
      {status && (
        <>
          <p className="status-line" role="status">
            {statusLine(status)}
          </p>
          {status.paused && <p className="muted">{PAUSE_GUIDANCE[status.pauseReason ?? "user"]}</p>}
          <p>
            Sent today: {status.sentToday} of {status.dailyCap}
          </p>
          <ProgressBar value={status.sentToday} max={status.dailyCap} label="Sent today" />
          {extra}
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
          {status.paused ? (
            <button type="button" disabled={acting || !canResume(status)} onClick={() => void control("resume")}>
              <Icon name="play" /> {acting ? "Resuming…" : "Resume sending"}
            </button>
          ) : (
            <button type="button" disabled={acting} onClick={() => void control("pause")}>
              <Icon name="pause" /> {acting ? "Pausing…" : "Pause sending"}
            </button>
          )}
        </>
      )}
      {error && (
        <>
          <SenderErrorMessage error={error} />
          <button type="button" onClick={() => void conn.check()} disabled={busy}>
            {busy ? "Checking…" : "Refresh"}
          </button>
        </>
      )}
      {actionError && <SenderErrorMessage error={actionError} />}
    </section>
  );
}

/** The sender's queue and outcomes, read once when its status first arrives (needs 1.4.0). */
export function useQueueOverview(status: SenderStatus | null): { items: QueueItemView[]; outcomes: ContactOutcomes[] } | null {
  const [data, setData] = useState<{ items: QueueItemView[]; outcomes: ContactOutcomes[] } | null>(null);
  const can = supportsCampaigns(status);
  useEffect(() => {
    if (!can) return;
    void senderCall("listQueue").then((r) => r.ok && setData({ items: r.data.items, outcomes: r.data.outcomes }));
  }, [can]);
  return data;
}
