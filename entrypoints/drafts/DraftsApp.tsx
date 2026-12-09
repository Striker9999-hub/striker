/**
 * Drafts page (M6 design §1, §2, §8, §9; D1). Creates a batch from the
 * contacts selected for campaigns, drafts the AI ones with Gemini (the page
 * must stay open while it runs), and shows each draft for review.
 */
import { PageHeader } from "@/components/ui";
import { openApp, ROUTES } from "@/utils/appNav";
import { useCallback, useEffect, useRef, useState } from "react";
import { inCampaign, loadAllContacts, openContactsPage } from "@/utils/contacts";
import { loadFollowUpDays, loadFollowUpFacts } from "@/utils/followUps";
import { batchLimit, leftOutLabel, routeContacts, TEMPLATE_REASON_LABELS, type RoutedCompany, type RoutedContact } from "@/utils/draftRouting";
import { runDrafting, runPersonalLines, toDraft, wantsLine, type DraftRunResult } from "@/utils/draftRun";
import {
  deleteBatch,
  DRAFT_STATE_LABELS,
  loadCurrentBatch,
  loadUseTemplate,
  newBatch,
  queuedContactTimes,
  saveBatch,
  setCurrentBatch,
  setUseTemplate,
  setUseTemplateMany,
  loadTemplateUnresearched,
  switchManyToTemplate,
  type Draft,
  type DraftBatch,
} from "@/utils/draftStore";
import { draftingRequests, loadBudget, loadUsage, nextReset, type Usage } from "@/utils/geminiUsage";
import { batchFlags, blockedDrafts, toSend } from "@/utils/draftChecks";
import { approveAndQueue, scheduleText, sendSchedule } from "@/utils/draftQueue";
import { checkSender } from "@/utils/connection";
import type { SendSettings } from "@/shared/limits";
import type { SenderStatus } from "@/shared/types";
import type { EmailFlag } from "@/utils/emailAssembly";
import { loadConfirmedProfile, loadPreferences, loadReadiness, loadTemplate, openProfilePage, type Readiness } from "@/utils/profileStore";
import { requestsLine } from "@/utils/requestsLine";
import { loadOverrides, loadResearch, openResearchPage, STATUS_LABELS, type CompanyResearch } from "@/utils/researchStore";
import { loadGeminiKey, loadSendSettings } from "@/utils/settings";
import type { EmailTemplate } from "@/utils/template";
import { DraftReview } from "./DraftReview";
import { contactPositions, orderItems, type ListOrder } from "@/utils/listOrder";
import { ListOrderSelect } from "@/components/ListOrderSelect";
import { DeleteDialog } from "@/components/DeleteDialog";
import { loadNotNowDays } from "@/utils/notNow";
import { optOutLineOf } from "@/utils/preferences";

interface Data {
  key: string;
  readiness: Readiness;
  template: EmailTemplate | null;
  usage: Usage;
  budget: number;
  dailyCap: number;
  settings: SendSettings;
  routed: RoutedCompany[];
  records: Record<string, CompanyResearch | null>;
  batch: DraftBatch | null;
  hasContacts: boolean;
  /** For review: who the emails come from, the signature added to each, acronyms fine in capitals. */
  sender: string;
  signature: string;
  optOutLine: string;
  knownTerms: string[];
  /** Setting: unresearched companies always get the template. */
  templateUnresearched: boolean;
  /** "listId:contactId" → position in the imported CSVs (list order, then row order). */
  positions: Map<string, number>;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Status" order for companies before drafting: a choice to make first, then template, then AI. */
const ROUTE_RANK = { left_out: 0, template: 1, ai: 2 } as const;
/** "Status" order in review: not drafted yet or failed first, then drafted, then queued or out. */
const STATE_RANK: Record<Draft["state"], number> = { failed: 0, needs_template: 0, pending: 0, drafted: 1, queued: 2, skipped: 2, research_later: 2 };
type Included = RoutedContact & { route: Exclude<RoutedContact["route"], { kind: "left_out" }> };

export function DraftsApp() {
  const [data, setData] = useState<Data | null>(null);
  const [running, setRunning] = useState<null | "drafts" | "lines">(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  /** The sender's status (DEV_MODE, today's sends, queue), read once; null when not connected or unreachable. */
  const [status, setStatus] = useState<SenderStatus | null | undefined>(undefined);
  const cancel = useRef(false);

  useEffect(() => {
    void checkSender().then((r) => setStatus(r?.ok ? r.data : r === null ? null : null));
  }, []);

  const refresh = useCallback(async () => {
    const [prefs, profile] = await Promise.all([loadPreferences(), loadConfirmedProfile()]);
    const [key, readiness, template, usage, budget, settings, all, overrides, queuedAt, useTemplate, batch, templateUnresearched, notNowDays] = await Promise.all([
      loadGeminiKey(),
      loadReadiness(),
      loadTemplate(),
      loadUsage(),
      loadBudget(),
      loadSendSettings(),
      loadAllContacts(),
      loadOverrides(),
      queuedContactTimes(),
      loadUseTemplate(),
      loadCurrentBatch(),
      loadTemplateUnresearched(),
      loadNotNowDays(),
    ]);
    const queued = new Set(queuedAt.keys());
    const now = new Date();
    const records: Record<string, CompanyResearch | null> = {};
    const firstPass = routeContacts({ contacts: all, overrides, records: {}, queued, queuedAt, useTemplate, now, templateUnresearched, notNowDays });
    await Promise.all(firstPass.map(async (c) => (records[c.company.key] = await loadResearch(c.company.key))));
    for (const d of batch?.drafts ?? []) if (!(d.company.key in records)) records[d.company.key] = await loadResearch(d.company.key);
    const routed = routeContacts({ contacts: all, overrides, records, queued, queuedAt, useTemplate, now, templateUnresearched, notNowDays, followUps: await loadFollowUpFacts(), followUpDays: await loadFollowUpDays() });
    setData({
      key,
      readiness,
      template,
      usage,
      budget,
      dailyCap: settings.dailySends,
      settings,
      routed,
      records,
      batch,
      hasContacts: all.some(inCampaign),
      sender: prefs?.yourName ?? "You",
      signature: prefs?.signature ?? "",
      optOutLine: optOutLineOf(prefs),
      knownTerms: (profile?.skills ?? []).map((k) => k.name),
      templateUnresearched,
      positions: contactPositions(all),
    });
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!data) return <main className="wide" aria-busy="true">Loading…</main>;

  const run = async (kind: "drafts" | "lines", batchId: string, onlyIds?: string[]) => {
    setMessage(null);
    cancel.current = false;
    setRunning(kind);
    let r: DraftRunResult;
    try {
      const opts = { cancelled: () => cancel.current, onSaved: (b: DraftBatch) => setData((d) => (d ? { ...d, batch: b } : d)), ...(onlyIds ? { onlyIds } : {}) };
      r = kind === "drafts" ? await runDrafting(data.key, batchId, opts) : await runPersonalLines(data.key, batchId, opts);
    } finally {
      setRunning(null);
    }
    setMessage(runSummary(r, kind));
    await refresh();
  };

  const create = async (included: Included[]) => {
    const b = await saveBatch(newBatch(included, data.template));
    await setCurrentBatch(b.id);
    setData({ ...data, batch: b });
    if (toDraft(b).length > 0 && data.key && data.readiness.ready) await run("drafts", b.id);
    else await refresh();
  };

  return (
    <main className="wide">
      <PageHeader title="Drafts" hint="One email per contact. Nothing is sent until you approve." />
      <UsageLine usage={data.usage} budget={data.budget} />
      <SetupNotices data={data} />
      {!data.hasContacts && !data.batch ? (
        <section aria-labelledby="none-h">
          <h2 id="none-h">No contacts selected</h2>
          <p>Import a contact list and select contacts for campaigns first.</p>
          <button type="button" className="primary" onClick={() => void openContactsPage()}>
            Open contacts
          </button>
        </section>
      ) : data.batch ? (
        <BatchSection
          data={data}
          batch={data.batch}
          running={running}
          message={message}
          onRun={(kind, onlyIds) => void run(kind, data.batch!.id, onlyIds)}
          onStop={() => (cancel.current = true)}
          onChanged={refresh}
          onBatch={(b) => setData({ ...data, batch: b })}
          status={status}
          onQueued={(text) => {
            setMessage({ ok: true, text });
            void refresh();
          }}
        />
      ) : (
        <NewBatch data={data} onCreate={(inc) => void create(inc)} onChanged={refresh} message={message} />
      )}
    </main>
  );
}

function runSummary(r: DraftRunResult, kind: "drafts" | "lines"): { ok: boolean; text: string } {
  const what = kind === "drafts" ? "drafted" : "personal lines added";
  const parts = [`${r.done} ${what}`];
  if (r.failed) parts.push(`${r.failed} couldn't be ${kind === "drafts" ? "drafted" : "written"}`);
  let text = `${parts.join(", ")}.`;
  if (r.stopped === "cancelled") text += ` Stopped: ${plural(r.notDone, "contact")} not done.`;
  else if (r.stopped) text += ` Stopped: ${r.message ?? "Gemini didn't answer."}${r.notDone ? ` ${plural(r.notDone, "contact")} not done; draft them later or switch them to your template.` : ""}`;
  const line = requestsLine(r, "drafting");
  if (line) text += ` ${line}`;
  return { ok: (!r.stopped || r.stopped === "cancelled") && r.failed === 0, text };
}

function UsageLine({ usage, budget }: { usage: Usage; budget: number }) {
  const { research, drafting, profile } = usage.byKind;
  return (
    <p className={usage.exhausted ? "warning" : "muted"}>
      Gemini requests today: {usage.requests} of your {budget} (research {research}, drafting {drafting}, resume {profile}).
      {usage.exhausted && " Gemini says today's limit is used up; it resets at midnight Pacific time."}
    </p>
  );
}

function SetupNotices({ data }: { data: Data }) {
  const r = data.readiness;
  const missing = [!r.profile && "confirm your profile", !r.sample && "save a sample email", !r.preferences && "save your preferences"].filter(Boolean);
  return (
    <>
      {missing.length > 0 && (
        <p className="warning">
          AI drafts need you to {missing.join(", ")}.{" "}
          <button type="button" className="link" onClick={() => void openProfilePage()}>
            Open profile
          </button>
        </p>
      )}
      {!data.template && (
        <p className="warning">
          No email template yet: contacts whose research is thin, failed, missing or held can't be drafted until you save one.{" "}
          <button type="button" className="link" onClick={() => void openProfilePage("template")}>
            Write a template
          </button>
        </p>
      )}
      {!data.key && (
        <p className="warning">
          Add your Gemini API key in{" "}
          <button type="button" className="link" onClick={() => void openApp(ROUTES.settings)}>
            Settings
          </button>{" "}
          for AI drafts.
        </p>
      )}
    </>
  );
}

function routeText(c: RoutedContact): string {
  if (c.route.kind === "ai") return c.route.staleSince ? "AI draft (research is over 30 days old)" : "AI draft";
  if (c.route.kind === "template") return c.weekendNote ? "Your ready-made weekend note" : c.followUp ? "Your ready-made follow-up" : TEMPLATE_REASON_LABELS[c.route.reason];
  return leftOutLabel(c.route);
}

function NewBatch({ data, onCreate, onChanged, message }: { data: Data; onCreate: (inc: Included[]) => void; onChanged: () => Promise<void>; message: { ok: boolean; text: string } | null }) {
  const eligible = data.routed.flatMap((c) => c.contacts).filter((c): c is Included => c.route.kind !== "left_out");
  const limit = batchLimit(data.dailyCap);
  const included = eligible.slice(0, limit);
  const ai = included.filter((c) => c.route.kind === "ai").length;
  const requests = draftingRequests(ai);
  const left = data.usage.exhausted ? 0 : Math.max(0, data.budget - data.usage.requests);
  const leftOut = data.routed.flatMap((c) => c.contacts).filter((c) => c.route.kind === "left_out");
  const unresearched = data.routed.filter((rc) => rc.contacts.some((c) => c.route.kind === "left_out" && c.route.reason === "not_researched")).map((rc) => rc.company.key);
  /** The companies the bulk button switched, for Undo (until a batch is created). */
  const [bulk, setBulk] = useState<string[] | null>(null);
  const [order, setOrder] = useState<ListOrder>("csv");
  const shown = orderItems(data.routed, order, {
    name: (rc) => rc.company.name,
    status: (rc) => Math.min(...rc.contacts.map((c) => ROUTE_RANK[c.route.kind])),
  });

  return (
    <>
      <section aria-labelledby="companies-h">
        <h2 id="companies-h">Companies</h2>
        {data.templateUnresearched && (
          <p className="muted">
            Companies that aren't researched get your template (Settings → Drafting).
          </p>
        )}
        {unresearched.length > 0 && (
          <div className="row">
            <button
              type="button"
              onClick={() =>
                void setUseTemplateMany(unresearched, true).then(async () => {
                  setBulk(unresearched);
                  await onChanged();
                })
              }
            >
              Use template for all {plural(unresearched.length, "unresearched company", "unresearched companies")}
            </button>
          </div>
        )}
        {bulk && bulk.length > 0 && unresearched.length === 0 && (
          <p role="status" className="status">
            {plural(bulk.length, "company", "companies")} will get your template.{" "}
            <button
              type="button"
              className="link"
              onClick={() =>
                void setUseTemplateMany(bulk, false).then(async () => {
                  setBulk(null);
                  await onChanged();
                })
              }
            >
              Undo
            </button>
          </p>
        )}
        <ListOrderSelect value={order} onChange={setOrder} />
        <ul className="lists">
          {shown.map((rc) => {
            const notResearched = rc.contacts.some((c) => c.route.kind === "left_out" && c.route.reason === "not_researched");
            const chosenTemplate = rc.contacts.some((c) => c.route.kind === "template" && c.route.reason === "not_researched");
            const rec = rc.record && rc.record.domain === rc.company.domain ? rc.record : null;
            return (
              <li key={rc.company.key}>
                <div className="company-head">
                  <strong>{rc.company.name}</strong> <span className="muted">{rc.company.domain ?? "no website"}</span>{" "}
                  {rec?.researchedAt && <span className="tag">Research: {STATUS_LABELS[rec.status]}</span>}
                </div>
                <ul className="plain">
                  {rc.contacts.map((c) => (
                    <li key={c.contactId}>
                      {[c.fields.firstName, c.fields.lastName].filter(Boolean).join(" ") || c.email} <span className="muted">{c.email}</span> · {routeText(c)}
                    </li>
                  ))}
                </ul>
                {notResearched && (
                  <div className="row" role="group" aria-label={`Not researched: ${rc.company.name}`}>
                    <button type="button" onClick={() => void openResearchPage()}>
                      Research first
                    </button>
                    <button type="button" onClick={() => void setUseTemplate(rc.company.key, true).then(onChanged)}>
                      Use template
                    </button>
                  </div>
                )}
                {chosenTemplate && (
                  <button type="button" className="link" onClick={() => void setUseTemplate(rc.company.key, false).then(onChanged)}>
                    Don't use the template for {rc.company.name}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {leftOut.length > 0 && (
          <p className="muted">
            {plural(leftOut.length, "contact")} left out of this batch (see the reason next to each).
          </p>
        )}
      </section>
      <section aria-labelledby="new-h">
        <h2 id="new-h">New batch</h2>
        <div className="notice" aria-label="Drafting estimate">
          <p>
            {plural(included.length, "email")}: {ai} AI {ai === 1 ? "draft" : "drafts"}, {included.length - ai} from your template.
          </p>
          <p>
            Drafting: about {plural(requests, "request")} ({plural(ai, "AI draft")}, 5 per request). Template drafts use none. Used today: {data.usage.requests} of
            your {data.budget}.
          </p>
          {eligible.length > limit && (
            <p>
              A batch holds at most {limit} emails (3 days at {data.dailyCap} a day); the other {eligible.length - limit} can go in the next batch.
            </p>
          )}
          {requests > left && (
            <p className="warning">
              That's more than the {plural(left, "request")} left today. Drafting stops at your budget; the rest can be drafted after the reset (
              {nextReset(new Date()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} your time) or switched to your template.
            </p>
          )}
        </div>
        <button type="button" className="primary" disabled={included.length === 0} onClick={() => onCreate(included)}>
          Create {plural(included.length, "draft")}
        </button>
        {message && (
          <p role={message.ok ? "status" : "alert"} className={message.ok ? "status" : "error"}>
            {message.text}
          </p>
        )}
      </section>
    </>
  );
}

function BatchSection(props: {
  data: Data;
  batch: DraftBatch;
  running: null | "drafts" | "lines";
  message: { ok: boolean; text: string } | null;
  onRun: (kind: "drafts" | "lines", onlyIds?: string[]) => void;
  onStop: () => void;
  onChanged: () => Promise<void>;
  onBatch: (b: DraftBatch) => void;
  status: SenderStatus | null | undefined;
  onQueued: (text: string) => void;
}) {
  const { data, batch, running } = props;
  const pending = toDraft(batch);
  const lines = batch.drafts.filter((d) => wantsLine(d, data.records));
  const counts = new Map<string, number>();
  for (const d of batch.drafts) counts.set(d.state, (counts.get(d.state) ?? 0) + 1);
  const byCompany = new Map<string, Draft[]>();
  for (const d of batch.drafts) byCompany.set(d.company.key, [...(byCompany.get(d.company.key) ?? []), d]);
  const [order, setOrder] = useState<ListOrder>("csv");
  const posOf = (d: Draft) => data.positions.get(`${d.listId}:${d.contactId}`) ?? Number.MAX_SAFE_INTEGER;
  // CSV order: contacts by their row, companies by their first contact (batches made earlier may hold another order).
  const groups = orderItems(
    [...byCompany.values()].map((ds) => [...ds].sort((a, b) => posOf(a) - posOf(b))),
    order,
    { name: (ds) => ds[0]!.company.name, status: (ds) => Math.min(...ds.map((d) => STATE_RANK[d.state])), position: (ds) => posOf(ds[0]!) },
  );
  const canAi = !!data.key && data.readiness.ready;
  const flags = batchFlags(batch, data.signature, data.knownTerms, data.optOutLine);
  const [deleting, setDeleting] = useState(false);
  /** AI drafts ticked for the bulk "Use template instead". */
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const switchable = (d: Draft) => d.mode === "ai" && d.state !== "queued" && d.state !== "skipped" && d.state !== "research_later";
  const chosen = batch.drafts.filter((d) => switchable(d) && selected.has(d.id));
  const allSwitchable = batch.drafts.filter(switchable);

  return (
    <>
      <section aria-labelledby="batch-h">
        <h2 id="batch-h">This batch</h2>
        <p>
          {plural(batch.drafts.length, "email")}:{" "}
          {[...counts.entries()].map(([state, n]) => `${n} ${DRAFT_STATE_LABELS[state as Draft["state"]].toLowerCase()}`).join(", ")}.
        </p>
        <div className="row">
          {pending.length > 0 && (
            <button type="button" className="primary" disabled={!!running || !canAi} onClick={() => props.onRun("drafts")}>
              Draft {plural(pending.length, "remaining email")} (about {plural(draftingRequests(pending.length), "request")})
            </button>
          )}
          {lines.length > 0 && (
            <button type="button" disabled={!!running || !canAi} onClick={() => props.onRun("lines")}>
              Draft personal lines for {plural(lines.length, "template email")} (about {plural(draftingRequests(lines.length), "request")})
            </button>
          )}
          {running && (
            <button type="button" onClick={props.onStop}>
              Stop after this request
            </button>
          )}
          {!running && (
            <button type="button" className="danger" onClick={() => setDeleting(true)}>
              Delete campaign
            </button>
          )}
          {deleting && (
            <DeleteDialog
              details={<p>Its drafts are deleted. Nothing has been sent, so no record is kept.</p>}
              onConfirm={() => void deleteBatch(batch.id).then(props.onChanged)}
              onClose={() => setDeleting(false)}
            />
          )}
        </div>
        {running && <p className="muted">Keep this page open while Gemini drafts. Each email is saved as soon as it's ready.</p>}
        {props.message && (
          <p role={props.message.ok ? "status" : "alert"} className={props.message.ok ? "status" : "error"}>
            {props.message.text}
          </p>
        )}
      </section>
      <section aria-labelledby="review-h">
        <h2 id="review-h">Review</h2>
        {allSwitchable.length > 0 && (
          <div className="row" role="group" aria-label="Selected AI drafts">
            <label className="inline">
              <input
                type="checkbox"
                checked={chosen.length === allSwitchable.length}
                disabled={!!running}
                onChange={(e) => setSelected(e.target.checked ? new Set(allSwitchable.map((d) => d.id)) : new Set())}
              />{" "}
              Select all AI drafts
            </label>
            <button
              type="button"
              disabled={!!running || chosen.length === 0}
              onClick={() =>
                void switchManyToTemplate(
                  batch.id,
                  chosen.map((d) => d.id),
                  data.template,
                ).then((b) => {
                  setSelected(new Set());
                  if (b) props.onBatch(b);
                })
              }
            >
              Use template instead for {plural(chosen.length, "selected draft")}
            </button>
          </div>
        )}
        <ListOrderSelect value={order} onChange={setOrder} />
        {groups.map((drafts) => (
          <div key={drafts[0]!.company.key} className="company-group">
            <h3>{drafts[0]!.company.name}</h3>
            <ul className="lists">
              {drafts.map((d) => (
                <DraftReview
                  key={`${d.id}-${d.subject}-${d.text.length}`}
                  batchId={batch.id}
                  draft={d}
                  flags={flags.get(d.id) ?? []}
                  sender={data.sender}
                  signature={data.signature}
                  optOutLine={data.optOutLine}
                  template={data.template}
                  disabled={!!running}
                  selected={switchable(d) ? selected.has(d.id) : undefined}
                  onSelect={(on) =>
                    setSelected((s) => {
                      const n = new Set(s);
                      if (on) n.add(d.id);
                      else n.delete(d.id);
                      return n;
                    })
                  }
                  canRegenerate={canAi}
                  onBatch={props.onBatch}
                  onRegenerate={(id) => props.onRun("drafts", [id])}
                />
              ))}
            </ul>
          </div>
        ))}
      </section>
      <ApproveSection data={data} batch={batch} flags={flags} status={props.status} disabled={!!running} onQueued={props.onQueued} />
    </>
  );
}

function ApproveSection(props: { data: Data; batch: DraftBatch; flags: Map<string, EmailFlag[]>; status: SenderStatus | null | undefined; disabled: boolean; onQueued: (text: string) => void }) {
  const { data, batch, status } = props;
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sending = toSend(batch);
  const blocked = blockedDrafts(props.flags);
  const notReady = batch.drafts.filter((d) => d.state === "pending" || d.state === "failed" || d.state === "needs_template").length;
  const settings = status?.settings ?? data.settings;
  const schedule = sendSchedule(sending.length, settings, new Date(), status ? { sentToday: status.sentToday, alreadyQueued: (status.counts.queued ?? 0) + (status.counts.scheduled ?? 0) } : {});
  const nameOf = (id: string) => {
    const d = batch.drafts.find((x) => x.id === id)!;
    return [d.fields.firstName, d.fields.lastName].filter(Boolean).join(" ") || d.email;
  };
  const connected = status !== null;
  const can = sending.length > 0 && blocked.length === 0 && checked && connected && !busy && !props.disabled;

  return (
    <section aria-labelledby="approve-h">
      <h2 id="approve-h">Approve</h2>
      <div className="notice" aria-label="Approval summary">
        <p>{plural(sending.length, "email")} ready to queue.</p>
        {blocked.length > 0 && <p className="error">Must fix first: {blocked.map(nameOf).join(", ")}.</p>}
        {notReady > 0 && <p>{plural(notReady, "email")} not drafted yet will stay out of this batch unless you draft or switch them first.</p>}
        {sending.length > 0 && <p>{scheduleText(schedule)}</p>}
        {status?.devMode && <p className="warning">Test mode is on: only your test addresses receive email; the others are skipped.</p>}
        {status === null && <p className="warning">Your sender isn't connected or didn't answer. Connect it in Settings to queue emails.</p>}
      </div>
      <label>
        <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} disabled={sending.length === 0 || blocked.length > 0} />
        I've reviewed these {plural(sending.length, "email")}.
      </label>
      <button
        type="button"
        className="primary"
        disabled={!can}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const r = await approveAndQueue(batch.id, data.signature, data.knownTerms);
            if (!r.ok) {
              setError(r.error.message);
              return;
            }
            const parts = [`Queued ${plural(r.added, "email")} in your Sheet`];
            if (r.duplicates) parts.push(`${r.duplicates} already there`);
            if (r.rejected.length) parts.push(`${r.rejected.length} refused by your sender (${r.rejected.map((x) => `${x.email}: ${x.message}`).join("; ")})`);
            props.onQueued(`${parts.join(", ")}. ${scheduleText(schedule)}`);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Queueing…" : `Approve and queue ${plural(sending.length, "email")}`}
      </button>
      {error && (
        <p role="alert" className="error">
          {error} Nothing is sent twice if you try again.
        </p>
      )}
    </section>
  );
}
