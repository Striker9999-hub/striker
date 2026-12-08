/**
 * Cards shared by Home and the side panel (M9 §3, §5): the one next step,
 * and sending (status, sent today, next time, Pause and Resume).
 */
import { useEffect, useState } from "react";
import { useConfirm } from "@/components/Dialog";
import { SenderErrorMessage } from "@/components/SenderErrorMessage";
import { UpdateBanner } from "@/components/UpdateBanner";
import { Chip, Icon, ProgressBar } from "@/components/ui";
import type { SenderConnection } from "@/hooks/useSenderConnection";
import { useVisibleInterval } from "@/hooks/useVisibleInterval";
import { AUTHORIZATION_HELP, sentCountLabel, statusLine, watchdogWarning } from "@/shared/statusText";
import type { ContactOutcomes, QueueItemView, SenderStatus } from "@/shared/types";
import { openApp, ROUTES } from "@/utils/appNav";
import { canResume, PAUSE_GUIDANCE, REFRESH_MS, resumeConfirmation, senderCall, supportsCampaigns, updateBadge } from "@/utils/campaign";
import type { NextStep } from "@/utils/nextStep";
import type { SenderError } from "@/utils/sender";

export function NextStepCard({ step, compact }: { step: NextStep | null; compact?: boolean }) {
  return (
    <section className="card hero" aria-labelledby="next-h">
      <h2 id="next-h" style={{ fontSize: compact ? 14 : undefined }}>
        <Icon name="bolt" color="var(--pink)" /> Next step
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
  if (status.paused) return <Chip tone="yellow">Paused</Chip>;
  return (
    <Chip tone="green" dot>
      Running
    </Chip>
  );
}

/**
 * The Sending card's content, shared by Home, the side panel and a campaign's
 * Send & track page (M11 §4.1 item 9): status, sent today of the cap, Pause
 * or Resume; warnings only when you need to act.
 */
export function SendingView(props: {
  status: SenderStatus;
  acting: boolean;
  onControl: (action: "pause" | "resume") => void;
  extra?: React.ReactNode;
}) {
  const { status, acting } = props;
  return (
    <>
      <p className="status-line" role="status">
        {!status.paused && status.idleReason === "nothing queued" ? "Running · nothing waiting to send" : statusLine(status)}
      </p>
      {status.paused && <p className="muted">{PAUSE_GUIDANCE[status.pauseReason ?? "user"]}</p>}
      <p>
        {sentCountLabel(status)}: {status.sentToday} of {status.dailyCap}{" "}
        <button type="button" className="link" aria-label="Change the daily limit" onClick={() => void openApp(ROUTES.limits)}>
          Change
        </button>
      </p>
      <ProgressBar value={status.sentToday} max={status.dailyCap} label={sentCountLabel(status)} />
      {props.extra}
      {watchdogWarning(status, new Date()) && (
        <div className="notice" role="alert">
          {watchdogWarning(status, new Date())}
        </div>
      )}
      {status.needsAuthorization && (
        <div className="notice" role="note">
          {AUTHORIZATION_HELP}
        </div>
      )}
      <UpdateBanner version={status.version} />
      {status.paused ? (
        <button type="button" disabled={acting || !canResume(status)} onClick={() => props.onControl("resume")}>
          <Icon name="play" /> {acting ? "Resuming…" : "Resume sending"}
        </button>
      ) : (
        <button type="button" disabled={acting} onClick={() => props.onControl("pause")}>
          <Icon name="pause" /> {acting ? "Pausing…" : "Pause sending"}
        </button>
      )}
    </>
  );
}

/** The card heading: "Sending", the status chip, and "Test mode" when on. */
export function SendingHeading({ status, connected, id = "sending-h" }: { status: SenderStatus | null; connected: boolean; id?: string }) {
  return (
    <h2 id={id}>
      Sending {statusChip(status, connected)} {status?.devMode && <Chip tone="gray">Test mode</Chip>}
    </h2>
  );
}

/** Resume after an automatic pause asks first, in the shared Dialog. */
export function useResumeCheck() {
  const [ask, dialog] = useConfirm();
  const check = async (status: SenderStatus | null) => {
    const question = status ? resumeConfirmation(status.pauseReason) : null;
    return !question || ask({ title: "Resume sending?", body: question, confirmLabel: "Resume sending" });
  };
  return [check, dialog] as const;
}

/** Home and the side panel: the Sending card with its own status refresh. */
export function SendingCard({ conn, extra }: { conn: SenderConnection; extra?: React.ReactNode }) {
  const { sender, status, error, busy } = conn;
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState<SenderError | null>(null);
  const [resumeOk, confirmDialog] = useResumeCheck();
  useVisibleInterval(() => {
    if (!busy && !acting) void conn.check();
  }, REFRESH_MS);
  useEffect(() => {
    if (status) void updateBadge(status);
  }, [status]);

  const control = async (action: "pause" | "resume") => {
    if (action === "resume" && !(await resumeOk(status))) return;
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
        <SendingHeading status={null} connected={false} />
        <p className="muted">This browser isn't connected to your sender.</p>
      </section>
    );
  }
  return (
    <section className="card" aria-labelledby="sending-h" aria-busy={busy}>
      <SendingHeading status={status} connected />
      {status && <SendingView status={status} acting={acting} onControl={(a) => void control(a)} extra={extra} />}
      {error && (
        <>
          <SenderErrorMessage error={error} />
          <button type="button" onClick={() => void conn.check()} disabled={busy}>
            {busy ? "Checking…" : "Refresh"}
          </button>
        </>
      )}
      {actionError && <SenderErrorMessage error={actionError} />}
      {confirmDialog}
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
