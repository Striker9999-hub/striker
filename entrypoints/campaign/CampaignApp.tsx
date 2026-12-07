/**
 * Campaign page (M7 design §2–§9): sender status with Pause/Resume, then
 * one section per campaign with its emails, then stats.
 */
import { useCallback, useEffect, useState } from "react";
import { SenderErrorMessage } from "@/components/SenderErrorMessage";
import { useVisibleInterval } from "@/hooks/useVisibleInterval";
import { formatClock, statusLine } from "@/shared/statusText";
import type { ContactOutcomes, QueueItemView, SenderStatus } from "@/shared/types";
import {
  type Campaign,
  type ItemAction,
  PAUSE_GUIDANCE,
  QUEUE_STATUS_LABELS,
  REFRESH_MS,
  canResume,
  groupCampaigns,
  itemActions,
  itemTime,
  pendingCount,
  progressText,
  reasonText,
  resumeConfirmation,
  senderCall,
  supportsCampaigns,
  updateBadge,
} from "@/utils/campaign";
import { type Draft, loadBatch } from "@/utils/draftStore";
import type { SenderError } from "@/utils/sender";

/** What the page knows about each queued email from this browser's batches. */
type Known = Record<string, Pick<Draft, "fields" | "company">>;

export interface PageData {
  items: QueueItemView[];
  outcomes: ContactOutcomes[];
  known: Known;
}

export function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
}

async function loadKnown(items: readonly QueueItemView[]): Promise<Known> {
  const known: Known = {};
  for (const id of new Set(items.map((i) => i.campaignId))) {
    const batch = await loadBatch(id);
    for (const d of batch?.drafts ?? []) known[d.id] = { fields: d.fields, company: d.company };
  }
  return known;
}

export function CampaignApp() {
  const [status, setStatus] = useState<SenderStatus | null>(null);
  const [data, setData] = useState<PageData | null>(null);
  const [error, setError] = useState<SenderError | null>(null);
  const [acting, setActing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const showStatus = (s: SenderStatus) => {
    setStatus(s);
    void updateBadge(s);
  };

  const loadList = useCallback(async () => {
    const r = await senderCall("listQueue");
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setData({ items: r.data.items, outcomes: r.data.outcomes, known: await loadKnown(r.data.items) });
  }, []);

  const refresh = useCallback(
    async (first = false) => {
      const r = await senderCall("getStatus");
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setError(null);
      showStatus(r.data);
      if (!supportsCampaigns(r.data)) return;
      // M7 §8: record new bounces when the page opens; a failure here doesn't block the list.
      if (first) await senderCall("syncBounces");
      await loadList();
    },
    [loadList],
  );

  useEffect(() => {
    void refresh(true);
  }, [refresh]);
  useVisibleInterval(() => {
    if (!acting) void refresh();
  }, REFRESH_MS);

  const control = async (action: "pause" | "resume") => {
    if (action === "resume" && status) {
      const question = resumeConfirmation(status.pauseReason);
      if (question && !confirm(question)) return;
    }
    setActing(true);
    try {
      const r = await senderCall(action);
      if (r.ok) {
        setError(null);
        showStatus(r.data);
      } else setError(r.error);
    } finally {
      setActing(false);
    }
  };

  /** Runs one change, then reloads status and list so counts stay right. */
  const act = async (run: () => Promise<{ ok: true } | { ok: false; error: SenderError }>, done: string) => {
    setActing(true);
    setMessage(null);
    try {
      const r = await run();
      if (r.ok) {
        setError(null);
        setMessage(done);
      } else setError(r.error);
      await refresh();
    } finally {
      setActing(false);
    }
  };

  const onItem = (item: QueueItemView, action: ItemAction) => {
    if (action === "remove") void act(() => senderCall("removeQueued", { id: item.id }), `Removed the email to ${item.to}. You can restore it.`);
    if (action === "restore") void act(() => senderCall("restoreQueued", { id: item.id }), `The email to ${item.to} is queued again.`);
  };

  const onCancel = (c: Campaign) => {
    const n = pendingCount(c);
    if (!confirm(`Skip the ${n === 1 ? "email" : `${n} emails`} not sent yet? Sent emails stay sent.`)) return;
    void act(async () => {
      const r = await senderCall("cancel", { campaignId: c.id });
      return r.ok ? { ok: true } : r;
    }, `Campaign cancelled: ${n === 1 ? "1 email" : `${n} emails`} skipped. You can restore them one by one.`);
  };

  const campaigns = data ? groupCampaigns(data.items) : [];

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
                {acting ? "Working…" : "Resume sending"}
              </button>
            ) : (
              <button type="button" disabled={acting} onClick={() => void control("pause")}>
                {acting ? "Working…" : "Pause sending"}
              </button>
            )}
          </>
        ) : (
          !error && <p aria-busy="true">Checking your sender…</p>
        )}
        {error && <SenderErrorMessage error={error} />}
        {message && (
          <p className="status" role="status">
            {message}
          </p>
        )}
      </section>

      {status && !supportsCampaigns(status) && (
        <div className="notice" role="note">
          Update your sender to 1.4.0 to see and manage campaigns here (Settings → Your sender). Pause and Resume already work.
        </div>
      )}

      {data && campaigns.length === 0 && <p>No emails queued yet. Approve a batch on the Drafts page to start a campaign.</p>}
      {campaigns.map((c) => (
        <CampaignSection key={c.id} campaign={c} known={data!.known} busy={acting} onItem={onItem} onCancel={() => onCancel(c)} />
      ))}
    </main>
  );
}

const ACTION_LABELS: Record<ItemAction, string> = {
  edit: "Edit",
  remove: "Remove",
  restore: "Restore",
  retry: "Retry",
  resolve: "Check",
  outcomes: "Outcomes",
};

function CampaignSection(props: { campaign: Campaign; known: Known; busy: boolean; onItem: (item: QueueItemView, a: ItemAction) => void; onCancel: () => void }) {
  const { campaign: c, known } = props;
  const headingId = `c-${c.id}`;
  const pending = pendingCount(c);
  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId}>Campaign of {formatWhen(c.approvedAt) || c.id}</h2>
      <p>
        {progressText(c)}
        {c.next && ` · next at ${formatClock(c.next)}`}
      </p>
      {pending > 0 && (
        <button type="button" disabled={props.busy} onClick={props.onCancel}>
          Cancel campaign
        </button>
      )}
      <p className="muted">Sent means Google accepted the email, not that it reached the inbox.</p>
      <table className="grid">
        <thead>
          <tr>
            <th scope="col">Recipient</th>
            <th scope="col">Company</th>
            <th scope="col">Subject</th>
            <th scope="col">Status</th>
            <th scope="col">Reason</th>
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {c.items.map((item) => {
            const k = known[item.id];
            const name = k ? [k.fields.firstName, k.fields.lastName].filter(Boolean).join(" ") : "";
            const time = itemTime(item);
            return (
              <tr key={item.id}>
                <td>
                  {name && <div>{name}</div>}
                  <span className="muted">{item.to}</span>
                </td>
                <td>{k?.company.name ?? ""}</td>
                <td>{item.subject}</td>
                <td>
                  {QUEUE_STATUS_LABELS[item.status] ?? item.status}
                  {time && <span className="muted"> {time.label === "at" ? `at ${formatClock(time.at)}` : formatWhen(time.at)}</span>}
                </td>
                <td>{reasonText(item)}</td>
                <td>
                  {itemActions(item)
                    .filter((a) => a === "remove" || a === "restore")
                    .map((a) => (
                      <button key={a} type="button" disabled={props.busy} aria-label={`${ACTION_LABELS[a]}: email to ${item.to}`} onClick={() => props.onItem(item, a)}>
                        {ACTION_LABELS[a]}
                      </button>
                    ))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
