import { SenderErrorMessage } from "@/components/SenderErrorMessage";
import { useLiveLoad } from "@/hooks/useLiveLoad";
import { useSenderConnection } from "@/hooks/useSenderConnection";
import { AUTHORIZATION_HELP, statusLine, uncertainWarning } from "@/shared/statusText";
import { isSenderVersionSupported } from "@/utils/connection";
import { type ContactList, loadLists, openContactsPage } from "@/utils/contacts";
import { type SetupProgress, isSetupComplete, loadSetupProgress, openSetupPage } from "@/utils/setup";
import { type ProfileSection, type Readiness, loadReadiness, openProfilePage } from "@/utils/profileStore";
import { type IndexEntry, loadIndex, openResearchPage } from "@/utils/researchStore";
import { type BatchSummary, loadBatchIndex, openDraftsPage } from "@/utils/draftStore";
import { useEffect, useState } from "react";
import { useVisibleInterval } from "@/hooks/useVisibleInterval";
import { PAUSE_GUIDANCE, REFRESH_MS, canResume, openCampaignPage, resumeConfirmation, senderCall, updateBadge } from "@/utils/campaign";
import type { SenderError } from "@/utils/sender";

/** M3 design §5: "Finish setup" until setup is complete, then a read-only status block. */
export function App() {
  const progress = useLiveLoad<SetupProgress>(loadSetupProgress);

  return (
    <main className="panel">
      <h1>Striker</h1>
      {progress === null ? (
        <p aria-busy="true">Loading…</p>
      ) : isSetupComplete(progress) ? (
        <>
          <SenderStatus />
          <ContactsSummary />
          <ResearchSummary />
          <DraftsSummary />
          <ReadyToDraft />
        </>
      ) : (
        <section aria-labelledby="setup-h">
          <h2 id="setup-h">Finish setup</h2>
          <p>Connect Striker to a Google Sheet in your own account before your first campaign. It takes about 10–15 minutes.</p>
          <button type="button" className="primary" onClick={() => void openSetupPage()}>
            {progress.completed.length ? "Continue setup" : "Start setup"}
          </button>
        </section>
      )}
      <button type="button" onClick={() => void browser.runtime.openOptionsPage()}>
        Open settings
      </button>
    </main>
  );
}

function SenderStatus() {
  const conn = useSenderConnection();
  const { sender, status, error, busy } = conn;
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState<SenderError | null>(null);

  useVisibleInterval(() => {
    if (!busy && !acting) void conn.check();
  }, REFRESH_MS);
  useEffect(() => {
    if (status) void updateBadge(status);
  }, [status]);

  const control = async (action: "pause" | "resume") => {
    if (action === "resume" && status) {
      const question = resumeConfirmation(status.pauseReason);
      if (question && !confirm(question)) return;
    }
    setActing(true);
    setActionError(null);
    try {
      const r = await senderCall(action);
      if (r.ok) conn.update(r.data);
      else setActionError(r.error);
    } finally {
      setActing(false);
    }
  };

  if (sender === undefined) return <p aria-busy="true">Checking your sender…</p>;
  if (sender === null) {
    return (
      <section aria-labelledby="status-h">
        <h2 id="status-h">Not connected</h2>
        <p>This browser isn't connected to your sender. Paste your connection code in the settings.</p>
      </section>
    );
  }

  const warning = status ? uncertainWarning(status.counts.uncertain) : null;
  return (
    <section aria-labelledby="status-h" aria-busy={busy}>
      <h2 id="status-h">Your sender</h2>
      {status && (
        <>
          <p className="status-line" role="status">
            {statusLine(status)}
          </p>
          {status.paused && <p className="muted">{PAUSE_GUIDANCE[status.pauseReason ?? "user"]}</p>}
          <p>
            Sent today: {status.sentToday} of {status.dailyCap}
          </p>
          <div className="row">
            {status.paused ? (
              <button type="button" className="primary" disabled={acting || !canResume(status)} onClick={() => void control("resume")}>
                {acting ? "Resuming…" : "Resume sending"}
              </button>
            ) : (
              <button type="button" disabled={acting} onClick={() => void control("pause")}>
                {acting ? "Pausing…" : "Pause sending"}
              </button>
            )}
            <button type="button" onClick={() => void openCampaignPage()}>
              Open campaigns
            </button>
          </div>
          {(status.counts.failed > 0 || status.counts.uncertain > 0) && (
            <p className="warning">
              {[status.counts.failed > 0 && `${status.counts.failed} failed`, status.counts.uncertain > 0 && `${status.counts.uncertain} to check`]
                .filter(Boolean)
                .join(", ")}
              .{" "}
              <button type="button" className="link" onClick={() => void openCampaignPage()}>
                Review on the Campaign page
              </button>
            </p>
          )}
          {status.devMode && <p className="muted">DEV_MODE is on: only allowlisted addresses receive mail.</p>}
          {warning && (
            <p className="warning" role="status">
              {warning}
            </p>
          )}
          {status.needsAuthorization && (
            <div className="notice" role="note">
              {AUTHORIZATION_HELP}
            </div>
          )}
          {!isSenderVersionSupported(status.version) && (
            <div className="notice" role="note">
              Update your sender: it is older than this extension. See Settings → Your sender.
            </div>
          )}
        </>
      )}
      {error && <SenderErrorMessage error={error} />}
      {actionError && <SenderErrorMessage error={actionError} />}
      <button type="button" onClick={() => void conn.check()} disabled={busy}>
        {busy ? "Checking…" : "Refresh"}
      </button>
    </section>
  );
}

/** M4 design §7: contact count and the way into the contacts page. */
function ContactsSummary() {
  const lists = useLiveLoad<ContactList[]>(loadLists);
  if (lists === null) return null;
  const total = lists.reduce((n, l) => n + l.counts.imported, 0);
  return (
    <section aria-labelledby="contacts-h">
      <h2 id="contacts-h">Contacts</h2>
      <p>
        {lists.length === 0
          ? "No contacts yet."
          : `${total} ${total === 1 ? "contact" : "contacts"} in ${lists.length} ${lists.length === 1 ? "list" : "lists"}`}
      </p>
      <button type="button" className="primary" onClick={() => void openContactsPage()}>
        {lists.length === 0 ? "Import contacts" : "Open contacts"}
      </button>
    </section>
  );
}

/** M6 design §1: the open batch and the last queued one. */
function DraftsSummary() {
  const index = useLiveLoad<Record<string, BatchSummary>>(loadBatchIndex);
  if (index === null) return null;
  const batches = Object.values(index).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const open = batches.find((b) => !b.queuedAt);
  const queued = batches.find((b) => b.queuedAt);
  const fmt = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return (
    <section aria-labelledby="drafts-h">
      <h2 id="drafts-h">Drafts</h2>
      {!open && !queued && <p>No drafts yet.</p>}
      {open && (
        <p>
          Open batch: {open.total} {open.total === 1 ? "email" : "emails"}, {open.counts.drafted ?? 0} drafted
          {(open.counts.pending ?? 0) + (open.counts.failed ?? 0) > 0 && `, ${(open.counts.pending ?? 0) + (open.counts.failed ?? 0)} still to draft`}.
        </p>
      )}
      {queued && (
        <p className="muted">
          Last queued: {queued.counts.queued ?? 0} {(queued.counts.queued ?? 0) === 1 ? "email" : "emails"} on {fmt(queued.queuedAt!)}.
        </p>
      )}
      <button type="button" onClick={() => void openDraftsPage()}>
        Open drafts
      </button>
    </section>
  );
}

/** M5 design §1: research status at a glance. */
function ResearchSummary() {
  const index = useLiveLoad<Record<string, IndexEntry>>(loadIndex);
  if (index === null) return null;
  const entries = Object.values(index);
  const researched = entries.filter((e) => e.researchedAt && e.status !== "held" && e.status !== "failed").length;
  const failed = entries.filter((e) => e.status === "failed").length;
  const held = entries.filter((e) => e.status === "held" && !e.userConfirmed).length;
  return (
    <section aria-labelledby="research-h">
      <h2 id="research-h">Research</h2>
      <p>{researched === 0 ? "No companies researched yet." : `${researched} ${researched === 1 ? "company" : "companies"} researched`}</p>
      {failed > 0 && <p className="warning">{failed === 1 ? "1 company" : `${failed} companies`} failed; open research to try again.</p>}
      {held > 0 && <p className="warning">{held === 1 ? "1 company needs" : `${held} companies need`} checking before its contacts can be drafted.</p>}
      <button type="button" onClick={() => void openResearchPage()}>
        Open research
      </button>
    </section>
  );
}

const READY_ITEMS: [keyof Readiness, string, ProfileSection][] = [
  ["profile", "Profile confirmed", "resume"],
  ["sample", "Sample email saved", "sample"],
  ["preferences", "Preferences saved", "preferences"],
];

/** M4 profile design §1: what drafting (M6) needs. */
function ReadyToDraft() {
  const r = useLiveLoad<Readiness>(loadReadiness);
  if (r === null) return null;
  const firstMissing = READY_ITEMS.find(([k]) => !r[k]);
  return (
    <section aria-labelledby="ready-h">
      <h2 id="ready-h">Ready to draft</h2>
      <ul className="checklist">
        {READY_ITEMS.map(([k, label, section]) => (
          <li key={k}>
            <span aria-hidden="true">{r[k] ? "✓" : "○"}</span>
            <button type="button" className="link" onClick={() => void openProfilePage(section)}>
              {label}
            </button>
            <span className={r[k] ? "status-inline" : "muted"}>{r[k] ? "done" : "to do"}</span>
          </li>
        ))}
      </ul>
      {r.draftWaiting && <p className="warning">A new profile is waiting for you to check and confirm.</p>}
      <button type="button" className={firstMissing ? "primary" : undefined} onClick={() => void openProfilePage(firstMissing?.[2])}>
        {r.ready ? "Open profile" : "Set up your profile"}
      </button>
    </section>
  );
}
