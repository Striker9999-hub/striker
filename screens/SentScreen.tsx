/**
 * The pages behind Home's numbers (UI polish §4): every sent email, and the
 * people who replied. Home shows the numbers; these pages hold the actions
 * (filter, search, open the exact email, mark an outcome, a short note).
 */
import { useEffect, useState } from "react";
import { useConfirm } from "@/components/Dialog";
import { SenderErrorMessage } from "@/components/SenderErrorMessage";
import { Chip, EmptyState, PageHeader } from "@/components/ui";
import { useSenderConnection } from "@/hooks/useSenderConnection";
import type { ContactOutcomes, Outcome, QueueItemView } from "@/shared/types";
import { ROUTES } from "@/utils/appNav";
import { groupCampaigns, OUTCOME_LABELS, outcomeMap, senderCall, supportsCampaigns } from "@/utils/campaign";
import { loadContactNotes, NOTE_MAX, saveContactNote, type ContactNotes } from "@/utils/contactNotes";
import { formatDate, formatDateTime } from "@/utils/dates";
import type { SenderError } from "@/utils/sender";
import { formatWhen, outcomeMessage } from "@/entrypoints/campaign/CampaignApp";

export type DateRange = "any" | "today" | "7d" | "30d";
export const DATE_RANGES: [DateRange, string][] = [
  ["any", "Any time"],
  ["today", "Today"],
  ["7d", "Last 7 days"],
  ["30d", "Last 30 days"],
];

const SENT_MARKS: Outcome[] = ["replied", "bounced", "not_now", "opted_out"];
const REPLY_MARKS: Outcome[] = ["interview", "positive", "not_now", "opted_out"];
const REPLIED: Outcome[] = ["replied", "positive", "interview", "not_now"];

const norm = (to: string) => to.trim().toLowerCase();

/** Sent emails, newest first, narrowed by campaign, date range and a search over address and subject. */
export function filterSent(
  items: readonly QueueItemView[],
  f: { campaign: string; range: DateRange; query: string },
  now: Date = new Date(),
): QueueItemView[] {
  const day = 24 * 60 * 60 * 1000;
  const since =
    f.range === "today"
      ? new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
      : f.range === "7d"
        ? now.getTime() - 7 * day
        : f.range === "30d"
          ? now.getTime() - 30 * day
          : -Infinity;
  const q = f.query.trim().toLowerCase();
  return items
    .filter((i) => i.status === "sent")
    .filter((i) => !f.campaign || i.campaignId === f.campaign)
    .filter((i) => since === -Infinity || (Date.parse(i.sentAt) || 0) >= since)
    .filter((i) => !q || i.to.toLowerCase().includes(q) || i.subject.toLowerCase().includes(q))
    .sort((a, b) => (a.sentAt < b.sentAt ? 1 : a.sentAt > b.sentAt ? -1 : 0));
}

/** One row per person marked as replied (any reply outcome): their latest sent email. */
export function repliedContacts(items: readonly QueueItemView[], outcomes: Map<string, Set<Outcome>>): QueueItemView[] {
  const latest = new Map<string, QueueItemView>();
  for (const i of items) {
    if (i.status !== "sent") continue;
    const marks = outcomes.get(norm(i.to));
    if (!marks || !REPLIED.some((o) => marks.has(o))) continue;
    const prev = latest.get(norm(i.to));
    if (!prev || i.sentAt > prev.sentAt) latest.set(norm(i.to), i);
  }
  return [...latest.values()].sort((a, b) => (a.sentAt < b.sentAt ? 1 : -1));
}

/** The queue with outcomes that change as you mark them. */
function useSentData() {
  const conn = useSenderConnection();
  const status = conn.status ?? null;
  const can = supportsCampaigns(status);
  const [items, setItems] = useState<QueueItemView[] | null>(null);
  const [outcomes, setOutcomes] = useState<ContactOutcomes[]>([]);
  const [error, setError] = useState<SenderError | null>(null);
  useEffect(() => {
    if (!can) return;
    void senderCall("listQueue").then((r) => {
      if (r.ok) {
        setItems(r.data.items);
        setOutcomes(r.data.outcomes);
      } else setError(r.error);
    });
  }, [can]);
  const replace = (o: ContactOutcomes) => setOutcomes((list) => [...list.filter((x) => norm(x.to) !== norm(o.to)), o]);
  return { conn, status, can, items, outcomes, error, replace };
}

function NotReady({ conn, can, error }: { conn: ReturnType<typeof useSenderConnection>; can: boolean; error: SenderError | null }) {
  if (error) return <SenderErrorMessage error={error} />;
  if (conn.sender === null) return <p className="muted">Connect your sender in Settings to see your sent emails.</p>;
  if (conn.status && !can) return <p className="muted">This page needs a newer sender. Update it in Settings.</p>;
  if (conn.error) return <SenderErrorMessage error={conn.error} />;
  return <p aria-busy="true">Loading…</p>;
}

/** Toggle buttons for outcomes; Bounced and Opted out confirm first. */
function OutcomeButtons(props: { item: QueueItemView; marks: Outcome[]; current: Set<Outcome>; onDone: (o: ContactOutcomes, message: string) => void }) {
  const { item } = props;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SenderError | null>(null);
  const [ask, dialog] = useConfirm();
  const toggle = async (o: Outcome) => {
    const on = !props.current.has(o);
    if (on && o === "bounced" && !(await ask({ title: `Mark ${item.to} as bounced?`, body: "They're added to your do-not-contact list.", confirmLabel: "Mark bounced", danger: true }))) return;
    if (
      on &&
      o === "opted_out" &&
      !(await ask({
        title: `Opt out ${item.to}?`,
        body: "They're added to your do-not-contact list and any email still waiting for them is skipped, in every campaign. This is permanent.",
        confirmLabel: "Opt out",
        danger: true,
      }))
    )
      return;
    setBusy(true);
    setError(null);
    try {
      const action = on ? "add" : "remove";
      const r = await senderCall("recordOutcome", { to: item.to, outcome: o, action, campaignId: item.campaignId });
      if (r.ok) props.onDone(r.data.outcomes, outcomeMessage(item.to, o, action, r.data.excluded, r.data.skipped));
      else setError(r.error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="row mark-row" role="group" aria-label={`Mark ${item.to}`}>
      {props.marks.map((o) => (
        <button key={o} type="button" className="small" aria-pressed={props.current.has(o)} disabled={busy} onClick={() => void toggle(o)}>
          {props.current.has(o) ? "✓ " : ""}
          {OUTCOME_LABELS[o]}
        </button>
      ))}
      {error && <SenderErrorMessage error={error} />}
      {dialog}
    </div>
  );
}

/** The exact email as it was sent, read from the sender. */
function SentEmail({ item }: { item: QueueItemView }) {
  const [body, setBody] = useState<string | null>(null);
  const [error, setError] = useState<SenderError | null>(null);
  useEffect(() => {
    void senderCall("getQueueItem", { id: item.id }).then((r) => (r.ok ? setBody(r.data.body) : setError(r.error)));
  }, [item.id]);
  return (
    <div className="sent-email" role="region" aria-label={`Email to ${item.to}`}>
      <p>
        <strong>{item.subject}</strong>
        <br />
        <span className="muted">
          To {item.to} · sent {formatDateTime(item.sentAt)}
        </span>
      </p>
      {error ? <SenderErrorMessage error={error} /> : body === null ? <p aria-busy="true">Loading the email…</p> : <div className="email-body">{body}</div>}
      <a href={`#${ROUTES.campaign(item.campaignId, "send")}`}>Open its campaign</a>
    </div>
  );
}

function OutcomeChips({ current }: { current: Set<Outcome> }) {
  return (
    <>
      {[...current].map((o) => (
        <Chip key={o} tone={o === "bounced" || o === "opted_out" ? "red" : o === "not_now" ? "yellow" : "green"}>
          {OUTCOME_LABELS[o]}
        </Chip>
      ))}
    </>
  );
}

export function SentScreen({ now }: { now?: Date } = {}) {
  const { conn, can, items, outcomes, error, replace } = useSentData();
  const [campaign, setCampaign] = useState("");
  const [range, setRange] = useState<DateRange>("any");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const map = outcomeMap(outcomes);
  const campaigns = items ? groupCampaigns(items.filter((i) => i.status === "sent")) : [];
  const shown = items ? filterSent(items, { campaign, range, query }, now) : [];
  const total = items ? items.filter((i) => i.status === "sent").length : 0;

  return (
    <main>
      <PageHeader title="Sent" hint="Every email that went out. Open one to see it as sent, or mark what happened." />
      {!items ? (
        <NotReady conn={conn} can={can} error={error} />
      ) : total === 0 ? (
        <EmptyState title="Nothing sent yet" text="Emails show up here once your sender sends them." />
      ) : (
        <>
          <div className="filters" role="search">
            <label>
              Campaign
              <select value={campaign} onChange={(e) => setCampaign(e.target.value)}>
                <option value="">All campaigns</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    Campaign of {formatWhen(c.approvedAt) || c.id}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Sent
              <select value={range} onChange={(e) => setRange(e.target.value as DateRange)}>
                {DATE_RANGES.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label className="grow">
              Search
              <input type="search" value={query} placeholder="Address or subject" onChange={(e) => setQuery(e.target.value)} />
            </label>
          </div>
          <p className="muted" role="status">
            {shown.length === total ? `${total} sent` : `${shown.length} of ${total} sent`}
          </p>
          {message && (
            <p className="notice" role="status">
              {message}
            </p>
          )}
          {shown.length === 0 ? (
            <p className="muted">No sent emails match. Try another campaign, date or search.</p>
          ) : (
            <ul className="rows sent-list" aria-label="Sent emails">
              {shown.map((i) => {
                const current = map.get(norm(i.to)) ?? new Set<Outcome>();
                return (
                  <li key={i.id} className="sent-row">
                    <div className="sent-head">
                      <button type="button" className="row-name" aria-expanded={open === i.id} onClick={() => setOpen(open === i.id ? null : i.id)}>
                        <strong>{i.to}</strong>
                        <span className="cell-sub">{i.subject}</span>
                      </button>
                      <span className="muted num">{formatDate(i.sentAt)}</span>
                      <OutcomeChips current={current} />
                    </div>
                    <OutcomeButtons
                      item={i}
                      marks={SENT_MARKS}
                      current={current}
                      onDone={(o, m) => {
                        replace(o);
                        setMessage(m);
                      }}
                    />
                    {open === i.id && <SentEmail item={i} />}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </main>
  );
}

function NoteField({ to, note, onSaved }: { to: string; note: string; onSaved: (n: ContactNotes) => void }) {
  const [text, setText] = useState(note);
  const [saved, setSaved] = useState(false);
  useEffect(() => setText(note), [note]);
  const save = async () => {
    if (text.trim() === note.trim()) return;
    onSaved(await saveContactNote(to, text));
    setSaved(true);
  };
  return (
    <label className="note-field">
      Note
      <input
        type="text"
        value={text}
        maxLength={NOTE_MAX}
        placeholder="e.g. Call on Tuesday with Anna"
        onChange={(e) => {
          setText(e.target.value);
          setSaved(false);
        }}
        onBlur={() => void save()}
        onKeyDown={(e) => e.key === "Enter" && void save()}
      />
      {saved && <span className="muted"> Saved.</span>}
    </label>
  );
}

export function RepliesScreen() {
  const { conn, can, items, outcomes, error, replace } = useSentData();
  const [notes, setNotes] = useState<ContactNotes>({});
  const [message, setMessage] = useState("");
  useEffect(() => {
    void loadContactNotes().then(setNotes);
  }, []);
  const map = outcomeMap(outcomes);
  const people = items ? repliedContacts(items, map) : [];

  return (
    <main>
      <PageHeader title="Replies" hint="People you marked as replied. Record how it went and keep a short note." />
      {!items ? (
        <NotReady conn={conn} can={can} error={error} />
      ) : people.length === 0 ? (
        <EmptyState
          title="No replies marked yet"
          text="When someone answers, mark Replied on the Sent page. Striker doesn't read your inbox."
          action={
            <a className="btn" href={`#${ROUTES.sent}`}>
              Open Sent
            </a>
          }
        />
      ) : (
        <>
          {message && (
            <p className="notice" role="status">
              {message}
            </p>
          )}
          <ul className="rows sent-list" aria-label="Replies">
            {people.map((i) => {
              const current = map.get(norm(i.to)) ?? new Set<Outcome>();
              return (
                <li key={i.to} className="sent-row">
                  <div className="sent-head">
                    <span className="row-main">
                      <strong>{i.to}</strong>
                      <span className="cell-sub">{i.subject}</span>
                    </span>
                    <span className="muted num">{formatDate(i.sentAt)}</span>
                    <OutcomeChips current={current} />
                  </div>
                  <OutcomeButtons
                    item={i}
                    marks={REPLY_MARKS}
                    current={current}
                    onDone={(o, m) => {
                      replace(o);
                      setMessage(m);
                    }}
                  />
                  <NoteField to={i.to} note={notes[norm(i.to)]?.text ?? ""} onSaved={setNotes} />
                </li>
              );
            })}
          </ul>
        </>
      )}
    </main>
  );
}
