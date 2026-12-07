/**
 * Home (M9 §3): the next step, sending, three numbers, the campaigns with
 * their progress, New campaign. While setup isn't finished, a setup card
 * replaces the numbers.
 */
import { PulseLine } from "@/components/Signal";
import { useEffect, useState } from "react";
import { NextStepCard, SendingCard, useQueueOverview } from "@/components/HomeCards";
import { Chip, Icon, ProgressBar, type ChipTone } from "@/components/ui";
import { useNextStep } from "@/hooks/useNextStep";
import { useSenderConnection } from "@/hooks/useSenderConnection";
import { formatClock } from "@/shared/statusText";
import { ROUTES } from "@/utils/appNav";
import { groupCampaigns, outcomeMap, percent, stats, type Campaign } from "@/utils/campaign";
import { campaignStep } from "@/utils/campaignPlan";
import { isApproved, loadCurrentBatch, type DraftBatch } from "@/utils/draftStore";
import { isSetupComplete, loadSetupProgress, STEP_IDS, type SetupProgress } from "@/utils/setup";
import { formatWhen } from "@/entrypoints/campaign/CampaignApp";

const STEP_TITLES = { contacts: "Contacts", prepare: "Prepare", review: "Review", send: "Send & track" } as const;

function campaignChip(c: Campaign, replied: number): [ChipTone, string] {
  const n = (k: string) => c.counts[k] ?? 0;
  if (n("uncertain") + n("failed")) return ["yellow", `${n("uncertain") + n("failed")} to check`];
  if (replied) return ["green", `${replied} ${replied === 1 ? "reply" : "replies"}`];
  if (n("queued") + n("scheduled") + n("sending")) return ["blue", "Sending"];
  return ["gray", "Done"];
}

export function HomeScreen() {
  const conn = useSenderConnection();
  const status = conn.status ?? null;
  const step = useNextStep(status);
  const queue = useQueueOverview(status);
  const [progress, setProgress] = useState<SetupProgress | null>(null);
  const [batch, setBatch] = useState<DraftBatch | null>(null);
  useEffect(() => {
    void loadSetupProgress().then(setProgress);
    void loadCurrentBatch().then(setBatch);
  }, []);

  const outcomes = outcomeMap(queue?.outcomes ?? []);
  const all = queue ? stats(queue.items, outcomes) : null;
  const campaigns = queue ? groupCampaigns(queue.items) : [];
  const setupDone = progress ? isSetupComplete(progress) : true;

  return (
    <main>
      <div className="page-head">
        <div>
          <h1>Home</h1>
          <p className="sub">Where your outreach stands.</p>
        </div>
        <PulseLine />
      </div>
      <NextStepCard step={step} />
      {!setupDone && progress ? (
        <section className="card" aria-labelledby="setup-h">
          <h2 id="setup-h">Setup</h2>
          <p className="muted">Connect Striker to a Google Sheet in your own account before your first campaign. It takes about 10–15 minutes.</p>
          <ProgressBar value={progress.completed.length} max={STEP_IDS.length} label="Setup steps done" />
          <p className="muted">
            {progress.completed.length} of {STEP_IDS.length} steps done.
          </p>
        </section>
      ) : (
        <div className="grid cols-21">
          <SendingCard conn={conn} extra={status?.nextSendAt && !status.paused && <p className="muted">Next send at {formatClock(status.nextSendAt)}</p>} />
          <div className="grid" style={{ gap: 12 }} aria-label="Numbers">
            <div className="card">
              <div className="muted">Emails sent</div>
              <div className="big">{all ? all.sent : (status?.counts.sent ?? "–")}</div>
            </div>
            <div className="card">
              <div className="muted">Replies</div>
              <div className="big">
                {all ? all.replied : "–"} {all && <small>{percent(all.replied, all.sent)}</small>}
              </div>
              <div className="muted">What you marked</div>
            </div>
          </div>
        </div>
      )}
      <section aria-labelledby="camps-h">
        <div className="hstack">
          <h2 id="camps-h">Campaigns</h2>
          <span style={{ flex: 1 }} />
          <a className="btn" href={`#${ROUTES.current("contacts")}`}>
            <Icon name="plus" /> New campaign
          </a>
        </div>
        <ul className="rows" aria-label="Campaigns">
          {batch && (
            <li>
              <a href={`#${ROUTES.current(campaignStep(batch))}`} style={{ flex: 1 }}>
                <strong>Campaign in preparation</strong>
              </a>
              <span className="muted">
                {batch.drafts.filter(isApproved).length} of {batch.drafts.length} approved
              </span>
              <Chip tone="yellow">{STEP_TITLES[campaignStep(batch)]}</Chip>
            </li>
          )}
          {campaigns.map((c) => {
            const sent = c.counts.sent ?? 0;
            const [tone, text] = campaignChip(c, stats(c.items, outcomes).replied);
            return (
              <li key={c.id}>
                <a href={`#${ROUTES.campaign(c.id, "send")}`} style={{ flex: 1 }}>
                  <strong>Campaign of {formatWhen(c.approvedAt) || c.id}</strong>
                </a>
                <span style={{ width: 160 }}>
                  <ProgressBar value={sent} max={c.items.length} label={`Sent ${sent} of ${c.items.length}`} />
                </span>
                <span className="muted">
                  {sent} of {c.items.length} sent
                </span>
                <Chip tone={tone}>{text}</Chip>
              </li>
            );
          })}
        </ul>
        {!batch && campaigns.length === 0 && <p className="muted">No campaigns yet. Start one: pick contacts, prepare, review, send.</p>}
      </section>
    </main>
  );
}
