/**
 * Campaign page (M7 design §2–§9): sender status with Pause/Resume, then
 * one section per campaign with its emails, then stats.
 */
import { Fragment, useCallback, useEffect, useState } from "react";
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
  updateLocalDraft,
} from "@/utils/campaign";
import { type Draft, loadBatch } from "@/utils/draftStore";
import { type EmailFlag, checkDraft } from "@/utils/emailAssembly";
import { hasOptOutLine } from "@/shared/optout";
import { loadPreferences } from "@/utils/profileStore";
import type { SenderError } from "@/utils/sender";

/** An open panel under one email's row. */
type Panel = { id: string; kind: "edit" | "resolve" | "outcomes" } | null;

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
  const [panel, setPanel] = useState<Panel>(null);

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
    if (action === "retry") void act(() => senderCall("retryFailed", { id: item.id }), `The email to ${item.to} is queued again. Gmail Sent is checked first, so it can't go out twice.`);
    if (action === "edit" || action === "resolve" || action === "outcomes") setPanel(panel?.id === item.id && panel.kind === action ? null : { id: item.id, kind: action });
  };

  const renderPanel = (item: QueueItemView) => {
    if (!panel || panel.id !== item.id) return null;
    const close = () => setPanel(null);
    if (panel.kind === "edit") {
      return (
        <EditPanel
          item={item}
          firstName={data?.known[item.id]?.fields.firstName ?? ""}
          onClose={close}
          onSaved={async (subject, body) => {
            close();
            const prefs = await loadPreferences();
            await updateLocalDraft(item.campaignId, item.id, subject, body, prefs?.signature ?? "");
            setMessage(`Saved. The edited email to ${item.to} replaces the approved one.`);
            await refresh();
          }}
        />
      );
    }
    if (panel.kind === "resolve") {
      return (
        <ResolvePanel
          item={item}
          busy={acting}
          onClose={close}
          onResolve={(as) => {
            close();
            void act(
              () => senderCall("resolveUncertain", { id: item.id, as }),
              as === "sent" ? `Marked as sent: the email to ${item.to}.` : `Marked as not sent: the email to ${item.to}. To contact them again, draft a new email.`,
            );
          }}
        />
      );
    }
    return null;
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
        <CampaignSection key={c.id} campaign={c} known={data!.known} busy={acting} onItem={onItem} onCancel={() => onCancel(c)} renderPanel={renderPanel} />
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

function CampaignSection(props: {
  campaign: Campaign;
  known: Known;
  busy: boolean;
  onItem: (item: QueueItemView, a: ItemAction) => void;
  onCancel: () => void;
  renderPanel: (item: QueueItemView) => React.ReactNode;
}) {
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
            const open = props.renderPanel(item);
            return (
              <Fragment key={item.id}>
              <tr>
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
                    .filter((a) => a !== "outcomes")
                    .map((a) => (
                      <button key={a} type="button" disabled={props.busy} aria-label={`${ACTION_LABELS[a]}: email to ${item.to}`} onClick={() => props.onItem(item, a)}>
                        {ACTION_LABELS[a]}
                      </button>
                    ))}
                </td>
              </tr>
              {open && (
                <tr>
                  <td colSpan={6}>{open}</td>
                </tr>
              )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

/**
 * M7 §5: edit a queued email's subject and text (the recipient never
 * changes, C4). Saving re-approves this one email, so it runs the review
 * checks first; the sender checks again.
 */
function EditPanel(props: { item: QueueItemView; firstName: string; onClose: () => void; onSaved: (subject: string, body: string) => Promise<void> }) {
  const { item } = props;
  const [subject, setSubject] = useState(item.subject);
  const [body, setBody] = useState<string | null>(null);
  const [error, setError] = useState<SenderError | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void senderCall("getQueueItem", { id: item.id }).then((r) => (r.ok ? setBody(r.data.body) : setError(r.error)));
  }, [item.id]);

  // The body already holds the signature and opt-out line; checkDraft would add a missing opt-out line, so check it here.
  const flags: EmailFlag[] = body === null ? [] : checkDraft({ subject, text: body, signature: "", contact: { firstName: props.firstName } });
  if (body !== null && body.trim() && !hasOptOutLine(body)) flags.push({ code: "missing_opt_out", severity: "block", message: "The opt-out line is missing.", where: "body" });
  const blocking = flags.filter((f) => f.severity === "block");

  const save = async () => {
    if (body === null || blocking.length) return;
    setSaving(true);
    try {
      const r = await senderCall("editQueued", { id: item.id, subject, body });
      if (r.ok) await props.onSaved(r.data.subject, body);
      else setError(r.error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="notice" role="group" aria-label={`Edit the email to ${item.to}`}>
      <p>
        To: <strong>{item.to}</strong> <span className="muted">(the recipient can't be changed)</span>
      </p>
      <label>
        Subject
        <input type="text" value={subject} onChange={(e) => setSubject(e.target.value)} />
      </label>
      {body === null ? (
        !error && <p aria-busy="true">Loading the email…</p>
      ) : (
        <label>
          Email (with your signature and the opt-out line, as it will be sent)
          <textarea rows={14} value={body} onChange={(e) => setBody(e.target.value)} />
        </label>
      )}
      {flags.length > 0 && (
        <ul className="warnings" aria-label="Checks">
          {flags.map((f) => (
            <li key={f.code + f.message} className={f.severity === "block" ? "error" : "warning"}>
              {f.message}
            </li>
          ))}
        </ul>
      )}
      <p className="muted">Saving counts as approving this email again; it keeps its place in the queue.</p>
      {error && <SenderErrorMessage error={error} />}
      <div className="row">
        <button type="button" className="primary" disabled={saving || body === null || blocking.length > 0} onClick={() => void save()}>
          {saving ? "Saving…" : "Save and approve"}
        </button>
        <button type="button" onClick={props.onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** M7 §6 (C7): check Gmail Sent, then mark sent or not sent. Never "send again". */
function ResolvePanel(props: { item: QueueItemView; busy: boolean; onClose: () => void; onResolve: (as: "sent" | "skipped") => void }) {
  const { item } = props;
  const [found, setFound] = useState<boolean | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<SenderError | null>(null);

  const check = async () => {
    setChecking(true);
    setError(null);
    try {
      const r = await senderCall("checkSent", { id: item.id });
      if (r.ok) setFound(r.data.found);
      else setError(r.error);
    } finally {
      setChecking(false);
    }
  };

  const notSent = () => {
    if (confirm(`Mark the email to ${item.to} as not sent? If it did go out, they may get a second email from a new campaign.`)) props.onResolve("skipped");
  };

  return (
    <div className="notice" role="group" aria-label={`Check the email to ${item.to}`}>
      <p>
        Striker can't tell whether this email went out ({reasonText(item).toLowerCase() || "uncertain"}). It is held and never sent again on its own.
      </p>
      <button type="button" disabled={checking} onClick={() => void check()}>
        {checking ? "Checking Gmail Sent…" : "Check Gmail Sent again"}
      </button>
      {found === true && (
        <p className="status" role="status">
          Found in Gmail Sent: it went out.
        </p>
      )}
      {found === false && (
        <p className="warning" role="status">
          Not found in Gmail Sent. Sent can lag behind, and a message may still have gone out: look in Gmail yourself before marking it not sent.
        </p>
      )}
      {error && <SenderErrorMessage error={error} />}
      <div className="row">
        <button type="button" className={found === true ? "primary" : undefined} disabled={props.busy} onClick={() => props.onResolve("sent")}>
          Mark sent
        </button>
        <button type="button" disabled={props.busy || found === true} onClick={notSent}>
          Mark not sent
        </button>
        <button type="button" onClick={props.onClose}>
          Close
        </button>
      </div>
    </div>
  );
}
