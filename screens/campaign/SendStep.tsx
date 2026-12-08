/**
 * Campaign step 4 (M9 §4, U5): entering it shows the schedule and one
 * confirmation that queues the approved emails (the existing batch
 * approval, now at the step boundary). Then progress, replies and the
 * emails with their actions.
 */
import { DEFAULT_OPT_OUT_LINE } from "@/shared/optout";
import { useEffect, useState } from "react";
import { Chip, EmptyState, Icon, StepFooter } from "@/components/ui";
import { CampaignApp } from "@/entrypoints/campaign/CampaignApp";
import type { SendSettings } from "@/shared/limits";
import type { SenderStatus } from "@/shared/types";
import { openApp, ROUTES } from "@/utils/appNav";
import { checkSender } from "@/utils/connection";
import { batchFlags, toSend } from "@/utils/draftChecks";
import { approveAndQueue, scheduleText, sendSchedule } from "@/utils/draftQueue";
import { isApproved, loadCurrentBatch, type DraftBatch } from "@/utils/draftStore";
import { loadConfirmedProfile, loadFirstEmailSignature, loadPreferences } from "@/utils/profileStore";
import { loadSendSettings } from "@/utils/settings";
import { plural } from "./campaignData";

/** The queue result, shown once on the campaign's own page after moving there. */
let flash: string | null = null;

interface Data {
  batch: DraftBatch | null;
  settings: SendSettings;
  signature: string;
  optOutLine: string;
  knownTerms: string[];
}

export function SendStep({ id }: { id: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [status, setStatus] = useState<SenderStatus | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shown] = useState(() => {
    const f = flash;
    flash = null;
    return f;
  });

  useEffect(() => {
    if (id !== "current") return;
    void Promise.all([loadCurrentBatch(), loadSendSettings(), loadPreferences(), loadConfirmedProfile()]).then(async ([batch, settings, prefs, profile]) =>
      setData({ batch, settings, signature: await loadFirstEmailSignature(prefs), optOutLine: prefs?.optOutLine ?? DEFAULT_OPT_OUT_LINE, knownTerms: (profile?.skills ?? []).map((k) => k.name) }),
    );
    void checkSender().then((r) => setStatus(r?.ok ? r.data : null));
  }, [id]);

  if (id !== "current") return <CampaignApp only={id} flash={shown} />;
  if (!data) return <p aria-busy="true">Loading…</p>;
  if (!data.batch) return <CampaignApp only="latest" flash={shown} />;

  const batch = data.batch;
  const approved = toSend(batch).filter(isApproved);
  const outCount = batch.drafts.length - approved.length;
  if (approved.length === 0) {
    return <EmptyState title="No approved emails yet." text="Approve emails in Review; only approved ones are queued." action={<a className="btn primary" href={`#${ROUTES.current("review")}`}>Go to Review</a>} />;
  }
  const ids = new Set(approved.map((d) => d.id));
  const blocked = [...batchFlags(batch, data.signature, data.knownTerms, data.optOutLine).entries()].some(([did, f]) => ids.has(did) && f.some((x) => x.severity === "block"));
  const settings = status?.settings ?? data.settings;
  const schedule = sendSchedule(approved.length, settings, new Date(), status ? { sentToday: status.sentToday, alreadyQueued: (status.counts.queued ?? 0) + (status.counts.scheduled ?? 0) } : {});

  const queue = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await approveAndQueue(batch.id, data.signature, data.knownTerms, new Date(), { onlyApproved: true });
      if (!r.ok) {
        setError(r.error.message);
        return;
      }
      const parts = [`Queued ${plural(r.added, "email")} in your Sheet`];
      if (r.duplicates) parts.push(`${r.duplicates} already there`);
      if (r.rejected.length) parts.push(`${r.rejected.length} refused by your sender (${r.rejected.map((x) => `${x.email}: ${x.message}`).join("; ")})`);
      flash = `${parts.join(", ")}. ${scheduleText(schedule)}`;
      await openApp(ROUTES.campaign(batch.campaignId, "send"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
    <section className="card" aria-labelledby="queue-h">
      <h2 id="queue-h">
        <Icon name="send" /> Ready to send
      </h2>
      <p>{scheduleText(schedule)}</p>
      {outCount > 0 && <p className="muted">{plural(outCount, "email")} not approved (skipped, not drafted or not reviewed) stay out of this campaign.</p>}
      {status?.devMode && <Chip tone="gray">Test mode: only your test addresses receive email</Chip>}
      {status === null && (
        <p className="warning">
          Your sender isn't connected or didn't answer.{" "}
          <button type="button" className="sm" onClick={() => void checkSender().then((r) => setStatus(r?.ok ? r.data : null))}>
            Try again
          </button>{" "}
          <button type="button" className="sm" onClick={() => void openApp(ROUTES.settings)}>
            Open Settings
          </button>
        </p>
      )}
      {blocked && (
        <p className="error">
          An approved email now has a Must fix.{" "}
          <a className="btn sm" href={`#${ROUTES.current("review")}`}>
            Fix it in Review
          </a>
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error} Nothing is sent twice if you try again.{" "}
          <button type="button" className="sm" disabled={busy} onClick={() => void queue()}>
            Try again
          </button>
        </p>
      )}
    </section>
    <StepFooter
      back={{ href: `#${ROUTES.current("review")}` }}
      next={{
        label: busy ? "Sending…" : `Send ${plural(approved.length, "approved email")}`,
        onClick: () => void queue(),
        busy: busy || status === undefined,
        ...(status === null
          ? { blocked: "Your sender isn't connected or didn't answer. Connect it in Settings, then try again." }
          : blocked
            ? { blocked: "An approved email now has a Must fix. Fix it in Review first." }
            : {}),
      }}
    />
    </>
  );
}
