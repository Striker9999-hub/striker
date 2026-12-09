/**
 * Campaign step 3 (M9 §4, U5, U6): one email at a time. Approve, Edit or
 * Skip, with keyboard shortcuts (A, E, S, ← →). A Must fix blocks approving;
 * "Approve all remaining" approves only emails without one. Approvals are
 * kept on the drafts; queueing happens at the start of Send & track.
 */
import { Avatar } from "@/components/Avatar";
import { useCallback, useEffect, useRef, useState } from "react";
import { dialogOpen, useConfirm } from "@/components/Dialog";
import { Chip, EmptyState, Icon, StepFooter, type ChipTone } from "@/components/ui";
import { InboxReview } from "./InboxReview";
import { ROUTES } from "@/utils/appNav";
import { loadAllContacts } from "@/utils/contacts";
import { batchFlags } from "@/utils/draftChecks";
import { runDrafting } from "@/utils/draftRun";
import {
  approveDraft,
  approveMany,
  isApproved,
  loadCurrentBatch,
  skipDraft,
  unapproveDraft,
  updateBatchDraft,
  useHelloMany,
  type Draft,
  type DraftBatch,
} from "@/utils/draftStore";
import type { EmailFlag } from "@/utils/emailAssembly";
import { contactPositions } from "@/utils/listOrder";
import { loadConfirmedProfile, loadFirstEmailSignature, loadPreferences, loadReadiness, loadTemplate } from "@/utils/profileStore";
import { loadGeminiKey } from "@/utils/settings";
import type { EmailTemplate } from "@/utils/template";
import { emptyReviewReasons } from "@/utils/reviewSummary";
import { plural } from "./campaignData";
import { DEFAULT_OPT_OUT_LINE } from "@/shared/optout";

interface Data {
  batch: DraftBatch | null;
  sender: string;
  signature: string;
  optOutLine: string;
  knownTerms: string[];
  template: EmailTemplate | null;
  canAi: boolean;
  key: string;
  positions: Map<string, number>;
}

async function load(): Promise<Data> {
  const [batch, prefs, profile, template, key, readiness, all] = await Promise.all([loadCurrentBatch(), loadPreferences(), loadConfirmedProfile(), loadTemplate(), loadGeminiKey(), loadReadiness(), loadAllContacts()]);
  return {
    batch,
    sender: prefs?.yourName ?? "You",
    signature: await loadFirstEmailSignature(prefs),
    optOutLine: prefs?.optOutLine ?? DEFAULT_OPT_OUT_LINE,
    knownTerms: (profile?.skills ?? []).map((k) => k.name),
    template,
    key,
    canAi: !!key && readiness.ready,
    positions: contactPositions(all),
  };
}

const nameOf = (d: Draft) => [d.fields.firstName, d.fields.lastName].filter(Boolean).join(" ") || d.email;
const blocks = (flags: EmailFlag[] | undefined) => !!flags?.some((f) => f.severity === "block");

export function reviewState(d: Draft, flags: EmailFlag[] | undefined): [ChipTone, string] {
  if (d.state === "queued") return ["blue", "Queued"];
  if (isApproved(d)) return ["green", "Approved"];
  if (d.state === "drafted") return blocks(flags) ? ["red", "Must fix"] : ["yellow", "To review"];
  if (d.state === "skipped") return ["gray", "Skipped"];
  if (d.state === "research_later") return ["gray", "Later"];
  return ["gray", "Not drafted"];
}

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

export function ReviewStep() {
  const [data, setData] = useState<Data | null>(null);
  const [at, setAt] = useState<string | null>(null);
  const [editSignal, setEditSignal] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [ask, confirmDialog] = useConfirm();

  useEffect(() => {
    void load().then(setData);
  }, []);

  const batch = data?.batch ?? null;
  const posOf = (d: Draft) => data?.positions.get(`${d.listId}:${d.contactId}`) ?? Number.MAX_SAFE_INTEGER;
  const drafts = batch ? [...batch.drafts].sort((a, b) => posOf(a) - posOf(b)) : [];
  const flags = batch && data ? batchFlags(batch, data.signature, data.knownTerms, data.optOutLine) : new Map<string, EmailFlag[]>();
  const toReview = (d: Draft) => d.state === "drafted" && !isApproved(d);
  const firstOpen = drafts.find(toReview) ?? drafts[0];
  const current = drafts.find((d) => d.id === at) ?? firstOpen;
  const index = current ? drafts.indexOf(current) : -1;

  const setBatch = (b: DraftBatch) => setData((x) => (x ? { ...x, batch: b } : x));
  /** The next email still to review after this one (wrapping), else stay. */
  const nextOpen = useCallback(
    (from: Draft, list: Draft[]) => {
      const i = list.findIndex((d) => d.id === from.id);
      const after = [...list.slice(i + 1), ...list.slice(0, i)].find((d) => d.state === "drafted" && !isApproved(d));
      return after?.id ?? from.id;
    },
    [],
  );

  const change = async (d: Draft, f: (x: Draft) => Draft, advance: boolean) => {
    if (!batch) return;
    const b = await updateBatchDraft(batch.id, d.id, f);
    if (!b) return;
    setBatch(b);
    if (advance) setAt(nextOpen(d, [...b.drafts].sort((x, y) => posOf(x) - posOf(y))));
  };

  const approve = (d: Draft) => {
    if (d.state !== "drafted" || blocks(flags.get(d.id)) || isApproved(d)) return;
    void change(d, approveDraft, true);
  };
  const skip = (d: Draft) => {
    if (d.state === "queued" || d.state === "skipped" || d.state === "research_later") return;
    void change(d, skipDraft, true);
  };
  const move = (step: number) => {
    if (index < 0 || drafts.length === 0) return;
    setAt(drafts[(index + step + drafts.length) % drafts.length]!.id);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!current || busy || dialogOpen() || e.altKey || e.ctrlKey || e.metaKey || typing(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === "a") approve(current);
      else if (k === "e" && current.state === "drafted") setEditSignal((n) => n + 1);
      else if (k === "s") skip(current);
      else if (e.key === "ArrowRight") move(1);
      else if (e.key === "ArrowLeft") move(-1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!data) return <p aria-busy="true">Loading…</p>;
  if (!batch || drafts.length === 0) {
    return <EmptyState title="Nothing to review yet." text="Write the campaign's emails first." action={<a className="btn primary" href={`#${ROUTES.current("write")}`}>Go to Write</a>} />;
  }

  const approved = drafts.filter(isApproved).length;
  const remaining = drafts.filter((d) => toReview(d) && !blocks(flags.get(d.id)));
  const mustFix = drafts.filter((d) => toReview(d) && blocks(flags.get(d.id))).length;
  const reviewable = drafts.filter((d) => d.state === "drafted").length;
  const undrafted = drafts.filter((d) => ["pending", "failed", "needs_template"].includes(d.state)).length;

  const approveAll = async () => {
    const n = remaining.length;
    const ok = await ask({
      title: `Approve ${plural(n, "email")}?`,
      body: mustFix ? `${plural(mustFix, "email")} with a Must fix stay${mustFix === 1 ? "s" : ""} for you.` : undefined,
      confirmLabel: `Approve ${plural(n, "email")}`,
    });
    if (!ok) return;
    void approveMany(
      batch.id,
      remaining.map((d) => d.id),
    ).then((b) => {
      if (b) setBatch(b);
      setMessage(`${plural(n, "email")} approved.`);
    });
  };

  const regenerate = (id: string) => {
    setBusy(true);
    void runDrafting(data.key, batch.id, { onlyIds: [id], onSaved: setBatch }).finally(() => setBusy(false));
  };

  const cur = current!;
  const curFlags = flags.get(cur.id) ?? [];
  return (
    <>
      {confirmDialog}
      <p className="muted" aria-live="polite">
        {reviewable === 0 ? "Nothing to approve yet" : `${approved} of ${reviewable} approved`}
        {mustFix ? ` · ${mustFix} must fix` : ""}
        {undrafted ? ` · ${undrafted} not written` : ""}
      </p>
      {message && (
        <p role="status" className="status">
          {message}
        </p>
      )}
      <ReadyFallbacks drafts={drafts} />
        {reviewable === 0 ? (
          <div className="notice" role="note" aria-label="Why there is nothing to approve">
            <p>
              <strong>No email is ready to approve yet.</strong> Here is why, and how to fix it:
            </p>
            <ul>
              {emptyReviewReasons(drafts).map((r) => (
                <li key={r.why}>
                  {r.why} {r.fix}{" "}
                  {r.action === "hello_all" && data.template && (
                    <button
                      type="button"
                      onClick={() =>
                        void useHelloMany(
                          batch.id,
                          drafts.filter((d) => d.state === "skipped" && d.missing === "first_name").map((d) => d.id),
                          data.template,
                        ).then((b) => {
                          if (b) setBatch(b);
                          setMessage(`${plural(r.count, "email")} now start with “Hello,”.`);
                        })
                      }
                    >
                      Use “Hello,” for all {r.count}
                    </button>
                  )}
                  {(r.action === "write" || r.action === "prepare") && (
                    <a className="btn" href={`#${ROUTES.current("write")}`}>
                      Go to Write
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      <div className="review-layout">
        <nav className="review-rail" aria-label="Recipients">
          <ul className="review-list">
            {drafts.map((d) => {
              const [tone, text] = reviewState(d, flags.get(d.id));
              return (
                <li key={d.id}>
                  <button type="button" aria-current={d.id === cur.id ? "true" : undefined} onClick={() => setAt(d.id)}>
                    <Avatar name={d.company.name || nameOf(d)} />
                    <span style={{ flex: 1, minWidth: 0 }}>
                      {nameOf(d)}
                      <small>{d.company.name}</small>
                    </span>
                    <Chip tone={tone}>{text}</Chip>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
        <div ref={panel}>
          <InboxReview
            key={`${cur.id}-${cur.subject}-${cur.text.length}`}
            batchId={batch.id}
            draft={cur}
            flags={curFlags}
            signature={data.signature}
            optOutLine={data.optOutLine}
            template={data.template}
            disabled={busy}
            canRegenerate={data.canAi}
            approved={isApproved(cur)}
            index={index}
            total={drafts.length}
            onBatch={setBatch}
            onRegenerate={regenerate}
            onApprove={() => approve(cur)}
            onUnapprove={() => void change(cur, unapproveDraft, false)}
            onSkip={() => skip(cur)}
            onMove={move}
            editSignal={editSignal}
            details={
              <>
                {remaining.length > 0 && (
                  <button type="button" onClick={() => void approveAll()}>
                    <Icon name="check" /> Approve all {remaining.length} remaining
                  </button>
                )}
                <p className="muted small">
                  Keys: <span className="kbd">A</span> approve · <span className="kbd">E</span> edit · <span className="kbd">S</span> skip · <span className="kbd">←</span> <span className="kbd">→</span> previous and next
                </p>
              </>
            }
          />
        </div>
      </div>
      <StepFooter
        back={{ href: `#${ROUTES.current("write")}` }}
        next={{
          label: approved > 0 ? `Next: Send ${plural(approved, "email")}` : "Next: Send",
          href: `#${ROUTES.current("send")}`,
          secondary: remaining.length > 0,
          ...(approved > 0 ? {} : { blocked: "Approve at least one email first: only approved emails are sent." }),
        }}
      />
    </>
  );
}

/** Rows of a ready-made file with only a subject or only a body: Striker wrote those emails instead. */
function ReadyFallbacks({ drafts }: { drafts: readonly Draft[] }) {
  const half = drafts.filter((d) => d.readyMissing);
  if (half.length === 0) return null;
  const who = (d: Draft) => [d.fields.firstName, d.fields.lastName].filter(Boolean).join(" ") || d.email;
  return (
    <div className="notice" role="note" aria-label="Written by Striker">
      <strong>{plural(half.length, "email")} written by Striker:</strong> your file had only a subject or only a body for {half.length === 1 ? "this contact" : "these contacts"}.
      <ul>
        {half.slice(0, 5).map((d) => (
          <li key={d.id}>
            {who(d)}: no {d.readyMissing} in the file
          </li>
        ))}
      </ul>
      {half.length > 5 && <p className="muted">and {half.length - 5} more.</p>}
    </div>
  );
}
