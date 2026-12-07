/**
 * Campaign page (M7 design §2–§9): sender status with Pause/Resume, then
 * one section per campaign with its emails, then stats.
 */
import { Fragment, useCallback, useEffect, useState } from "react";
import { SenderErrorMessage } from "@/components/SenderErrorMessage";
import { ProgressBar } from "@/components/ui";
import { useVisibleInterval } from "@/hooks/useVisibleInterval";
import { formatClock, statusLine } from "@/shared/statusText";
import { OUTCOMES, type ContactOutcomes, type Outcome, type QueueItemView, type SenderStatus } from "@/shared/types";
import {
  type Campaign,
  type ItemAction,
  OUTCOME_LABELS,
  PAUSE_GUIDANCE,
  type Stats,
  outcomeMap,
  percent,
  stats,
  REFRESH_MS,
  canResume,
  deleteCampaign,
  deletedMessage,
  groupCampaigns,
  itemActions,
  notNowDates,
  itemTime,
  pendingCount,
  progressText,
  reasonText,
  resumeConfirmation,
  senderCall,
  statusLabel,
  supportsCampaigns,
  supportsDelete,
  updateBadge,
  updateLocalDraft,
} from "@/utils/campaign";
import { type Draft, loadBatch } from "@/utils/draftStore";
import { loadAllContacts } from "@/utils/contacts";
import { contactPositions, orderItems, type ListOrder } from "@/utils/listOrder";
import { ListOrderSelect } from "@/components/ListOrderSelect";
import { DeleteDialog } from "@/components/DeleteDialog";
import { SendNowDialog } from "@/components/SendNowDialog";
import { estimateTodayFit, todayFitText } from "@/utils/todayFit";
import { type SendNowEstimate, estimateSendNow, isPendingItem, sentNowMessage, supportsSendNow } from "@/utils/sendNow";
import { type EmailFlag, checkDraft } from "@/utils/emailAssembly";
import { hasOptOutLine } from "@/shared/optout";
import { loadPreferences } from "@/utils/profileStore";
import { loadNotNowDays, notNowText } from "@/utils/notNow";
import type { SenderError } from "@/utils/sender";

/** An open panel under one email's row. */
type Panel = { id: string; kind: "edit" | "resolve" | "outcomes" } | null;

/** What the page knows about each queued email from this browser's batches. */
type Known = Record<string, Pick<Draft, "fields" | "company"> & { position?: number }>;

export interface PageData {
  items: QueueItemView[];
  outcomes: ContactOutcomes[];
  known: Known;
  /** "Not now" cooldown in days (setting). */
  notNowDays: number;
}

export function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
}

async function loadKnown(items: readonly QueueItemView[]): Promise<Known> {
  const known: Known = {};
  const positions = contactPositions(await loadAllContacts());
  for (const id of new Set(items.map((i) => i.campaignId))) {
    const batch = await loadBatch(id);
    for (const d of batch?.drafts ?? []) {
      const position = positions.get(`${d.listId}:${d.contactId}`);
      known[d.id] = { fields: d.fields, company: d.company, ...(position !== undefined ? { position } : {}) };
    }
  }
  return known;
}

/** "Status" order: emails to check first (uncertain, failed), then waiting, then sent, then skipped. */
const QUEUE_RANK: Record<string, number> = { uncertain: 0, failed: 0, sending: 1, scheduled: 1, queued: 1, sent: 2, skipped: 3 };

/** Send & track (M9 §4): one campaign ("latest": the newest), inside the campaign steps. */
export interface CampaignAppProps {
  only?: string;
  /** Shown once above the list (e.g. "Queued 12 emails…"). */
  flash?: string | null;
}

/** Table filters in Send & track. */
export type ItemFilter = "all" | "check" | "replied";
const FILTER_LABELS: Record<ItemFilter, string> = { all: "All", check: "To check", replied: "Replied" };

export function CampaignApp({ only, flash }: CampaignAppProps = {}) {
  const [status, setStatus] = useState<SenderStatus | null>(null);
  const [data, setData] = useState<PageData | null>(null);
  const [error, setError] = useState<SenderError | null>(null);
  const [acting, setActing] = useState(false);
  const [message, setMessage] = useState<string | null>(flash ?? null);
  const [filter, setFilter] = useState<ItemFilter>("all");
  const [panel, setPanel] = useState<Panel>(null);
  const [order, setOrder] = useState<ListOrder>("csv");
  const [deleting, setDeleting] = useState<Campaign | null>(null);
  /** Emails ticked for Send now (1.8.0). */
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [sendingNow, setSendingNow] = useState<{ estimate: SendNowEstimate; now: Date } | null>(null);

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
    setData({ items: r.data.items, outcomes: r.data.outcomes, known: await loadKnown(r.data.items), notNowDays: await loadNotNowDays() });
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
        if (done) setMessage(done);
      } else setError(r.error);
      await refresh();
    } finally {
      setActing(false);
    }
  };

  const onItem = (item: QueueItemView, action: ItemAction) => {
    if (action === "remove") void act(() => senderCall("removeQueued", { id: item.id }), `Removed the email to ${item.to}. You can restore it.`);
    if (action === "restore") void act(() => senderCall("restoreQueued", { id: item.id }), `The email to ${item.to} is queued again.`);
    if (action === "undoSendNow") void act(() => senderCall("undoSendNow", { ids: [item.id] }), `The email to ${item.to} is back on its normal schedule.`);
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
          companyNames={[data?.known[item.id]?.company.name ?? "", data?.known[item.id]?.company.domain ?? ""].filter(Boolean)}
          onClose={close}
          onSaved={async (subject, body) => {
            close();
            const prefs = await loadPreferences();
            await updateLocalDraft(item.campaignId, item.id, subject, body, prefs?.signature ?? "", item.optOutLine);
            setMessage(`Saved. The edited email to ${item.to} replaces the approved one.`);
            await refresh();
          }}
        />
      );
    }
    if (panel.kind === "outcomes") {
      return (
        <OutcomesPanel
          item={item}
          current={outcomes.get(item.to.trim().toLowerCase()) ?? new Set()}
          busy={acting}
          onClose={close}
          onChange={(outcome, action, blockDomain) =>
            void act(async () => {
              const r = await senderCall("recordOutcome", { to: item.to, outcome, action, campaignId: item.campaignId, ...(blockDomain ? { blockDomain } : {}) });
              if (r.ok) setMessage(outcomeMessage(item.to, outcome, action, r.data.excluded, r.data.skipped));
              return r.ok ? { ok: true } : r;
            }, "")
          }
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

  const onDelete = (c: Campaign, forget: boolean) =>
    void act(async () => {
      const r = await deleteCampaign(c.id, forget);
      setDeleting(null);
      if (r.ok) setMessage(deletedMessage(r.data));
      return r.ok ? { ok: true } : r;
    }, "");

  /** Opens the Send now confirmation for these ids (pending ones only). */
  const askSendNow = (ids: readonly string[]) => {
    if (!status || !data) return;
    const now = new Date();
    setSendingNow({ estimate: estimateSendNow(new Set(ids), data.items, status, now), now });
  };
  const onSendNow = (ids: string[]) =>
    void act(async () => {
      const r = await senderCall("sendNow", { ids });
      setSendingNow(null);
      if (r.ok) {
        setSelected(new Set());
        setMessage(sentNowMessage(r.data.marked.length, r.data.overCap.length, r.data.notPending.length));
      }
      return r.ok ? { ok: true } : r;
    }, "");
  const toggle = (ids: readonly string[], on: boolean) =>
    setSelected((before) => {
      const next = new Set(before);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const notNowAt = notNowDates(data?.outcomes ?? []);
  /** The newest approval of any email to an address: a later email ends its "Not now" wait. */
  const latestApproval = (to: string) =>
    (data?.items ?? []).filter((i) => i.to.trim().toLowerCase() === to).reduce((m, i) => (i.approvedAt > m ? i.approvedAt : m), "");
  const notNowLabel = (address: string) => {
    const to = address.trim().toLowerCase();
    const at = notNowAt.get(to);
    return at ? notNowText({ notNowAt: at, latestAt: latestApproval(to) }, data?.notNowDays ?? 90, new Date()) : null;
  };

  const fitText = status && data && supportsCampaigns(status) ? todayFitText(estimateTodayFit(data.items, status, new Date()), new Date(), status.sheetTimeZone) : null;
  const grouped = data ? groupCampaigns(data.items) : [];
  const campaigns = only === undefined ? grouped : grouped.filter((c, i) => (only === "latest" ? i === 0 : c.id === only));
  const outcomes = outcomeMap(data?.outcomes ?? []);
  const one = only !== undefined ? campaigns[0] : undefined;
  const Root = only === undefined ? "main" : "div";

  return (
    <Root className="wide">
      {only === undefined && <h1>Campaigns</h1>}
      {one && <CampaignCards campaign={one} outcomes={outcomes} />}
      {one && (
        <div className="hstack" role="group" aria-label="Show">
          {(Object.keys(FILTER_LABELS) as ItemFilter[]).map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} className={filter === f ? "primary" : undefined} onClick={() => setFilter(f)}>
              {FILTER_LABELS[f]}
            </button>
          ))}
        </div>
      )}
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
            {fitText && (
              <p className="notice" role="note">
                {fitText}
              </p>
            )}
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

      {status && supportsCampaigns(status) && !supportsSendNow(status) && (
        <p className="muted">
          Update your sender to 1.8.0 to {supportsDelete(status) ? "" : "delete campaigns and "}send chosen emails now (Settings → Your sender).
        </p>
      )}
      {status && !supportsCampaigns(status) && (
        <div className="notice" role="note">
          Update your sender to 1.4.0 to see and manage campaigns here (Settings → Your sender). Pause and Resume already work.
        </div>
      )}

      {data && campaigns.length === 0 && <p>No emails queued yet. Approve emails in a campaign's Review step, then queue them in Send &amp; track.</p>}
      {campaigns.length > 0 && <ListOrderSelect value={order} onChange={setOrder} />}
      {campaigns.map((c) => (
        <CampaignSection
          key={c.id}
          campaign={c}
          known={data!.known}
          order={order}
          filter={filter}
          outcomes={outcomes}
          busy={acting}
          onItem={onItem}
          onCancel={() => onCancel(c)}
          notNowLabel={notNowLabel}
          {...(supportsDelete(status) ? { onDelete: () => setDeleting(c) } : {})}
          {...(supportsSendNow(status) ? { sendNow: { selected, toggle, ask: askSendNow, paused: !!status?.paused } } : {})}
          renderPanel={renderPanel}
        />
      ))}
      {data && campaigns.length > 0 && only === undefined && (
        <section aria-labelledby="results-h">
          <h2 id="results-h">Results</h2>
          <StatsTable label="All campaigns" s={stats(data.items, outcomes)} />
          <p className="muted">
            Counted per person who was sent an email. Replies, positive answers and interviews are what you mark: Striker doesn't read your inbox.
            Bounces are found in Gmail's delivery notices.
          </p>
        </section>
      )}
      {sendingNow && (
        <SendNowDialog estimate={sendingNow.estimate} now={sendingNow.now} busy={acting} onConfirm={onSendNow} onClose={() => setSendingNow(null)} />
      )}
      {deleting && (
        <DeleteDialog
          busy={acting}
          offerForget={emailedCount(deleting) > 0}
          details={<DeleteDetails campaign={deleting} />}
          onConfirm={(forget) => onDelete(deleting, forget)}
          onClose={() => setDeleting(null)}
        />
      )}
    </Root>
  );
}

/** Emails of a campaign that went out, or may have. */
const emailedCount = (c: Campaign) => (c.counts.sent ?? 0) + (c.counts.uncertain ?? 0);

function DeleteDetails({ campaign: c }: { campaign: Campaign }) {
  const pending = pendingCount(c);
  const emailed = emailedCount(c);
  return (
    <>
      {pending > 0 && <p>{pending === 1 ? "The email not sent yet is cancelled first." : `The ${pending} emails not sent yet are cancelled first.`}</p>}
      <p>Its emails, drafts and rows in your Sheet are removed.</p>
      {emailed > 0 && (
        <p className="muted">
          Striker keeps a short record of the addresses already emailed (no content), so it won't email them twice. Opt-outs and bounces stay on your
          do-not-contact list. Send records from the last 7 days stay in SendLog for the daily limit and the bounce check.
        </p>
      )}
    </>
  );
}

const ACTION_LABELS: Record<ItemAction, string> = {
  undoSendNow: "Undo Send now",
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
  order: ListOrder;
  filter?: ItemFilter;
  outcomes: Map<string, Set<Outcome>>;
  busy: boolean;
  onItem: (item: QueueItemView, a: ItemAction) => void;
  onCancel: () => void;
  /** Present when the sender can delete campaigns (1.6.0). */
  onDelete?: () => void;
  /** "Not now — can contact again on …" for an address, or null. */
  notNowLabel: (to: string) => string | null;
  /** Present when the sender has Send now (1.8.0). */
  sendNow?: {
    selected: ReadonlySet<string>;
    toggle: (ids: readonly string[], on: boolean) => void;
    ask: (ids: readonly string[]) => void;
    paused: boolean;
  };
  renderPanel: (item: QueueItemView) => React.ReactNode;
}) {
  const { campaign: c, known } = props;
  const headingId = `c-${c.id}`;
  const pending = pendingCount(c);
  const sn = props.sendNow;
  const waiting = c.items.filter(isPendingItem).map((i) => i.id);
  const picked = sn ? waiting.filter((id) => sn.selected.has(id)) : [];
  const cols = sn ? 7 : 6;
  // CSV order by default: each email where its contact is in the imported list; unknown ones keep the Sheet's order, last.
  const shownItems = c.items.filter((i) =>
    props.filter === "check" ? i.status === "uncertain" || i.status === "failed" : props.filter === "replied" ? !!props.outcomes.get(i.to.trim().toLowerCase())?.has("replied") : true,
  );
  const items = orderItems(shownItems, props.order, {
    name: (i) => known[i.id]?.company.name ?? "",
    status: (i) => QUEUE_RANK[i.status] ?? 1,
    position: (i) => known[i.id]?.position ?? Number.MAX_SAFE_INTEGER,
  });
  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId}>Campaign of {formatWhen(c.approvedAt) || c.id}</h2>
      <p>
        {progressText(c)}
        {c.next && ` · next at ${formatClock(c.next)}`}
      </p>
      <StatsLine s={stats(c.items, props.outcomes)} />
      {sn && pending > 0 && (
        <div className="hstack" role="group" aria-label="Send now">
          <button type="button" className="accent" disabled={props.busy || sn.paused || picked.length === 0} onClick={() => sn.ask(picked)}>
            {picked.length ? `Send selected now (${picked.length})` : "Send selected now"}
          </button>
          <button type="button" disabled={props.busy || sn.paused} onClick={() => sn.ask(waiting)}>
            Send all now
          </button>
          {sn.paused && <span className="muted">Resume sending to use Send now.</span>}
        </div>
      )}
      {(pending > 0 || props.onDelete) && (
        <div className="hstack">
          {pending > 0 && (
            <button type="button" disabled={props.busy} onClick={props.onCancel}>
              Cancel campaign
            </button>
          )}
          {props.onDelete && (
            <button type="button" className="danger" disabled={props.busy || c.items.some((i) => i.status === "sending")} onClick={props.onDelete}>
              Delete campaign
            </button>
          )}
        </div>
      )}
      <p className="muted">Sent means Google accepted the email, not that it reached the inbox.</p>
      <table className="grid">
        <thead>
          <tr>
            {sn && (
              <th scope="col">
                {waiting.length > 0 && (
                  <input
                    type="checkbox"
                    aria-label="Select all emails not sent yet"
                    checked={picked.length === waiting.length}
                    disabled={props.busy}
                    onChange={(e) => sn.toggle(waiting, e.target.checked)}
                  />
                )}
              </th>
            )}
            <th scope="col">Recipient</th>
            <th scope="col">Company</th>
            <th scope="col">Subject</th>
            <th scope="col">Status</th>
            <th scope="col">Reason</th>
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const k = known[item.id];
            const name = k ? [k.fields.firstName, k.fields.lastName].filter(Boolean).join(" ") : "";
            const time = itemTime(item);
            const open = props.renderPanel(item);
            return (
              <Fragment key={item.id}>
              <tr>
                {sn && (
                  <td>
                    {isPendingItem(item) && (
                      <input
                        type="checkbox"
                        aria-label={`Select the email to ${item.to}`}
                        checked={sn.selected.has(item.id)}
                        disabled={props.busy}
                        onChange={(e) => sn.toggle([item.id], e.target.checked)}
                      />
                    )}
                  </td>
                )}
                <td>
                  {name && <div>{name}</div>}
                  <span className="muted">{item.to}</span>
                </td>
                <td>{k?.company.name ?? ""}</td>
                <td>{item.subject}</td>
                <td>
                  {statusLabel(item)}
                  {time && <span className="muted"> {time.label === "at" ? `at ${formatClock(time.at)}` : formatWhen(time.at)}</span>}
                  {[...(props.outcomes.get(item.to.trim().toLowerCase()) ?? [])].map((o) => (
                    <span key={o} className="tag">
                      {(o === "not_now" && props.notNowLabel(item.to)) || OUTCOME_LABELS[o]}
                    </span>
                  ))}
                </td>
                <td>{reasonText(item)}</td>
                <td>
                  {itemActions(item).map((a) => (
                      <button key={a} type="button" disabled={props.busy} aria-label={`${ACTION_LABELS[a]}: email to ${item.to}`} onClick={() => props.onItem(item, a)}>
                        {ACTION_LABELS[a]}
                      </button>
                    ))}
                </td>
              </tr>
              {open && (
                <tr>
                  <td colSpan={cols}>{open}</td>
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
function EditPanel(props: { item: QueueItemView; firstName: string; companyNames: string[]; onClose: () => void; onSaved: (subject: string, body: string) => Promise<void> }) {
  const { item } = props;
  const [subject, setSubject] = useState(item.subject);
  const [body, setBody] = useState<string | null>(null);
  const [error, setError] = useState<SenderError | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void senderCall("getQueueItem", { id: item.id }).then((r) => (r.ok ? setBody(r.data.body) : setError(r.error)));
  }, [item.id]);

  // The body already holds the signature and opt-out line; checkDraft would add a missing opt-out line, so check it here.
  // Sender 1.7.0: the email's own opt-out line (the one it was approved with) counts, as do the built-in ones.
  const line = item.optOutLine ?? "";
  const flags: EmailFlag[] =
    body === null ? [] : checkDraft({ subject, text: body, signature: "", contact: { firstName: props.firstName }, companyNames: props.companyNames, ...(line ? { optOutLine: line } : {}) });
  if (body !== null && body.trim() && !hasOptOutLine(body, line)) flags.push({ code: "missing_opt_out", severity: "block", message: "The opt-out line is missing.", where: "body" });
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

function outcomeMessage(to: string, outcome: Outcome, action: "add" | "remove", excluded: string[], skipped: number): string {
  const label = OUTCOME_LABELS[outcome];
  if (action === "remove") return outcome === "opted_out" ? `Unmarked Opted out for ${to}. They stay on your do-not-contact list; remove them from the Sheet's Exclusions tab if that was a mistake.` : `Unmarked ${label} for ${to}.`;
  let text = `Marked ${label} for ${to}.`;
  if (excluded.length) text += ` Added to your do-not-contact list: ${excluded.join(", ")}.`;
  if (skipped) text += ` ${skipped === 1 ? "1 waiting email was" : `${skipped} waiting emails were`} skipped.`;
  return text;
}

/**
 * M7 §7: outcomes for one person (C8: Interview ⇒ Positive ⇒ Replied).
 * Opting out confirms first and offers the whole domain, off by default (C11).
 */
function OutcomesPanel(props: {
  item: QueueItemView;
  current: Set<Outcome>;
  busy: boolean;
  onClose: () => void;
  onChange: (outcome: Outcome, action: "add" | "remove", blockDomain?: boolean) => void;
}) {
  const { item, current } = props;
  const [optOut, setOptOut] = useState(false);
  const [blockDomain, setBlockDomain] = useState(false);
  const domain = item.to.slice(item.to.lastIndexOf("@"));

  const toggle = (o: Outcome, on: boolean) => {
    if (o === "opted_out" && on) return setOptOut(true);
    if (o === "bounced" && on && !confirm(`Mark ${item.to} as bounced? They're added to your do-not-contact list.`)) return;
    props.onChange(o, on ? "add" : "remove");
  };

  return (
    <div className="notice">
      <fieldset>
        <legend>Outcomes for {item.to}</legend>
        {OUTCOMES.map((o) => (
          <label key={o}>
            <input type="checkbox" checked={current.has(o)} disabled={props.busy} onChange={(e) => toggle(o, e.target.checked)} /> {OUTCOME_LABELS[o]}
          </label>
        ))}
      </fieldset>
      <p className="muted">Interview also marks Positive and Replied; Positive and Not now also mark Replied.</p>
      <p className="muted">
        Not now stops follow-ups but doesn't add them to your do-not-contact list: you can email them again after the cooldown in Settings. Opted out
        is permanent.
      </p>
      {optOut && (
        <div role="alertdialog" aria-label="Confirm opt-out">
          <p>
            Opting out adds {item.to} to your do-not-contact list and skips any email still waiting for them, in every campaign. Unmarking it later
            keeps them on the list.
          </p>
          <label>
            <input type="checkbox" checked={blockDomain} onChange={(e) => setBlockDomain(e.target.checked)} /> Also block everyone at {domain}
          </label>
          <div className="row">
            <button
              type="button"
              className="primary"
              onClick={() => {
                setOptOut(false);
                props.onChange("opted_out", "add", blockDomain);
              }}
            >
              Confirm opt-out
            </button>
            <button type="button" onClick={() => setOptOut(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      <button type="button" onClick={props.onClose}>
        Close
      </button>
    </div>
  );
}

const STAT_COLUMNS: [keyof Stats, string][] = [
  ["replied", "Replies"],
  ["positive", "Positive"],
  ["interview", "Interviews"],
  ["not_now", "Not now"],
  ["opted_out", "Opt-outs"],
  ["bounced", "Bounces"],
];

/** Send & track summary (M9 §4): sent of total with the next time, replies, emails to check. */
function CampaignCards({ campaign: c, outcomes }: { campaign: Campaign; outcomes: Map<string, Set<Outcome>> }) {
  const s = stats(c.items, outcomes);
  const n = (k: string) => c.counts[k] ?? 0;
  const check = n("uncertain") + n("failed");
  return (
    <div className="grid cols-3" aria-label="Campaign summary">
      <div className="card">
        <div className="muted">Sent</div>
        <div className="big">
          {n("sent")} <small>of {c.items.length}</small>
        </div>
        <ProgressBar value={n("sent")} max={c.items.length} label="Sent" />
        <div className="muted">{c.next ? `Next at ${formatClock(c.next)}` : pendingCount(c) > 0 ? "Waiting for the send window" : "Nothing waiting"}</div>
      </div>
      <div className="card">
        <div className="muted">Replies</div>
        <div className="big">
          {s.replied} <small>{percent(s.replied, s.sent)}</small>
        </div>
        <div className="muted">What you marked</div>
      </div>
      <div className="card">
        <div className="muted">To check</div>
        <div className="big">{check}</div>
        <div className="muted">{check ? "Uncertain or failed" : "All clear"}</div>
      </div>
    </div>
  );
}

function StatsLine({ s }: { s: Stats }) {
  if (s.sent === 0) return null;
  return <p className="muted">{STAT_COLUMNS.map(([k, label]) => `${label} ${s[k]} (${percent(s[k], s.sent)})`).join(" · ")}</p>;
}

function StatsTable({ label, s }: { label: string; s: Stats }) {
  return (
    <table className="grid" aria-label={`Results: ${label}`}>
      <thead>
        <tr>
          <th scope="col">Sent</th>
          {STAT_COLUMNS.map(([k, l]) => (
            <th key={k} scope="col">
              {l}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>{s.sent}</td>
          {STAT_COLUMNS.map(([k]) => (
            <td key={k}>
              {s[k]} <span className="muted">({percent(s[k], s.sent)})</span>
            </td>
          ))}
        </tr>
      </tbody>
    </table>
  );
}
