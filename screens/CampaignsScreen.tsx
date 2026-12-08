/**
 * Campaigns (UI polish §3): the campaign in preparation with its steps and
 * Continue, then every campaign with its status, progress, replies and last
 * activity. Clicking a campaign opens it.
 */
import { useEffect, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { useQueueOverview } from "@/components/HomeCards";
import { Chip, EmptyState, Icon, PageHeader, Stepper, type ChipTone } from "@/components/ui";
import { useSenderConnection } from "@/hooks/useSenderConnection";
import { ROUTES, type CampaignStep } from "@/utils/appNav";
import { groupCampaigns, outcomeMap, stats, type Campaign } from "@/utils/campaign";
import { campaignStep } from "@/utils/campaignPlan";
import { formatDateTime } from "@/utils/dates";
import { isApproved, loadCurrentBatch, type DraftBatch } from "@/utils/draftStore";

export const STEP_ORDER: readonly CampaignStep[] = ["recipients", "write", "review", "send"];
export const STEP_NAMES: Record<CampaignStep, string> = { recipients: "Recipients", write: "Write", review: "Review", send: "Send & track" };

const PENDING = ["queued", "scheduled", "sending"];

/** Sending / Paused / Done / Cancelled, from the campaign's rows and whether sending is paused. */
export function campaignState(c: Pick<Campaign, "counts" | "items">, paused: boolean): [ChipTone, string] {
  const n = (k: string) => c.counts[k] ?? 0;
  const pending = PENDING.reduce((s, k) => s + n(k), 0);
  if (pending > 0) return paused ? ["yellow", "Paused"] : ["blue", "Sending"];
  if (n("cancelled") > 0 && n("sent") === 0) return ["gray", "Cancelled"];
  if (n("uncertain") + n("failed") > 0) return ["red", "Problem"];
  return ["green", "Done"];
}

const lastActivity = (c: Campaign) =>
  c.items.reduce((max, i) => {
    const t = i.sentAt || i.updatedAt || i.approvedAt;
    return t > max ? t : max;
  }, "");

const domainOf = (email: string) => email.split("@")[1] ?? email;

export function CampaignsScreen() {
  const conn = useSenderConnection();
  const status = conn.status ?? null;
  const queue = useQueueOverview(status);
  const [batch, setBatch] = useState<DraftBatch | null | undefined>(undefined);
  useEffect(() => {
    void loadCurrentBatch().then(setBatch);
  }, []);
  const outcomes = outcomeMap(queue?.outcomes ?? []);
  const campaigns = queue ? groupCampaigns(queue.items) : [];
  const empty = batch === null && campaigns.length === 0;

  return (
    <main>
      <PageHeader
        title="Campaigns"
        hint="Recipients → Write → Review → Send & track."
        action={
          !batch && (
            <a className={`btn${empty ? "" : " primary"}`} href={`#${ROUTES.current("recipients")}`}>
              <Icon name="plus" /> New campaign
            </a>
          )
        }
      />
      {batch && <InPreparation batch={batch} />}
      {empty ? (
        <EmptyState
          title="No campaigns yet"
          text="Pick recipients, write and review the emails, then send."
          action={
            <a className="btn primary" href={`#${ROUTES.current("recipients")}`}>
              Start a campaign
            </a>
          }
        />
      ) : (
        campaigns.length > 0 && (
          <section aria-labelledby="all-h">
            <h2 id="all-h">All campaigns</h2>
            <ul className="rows campaigns-list" aria-label="All campaigns">
              {campaigns.map((c) => {
                const [tone, text] = campaignState(c, !!status?.paused);
                const sent = c.counts.sent ?? 0;
                const replied = stats(c.items, outcomes).replied;
                const name = `Campaign of ${formatDateTime(c.approvedAt) || c.id}`;
                const last = lastActivity(c);
                return (
                  <li key={c.id}>
                    <a className="row-link" href={`#${ROUTES.campaign(c.id, "send")}`}>
                      <Avatar name={domainOf(c.items[0]?.to ?? name)} />
                      <span className="row-main">
                        <strong>{name}</strong>
                        <span className="cell-sub">{last ? `Last activity ${formatDateTime(last)}` : ""}</span>
                      </span>
                      <Chip tone={tone}>{text}</Chip>
                      <span className="num">
                        {sent} / {c.items.length} sent
                      </span>
                      <span className="num muted">
                        {replied} {replied === 1 ? "reply" : "replies"}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>
        )
      )}
      {!queue && status === null && campaigns.length === 0 && batch !== undefined && !empty && (
        <p className="muted">Connect your sender in Settings to see sent campaigns.</p>
      )}
    </main>
  );
}

function InPreparation({ batch }: { batch: DraftBatch }) {
  const step = campaignStep(batch);
  const at = STEP_ORDER.indexOf(step);
  const ready = batch.drafts.filter((d) => (step === "review" || step === "send" ? isApproved(d) : d.state === "drafted")).length;
  return (
    <section className="card" aria-labelledby="prep-h">
      <div className="card-head">
        <h2 id="prep-h">In preparation</h2>
        <a className="btn primary" href={`#${ROUTES.current(step)}`}>
          Continue →
        </a>
      </div>
      <Stepper label="Campaign steps" steps={STEP_ORDER.map((s, i) => ({ title: STEP_NAMES[s]!, hint: "", state: i < at ? "done" : i === at ? "current" : "todo" }))} />
      <p className="muted">
        {batch.drafts.length} {batch.drafts.length === 1 ? "email" : "emails"} · {ready} {step === "review" || step === "send" ? "approved" : "ready"}
      </p>
    </section>
  );
}
