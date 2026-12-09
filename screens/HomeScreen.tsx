/**
 * Home (M9 §3): the next step, sending, three numbers, the campaigns with
 * their progress, New campaign. While setup isn't finished, a setup card
 * replaces the numbers.
 */
import { useEffect, useState } from "react";
import { NextStepCard, SendingCard, useQueueOverview } from "@/components/HomeCards";
import { Chip, EmptyState, Icon, InfoTip, PageHeader, ProgressBar, type ChipTone } from "@/components/ui";
import { useNextStep } from "@/hooks/useNextStep";
import { useSenderConnection } from "@/hooks/useSenderConnection";
import { ROUTES } from "@/utils/appNav";
import { groupCampaigns, outcomeMap, percent, stats, type Campaign } from "@/utils/campaign";
import { campaignStep } from "@/utils/campaignPlan";
import { isApproved, loadCurrentBatch, type DraftBatch } from "@/utils/draftStore";
import { isSetupComplete, loadSetupProgress, STEP_IDS, type SetupProgress } from "@/utils/setup";
import { type FinishChecklist, finishSetupHiddenItem, isFinished, loadFinishChecklist } from "@/utils/finishSetup";
import { formatWhen } from "@/entrypoints/campaign/CampaignApp";

const STEP_TITLES = { recipients: "Recipients", write: "Write", review: "Review", send: "Send & track" } as const;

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
      <PageHeader
        title="Home"
        hint="Where your outreach stands."
        action={
          <a className="btn" href={`#${ROUTES.current("recipients")}`}>
            <Icon name="plus" /> New campaign
          </a>
        }
      />
      <NextStepCard step={step} />
      {setupDone && <FinishSetupCard lastTestEmailAt={status?.lastTestEmailAt ?? null} />}
      {!setupDone && progress ? (
        <section className="card" aria-labelledby="setup-h">
          <h2 id="setup-h">Setup</h2>
          <p className="muted">Connect Striker to a Google Sheet in your own account. Two steps, about 5 minutes.</p>
          <ProgressBar value={progress.completed.length} max={STEP_IDS.length} label="Setup steps done" />
          <p className="muted">
            {progress.completed.length} of {STEP_IDS.length} steps done.
          </p>
          <a className="btn primary" href={`#${ROUTES.setup}`}>
            Continue setup
          </a>
        </section>
      ) : (
        <div className="grid cols-21">
          <SendingCard conn={conn} />
          <div className="grid" style={{ gap: 12 }} aria-label="Numbers">
            <a className="card stat card-link" href={`#${ROUTES.sent}`}>
              <span className="stat-icon cyan" aria-hidden="true">
                <Icon name="send" />
              </span>
              <div>
                <div className="muted">Sent (all time)</div>
                <div className="big">{all ? all.sent : (status?.counts.sent ?? "–")}</div>
              </div>
            </a>
            <div className="stat-wrap">
              <a className="card stat card-link" href={`#${ROUTES.replies}`}>
                <span className="stat-icon green" aria-hidden="true">
                  <Icon name="reply" />
                </span>
                <div>
                  <div className="muted">Replies</div>
                  <div className="big">
                    {all ? all.replied : "–"}
                    {all && (
                      <small>
                        {" "}
                        of {all.sent} ({percent(all.replied, all.sent)})
                      </small>
                    )}
                  </div>
                </div>
              </a>
              <span className="stat-tip">
                <InfoTip label="Replies">Marked by you. Striker doesn't read your inbox yet.</InfoTip>
              </span>
            </div>
          </div>
        </div>
      )}
      {!batch && campaigns.length === 0 ? (
        <EmptyState title="No campaigns yet." text="Pick contacts, prepare and review the emails, then send." />
      ) : (
      <section aria-labelledby="camps-h">
        <h2 id="camps-h">Campaigns</h2>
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
                <span className="muted num" style={{ minWidth: 80 }}>
                  {sent} of {c.items.length} sent
                </span>
                <Chip tone={tone}>{text}</Chip>
              </li>
            );
          })}
        </ul>
      </section>
      )}
    </main>
  );
}

const FINISH_ITEMS: { key: keyof FinishChecklist; label: string }[] = [
  { key: "you", label: "Your name and signature" },
  { key: "test", label: "Send yourself a test email" },
  { key: "ai", label: "AI key, for research and drafts (optional)" },
];

/** What the wizard left for later, until it's done or hidden. */
function FinishSetupCard({ lastTestEmailAt }: { lastTestEmailAt: string | null }) {
  const [list, setList] = useState<FinishChecklist | null>(null);
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    void loadFinishChecklist({ lastTestEmailAt }).then(setList);
    void finishSetupHiddenItem.getValue().then(setHidden);
  }, [lastTestEmailAt]);
  if (!list || hidden || isFinished(list)) return null;
  return (
    <section className="card" aria-labelledby="finish-h">
      <h2 id="finish-h">Finish setup</h2>
      <ul className="checklist">
        {FINISH_ITEMS.map((i) => (
          <li key={i.key}>
            {list[i.key] ? <Icon name="check" /> : <span aria-hidden="true">○</span>} {i.label}
            {list[i.key] && <span className="sr-only"> (done)</span>}
          </li>
        ))}
      </ul>
      <a className="btn primary" href={`#${ROUTES.finish}`}>
        Finish setup
      </a>{" "}
      <button
        type="button"
        className="link"
        onClick={() => {
          setHidden(true);
          void finishSetupHiddenItem.setValue(true);
        }}
      >
        Hide
      </button>
    </section>
  );
}
