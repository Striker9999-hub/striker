/**
 * Campaign page (M7 design §2–§9): sender status with Pause/Resume, then
 * one section per campaign with its emails, then stats.
 */
import { formatDateTime } from "@/utils/dates";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SenderErrorMessage } from "@/components/SenderErrorMessage";
import { Chip, EmptyState, InfoTip, PageHeader, ProgressBar } from "@/components/ui";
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
  LIVE_REFRESH_MS,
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
  statusTone,
  supportsCampaigns,
  supportsDelete,
  updateBadge,
  updateLocalDraft,
} from "@/utils/campaign";
import { type Draft, loadBatch } from "@/utils/draftStore";
import { loadAllContacts } from "@/utils/contacts";
import { contactPositions, orderItems, type ListOrder } from "@/utils/listOrder";
import { ListOrderSelect } from "@/components/ListOrderSelect";
import { openApp, ROUTES } from "@/utils/appNav";
import { DeleteDialog } from "@/components/DeleteDialog";
import { useConfirm } from "@/components/Dialog";
import { NEEDS_LATEST_SENDER } from "@/components/UpdateBanner";
import { SendingHeading, SendingView, useResumeCheck } from "@/components/HomeCards";
import { SendNowDialog } from "@/components/SendNowDialog";
import { estimateTodayFit, todayFitText } from "@/utils/todayFit";
import {
  type SendNowEstimate,
  type SendNowPosition,
  type SendNowRun,
  SEND_NOW_SENDER_VERSION,
  estimateSendNow,
  isPendingItem,
  isSendingNow,
  loadSendNowRun,
  recipientZone,
  rememberSendNow,
  sendNowLabel,
  sendNowProgress,
  sentNowMessage,
  supportsSendNow,
} from "@/utils/sendNow";
import { type EmailFlag, checkDraft } from "@/utils/emailAssembly";
import { planSendTimes, plannedLabel } from "@/utils/plannedSends";
import { OPT_OUT_OFF, optOutSatisfied } from "@/shared/optout";
import { OPT_OUT_OFF_NOTE } from "@/utils/preferences";
import { loadFirstEmailSignature, loadPreferences } from "@/utils/profileStore";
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

/** The one date format (utils/dates.ts). */
export function formatWhen(iso: string): string {
  return formatDateTime(iso);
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
  const [ask, confirmDialog] = useConfirm();
  const [resumeOk, resumeDialog] = useResumeCheck();
  const [message, setMessage] = useState<string | null>(flash ?? null);
  const [filter, setFilter] = useState<ItemFilter>("all");
  const [panel, setPanel] = useState<Panel>(null);
  const [order, setOrder] = useState<ListOrder>("csv");
  const [deleting, setDeleting] = useState<Campaign | null>(null);
  /** Emails ticked for Send now (1.8.0). */
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [sendingNow, setSendingNow] = useState<{ estimate: SendNowEstimate; now: Date } | null>(null);
  /** The latest Send now run, so "#3 of 9" counts the ones already sent. */
  const [run, setRun] = useState<SendNowRun | null>(null);
  useEffect(() => {
    void loadSendNowRun().then(setRun);
  }, []);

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
        // The list is its own call: sent emails still show as sent when the status can't be read.
        await loadList();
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
  // While a Send now run or a send is under way, check every 15 seconds so each email shows "Sent" soon after it goes.
  const live = !!data?.items.some((i) => isSendingNow(i) || i.status === "sending");
  useVisibleInterval(() => {
    if (!acting) void refresh();
  }, live ? LIVE_REFRESH_MS : REFRESH_MS);
  const progress = data ? sendNowProgress(data.items, run, new Date()) : new Map<string, SendNowPosition>();

  const control = async (action: "pause" | "resume") => {
    if (action === "resume" && !(await resumeOk(status))) return;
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
          onSaved={async (subject, body, optOutLine) => {
            close();
            const prefs = await loadPreferences();
            // Queued emails are first emails: their signature follows "Include links in first emails".
            await updateLocalDraft(item.campaignId, item.id, subject, body, await loadFirstEmailSignature(prefs), optOutLine);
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

  const onCancel = async (c: Campaign) => {
    const n = pendingCount(c);
    const ok = await ask({
      title: `Skip the ${n === 1 ? "email" : `${n} emails`} not sent yet?`,
      body: "Sent emails stay sent. You can restore skipped ones one by one.",
      confirmLabel: n === 1 ? "Skip 1 email" : `Skip ${n} emails`,
      cancelLabel: "Keep sending",
      danger: true,
    });
    if (!ok) return;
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
        if (data) setRun(await rememberSendNow(r.data.marked, data.items));
        setMessage(sentNowMessage(r.data.marked.length, r.data.overCap.length, r.data.notPending.length, r.data.weekendOnly?.length ?? 0));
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

  const planned = useMemo(
    () => (status && data && supportsCampaigns(status) && !status.paused ? planSendTimes(data.items, status, new Date()) : new Map<string, number>()),
    [status, data],
  );
  const fitText = status && data && supportsCampaigns(status) ? todayFitText(estimateTodayFit(data.items, status, new Date()), new Date(), status.sheetTimeZone) : null;
  const grouped = data ? groupCampaigns(data.items) : [];
  const campaigns = only === undefined ? grouped : grouped.filter((c, i) => (only === "latest" ? i === 0 : c.id === only));
  const outcomes = outcomeMap(data?.outcomes ?? []);
  const one = only !== undefined ? campaigns[0] : undefined;
  const Root = only === undefined ? "main" : "div";

  return (
    <Root className="wide">
      {only === undefined && <PageHeader title="All campaigns" hint="Progress, replies and outcomes." />}
      {one && <CampaignCards campaign={one} outcomes={outcomes} />}
      <section className="card" aria-labelledby="campaign-sending-h">
        <SendingHeading status={status} connected id="campaign-sending-h" />
        {status ? (
          <SendingView
            status={status}
            acting={acting}
            onControl={(a) => void control(a)}
            extra={
              fitText && (
                <p className="notice" role="note">
                  {fitText}
                </p>
              )
            }
          />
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

      {status && !supportsCampaigns(status) && <p className="muted">Seeing campaigns here: {NEEDS_LATEST_SENDER.toLowerCase()}</p>}

      {data && campaigns.length === 0 && (
        <EmptyState
          title="No campaigns yet."
          text="Pick contacts, prepare and review the emails, then send."
          action={
            <a className="btn primary" href={`#${ROUTES.current("recipients")}`}>
              Start a campaign
            </a>
          }
        />
      )}
      {campaigns.length > 0 && (
        <div className="hstack between list-tools">
          {one ? (
            <div className="chips" role="group" aria-label="Show">
              {(Object.keys(FILTER_LABELS) as ItemFilter[]).map((f) => (
                <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {FILTER_LABELS[f]}
                </button>
              ))}
            </div>
          ) : (
            <span />
          )}
          <ListOrderSelect value={order} onChange={setOrder} />
        </div>
      )}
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
          onCancel={() => void onCancel(c)}
          notNowLabel={notNowLabel}
          progress={progress}
          planned={planned}
          zoneOf={(item) => recipientZone(item, status ?? null)}
          {...(supportsDelete(status) ? { onDelete: () => setDeleting(c) } : {})}
          {...(supportsSendNow(status) ? { sendNow: { selected, toggle, ask: askSendNow, paused: !!status?.paused } } : status ? { sendNowNeedsUpdate: true } : {})}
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
      {confirmDialog}
      {resumeDialog}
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

/** Up to two actions as buttons; more go in a "⋯" menu (M11 §4.1 item 8). */
function RowActions({ item, busy, onItem }: { item: QueueItemView; busy: boolean; onItem: (item: QueueItemView, a: ItemAction) => void }) {
  const actions = itemActions(item);
  const button = (a: ItemAction) => (
    <button key={a} type="button" className="sm" disabled={busy} aria-label={`${ACTION_LABELS[a]}: email to ${item.to}`} onClick={() => onItem(item, a)}>
      {ACTION_LABELS[a]}
    </button>
  );
  if (actions.length <= 2) return <>{actions.map(button)}</>;
  return (
    <>
      {button(actions[0]!)}
      <MoreMenu label={`More actions: email to ${item.to}`}>{actions.slice(1).map(button)}</MoreMenu>
    </>
  );
}

/**
 * The row's "⋯" menu: a <details> kept in step with state, so it also
 * closes on a click outside, on Escape (focus back on ⋯) and after an
 * action. Opening another row's menu is a click outside this one, so only
 * one stays open.
 */
export function MoreMenu({ label, children }: { label: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setOpen(false);
      ref.current?.querySelector("summary")?.focus();
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <details className="menu" ref={ref} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary aria-label={label}>⋯</summary>
      {/* The action runs first (its own onClick), then the menu closes. */}
      <div className="menu-list" onClick={(e) => (e.target as HTMLElement).closest("button") && setOpen(false)}>
        {children}
      </div>
    </details>
  );
}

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
  /** Where each Send now email stands ("#3 of 9, about 15 min left"). */
  progress: ReadonlyMap<string, SendNowPosition>;
  /** 1.18.0: estimated send time per waiting email, shown in the recipient's time and yours. */
  planned: ReadonlyMap<string, number>;
  zoneOf: (item: QueueItemView) => string;
  /** Present when the sender has Send now (1.8.0). */
  sendNow?: {
    selected: ReadonlySet<string>;
    toggle: (ids: readonly string[], on: boolean) => void;
    ask: (ids: readonly string[]) => void;
    paused: boolean;
  };
  /** Connected, but the sender is older than 1.8.0: Send now shows, disabled, with Update sender (UX redesign §11.3). */
  sendNowNeedsUpdate?: boolean;
  renderPanel: (item: QueueItemView) => React.ReactNode;
}) {
  const { campaign: c, known } = props;
  const headingId = `c-${c.id}`;
  const pending = pendingCount(c);
  const sn = props.sendNow;
  const waiting = c.items.filter(isPendingItem).map((i) => i.id);
  const picked = sn ? waiting.filter((id) => sn.selected.has(id)) : [];
  const cols = sn ? 5 : 4;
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
      <div className="card-head">
        <h2 id={headingId}>Campaign of {formatWhen(c.approvedAt) || c.id}</h2>
        {(pending > 0 || props.onDelete) && (
          <div className="card-action">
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
      </div>
      <p className="muted">
        {progressText(c)}
        {c.next && ` · next at ${formatClock(c.next)}`}
      </p>
      <StatsLine s={stats(c.items, props.outcomes)} />
      {sn && pending > 0 && (
        <div className="hstack" role="group" aria-label="Send now">
          <button type="button" className="accent" disabled={props.busy || sn.paused || picked.length === 0} onClick={() => sn.ask(picked)}>
            {picked.length ? `Send ${picked.length} now` : "Send selected now"}
          </button>
          <button type="button" disabled={props.busy || sn.paused} onClick={() => sn.ask(waiting)}>
            Send all {waiting.length} now
          </button>
          {sn.paused && <span className="muted">Resume sending to use Send now.</span>}
        </div>
      )}
      {!sn && props.sendNowNeedsUpdate && pending > 0 && (
        <div className="hstack" role="group" aria-label="Send now">
          <button type="button" disabled>
            Send all {waiting.length} now
          </button>
          <span className="muted">Needs sender {SEND_NOW_SENDER_VERSION}.</span>
          <button type="button" className="sm" onClick={() => void openApp(ROUTES.settings)}>
            Update sender
          </button>
        </div>
      )}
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
            <th scope="col">Subject</th>
            <th scope="col">Status</th>
            <th scope="col" className="num">
              <span className="visually-hidden">Actions</span>
            </th>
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
                <td className="wrap">
                  {name || item.to}
                  {name && <span className="cell-sub">{item.to}</span>}
                  {k?.company.name && <span className="cell-sub">{k.company.name}</span>}
                </td>
                <td>{item.subject}</td>
                <td>
                  <span className="hstack" style={{ gap: 4 }}>
                    <Chip tone={statusTone(item)}>{props.progress.has(item.id) ? sendNowLabel(props.progress.get(item.id)!) : statusLabel(item)}</Chip>
                    {[...(props.outcomes.get(item.to.trim().toLowerCase()) ?? [])].map((o) => (
                      <Chip key={o} tone={o === "opted_out" || o === "bounced" ? "red" : o === "not_now" ? "gray" : "green"}>
                        {(o === "not_now" && props.notNowLabel(item.to)) || OUTCOME_LABELS[o]}
                      </Chip>
                    ))}
                  </span>
                  {time && <span className="cell-sub">{time.label === "at" ? `at ${formatClock(time.at)}` : formatWhen(time.at)}</span>}
                  {!props.progress.has(item.id) && time?.label !== "at" && props.planned.has(item.id) && (
                    <span className="cell-sub">Planned about {plannedLabel(props.planned.get(item.id)!, props.zoneOf(item))}</span>
                  )}
                  {reasonText(item) && <span className="cell-sub">{reasonText(item)}</span>}
                </td>
                <td className="actions">
                  <RowActions item={item} busy={props.busy} onItem={props.onItem} />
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
function EditPanel(props: { item: QueueItemView; firstName: string; companyNames: string[]; onClose: () => void; onSaved: (subject: string, body: string, optOutLine?: string) => Promise<void> }) {
  const { item } = props;
  const [ask, confirmDialog] = useConfirm();
  const [subject, setSubject] = useState(item.subject);
  const [body, setBody] = useState<string | null>(null);
  const [error, setError] = useState<SenderError | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void senderCall("getQueueItem", { id: item.id }).then((r) => (r.ok ? setBody(r.data.body) : setError(r.error)));
  }, [item.id]);

  // The body already holds the signature and opt-out line; checkDraft would add a missing opt-out line, so check it here.
  // Sender 1.7.0: the email's own opt-out line (the one it was approved with) counts, as do the built-in ones.
  // Sender 1.13.0: removing it is allowed for this one email, after a confirm (a warning, never a block).
  const line = item.optOutLine ?? "";
  const flags: EmailFlag[] =
    body === null ? [] : checkDraft({ subject, text: body, signature: "", contact: { firstName: props.firstName }, companyNames: props.companyNames, ...(line ? { optOutLine: line } : {}) });
  const noLine = body !== null && body.trim() !== "" && !optOutSatisfied(body, line);
  if (noLine) flags.push({ code: "missing_opt_out", severity: "warn", message: `No opt-out line: this email will be sent without one. ${OPT_OUT_OFF_NOTE}`, where: "body" });
  const blocking = flags.filter((f) => f.severity === "block");

  const save = async () => {
    if (body === null || blocking.length) return;
    if (noLine) {
      const ok = await ask({
        title: `Send the email to ${item.to} without an opt-out line?`,
        body: `Only this email changes. ${OPT_OUT_OFF_NOTE}`,
        confirmLabel: "Save without it",
      });
      if (!ok) return;
    }
    setSaving(true);
    try {
      const r = await senderCall("editQueued", { id: item.id, subject, body, ...(noLine ? { optOutLine: OPT_OUT_OFF } : {}) });
      if (r.ok) await props.onSaved(r.data.subject, body, noLine ? OPT_OUT_OFF : item.optOutLine);
      else setError(r.error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="notice" role="group" aria-label={`Edit the email to ${item.to}`}>
      {confirmDialog}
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

  const [ask, confirmDialog] = useConfirm();
  const notSent = async () => {
    const ok = await ask({
      title: `Mark the email to ${item.to} as not sent?`,
      body: "If it did go out, they may get a second email from a new campaign.",
      confirmLabel: "Mark not sent",
      danger: true,
    });
    if (ok) props.onResolve("skipped");
  };

  return (
    <div className="notice" role="group" aria-label={`Check the email to ${item.to}`}>
      {confirmDialog}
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
        <button type="button" disabled={props.busy || found === true} onClick={() => void notSent()}>
          Mark not sent
        </button>
        <button type="button" onClick={props.onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

export function outcomeMessage(to: string, outcome: Outcome, action: "add" | "remove", excluded: string[], skipped: number): string {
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

  const [ask, confirmDialog] = useConfirm();
  const toggle = async (o: Outcome, on: boolean) => {
    if (o === "opted_out" && on) return setOptOut(true);
    if (o === "bounced" && on && !(await ask({ title: `Mark ${item.to} as bounced?`, body: "They're added to your do-not-contact list.", confirmLabel: "Mark bounced", danger: true }))) return;
    props.onChange(o, on ? "add" : "remove");
  };

  return (
    <div className="notice">
      {confirmDialog}
      <fieldset>
        <legend>Outcomes for {item.to}</legend>
        {OUTCOMES.map((o) => (
          <label key={o}>
            <input type="checkbox" checked={current.has(o)} disabled={props.busy} onChange={(e) => void toggle(o, e.target.checked)} /> {OUTCOME_LABELS[o]}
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
        <div className="muted">
          Sent <InfoTip label="Sent">Google accepted the email. It doesn't prove it reached the inbox.</InfoTip>
        </div>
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
  // Only what happened: zeros are left out, and replies (the summary cards show them).
  const parts = STAT_COLUMNS.filter(([k]) => k !== "replied" && s[k] > 0).map(([k, label]) => `${label} ${s[k]} (${percent(s[k], s.sent)})`);
  return parts.length ? <p className="muted">{parts.join(" · ")}</p> : null;
}

function StatsTable({ label, s }: { label: string; s: Stats }) {
  return (
    <table className="grid" aria-label={`Results: ${label}`}>
      <thead>
        <tr>
          <th scope="col" className="num">
            Sent
          </th>
          {STAT_COLUMNS.map(([k, l]) => (
            <th key={k} scope="col" className="num">
              {l}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        <tr>
          <td className="num">{s.sent}</td>
          {STAT_COLUMNS.map(([k]) => (
            <td key={k} className="num">
              {s[k]} <span className="muted">({percent(s[k], s.sent)})</span>
            </td>
          ))}
        </tr>
      </tbody>
    </table>
  );
}
