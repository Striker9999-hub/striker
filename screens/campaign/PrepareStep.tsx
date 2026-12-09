/**
 * Campaign step 2, Write (UX redesign §11.1): research each company, then
 * write each email (your template with a personal line, or the existing
 * routing). The screen is the list of companies with one plain live status
 * each (Waiting → Reading website → Checking facts → Writing → Ready, or "No
 * facts found: template used"), overall progress with time left, Pause /
 * Resume / Cancel, and per company Retry / Use template / Skip on problems.
 * Finished emails can be reviewed while the rest are written. It ends with a
 * plain summary.
 */
import { Avatar } from "@/components/Avatar";
import { useCallback, useEffect, useRef, useState } from "react";
import { useConfirm } from "@/components/Dialog";
import { Chip, ProgressBar, StepFooter, type StepNext } from "@/components/ui";
import { ROUTES } from "@/utils/appNav";
import { canTick, currentRecord, findTarget, isUndrafted, wantsResearch } from "@/utils/campaignPlan";
import { setSelected } from "@/utils/contacts";
import { runDrafting, runPersonalLines, toDraft, wantsLine } from "@/utils/draftRun";
import { loadBatch, loadFullAiDrafts, newBatch, saveBatch, setCurrentBatch, setUseTemplateMany, skipDraft, switchToTemplate, updateBatchDraft, type Draft, type DraftBatch } from "@/utils/draftStore";
import { openProfilePage } from "@/utils/profileStore";
import { runResearch, type RunEvent, type RunStage } from "@/utils/researchRun";
import type { ResearchCompany } from "@/utils/researchDomains";
import type { CompanyResearch } from "@/utils/researchStore";
import { requestSiteAccess, type AccessResult } from "@/utils/siteAccess";
import { awaitingConfirmation, confirmFound, findWebsites, targetDomains } from "@/utils/websiteFinder";
import { companyStatus, timeLeft, writeSummary, type WriteStatus } from "@/utils/writeProgress";
import { included, loadCampaignData, plural, routedContacts, type CampaignData } from "./campaignData";

type Phase = "idle" | "research" | "draft";
type Message = { ok: boolean; text: string };
type Stop = "pause" | "cancel" | null;

const FINISHED = new Set<RunStage>(["done", "held", "none", "failed", "not_done", "found", "template"]);

/** Companies still without research that would otherwise be left out. */
const waitingCompanies = (d: CampaignData) => d.routed.filter((rc) => rc.contacts.some((c) => c.route.kind === "left_out" && c.route.reason === "not_researched")).map((rc) => rc.company);

export function PrepareStep() {
  const [data, setData] = useState<CampaignData | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [events, setEvents] = useState<Map<string, RunEvent>>(new Map());
  const [message, setMessage] = useState<Message | null>(null);
  const [paused, setPaused] = useState(false);
  const [run, setRun] = useState<{ at: number; doneBefore: number; total: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  const [picked, setPicked] = useState<string | null>(null);
  const [ask, confirmDialog] = useConfirm();
  const cancel = useRef(false);
  const stop = useRef<Stop>(null);
  const refresh = useCallback(async () => {
    const d = await loadCampaignData();
    setData(d);
    return d;
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    if (phase === "idle") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [phase]);
  if (!data) return <p aria-busy="true">Loading…</p>;

  const today = new Date();
  /** Companies the user sent to the template (or the setting did): not researched (D4). */
  const templated = new Set(data.routed.filter((rc) => rc.contacts.some((c) => c.route.kind === "template" && c.route.reason === "not_researched")).map((rc) => rc.company.key));
  /** Companies whose emails all come ready-made from the file need no research. */
  const readyOnly = new Set(data.routed.filter((rc) => rc.contacts.length > 0 && rc.contacts.every((c) => c.route.kind === "template" && c.route.reason === "ready")).map((rc) => rc.company.key));
  const toResearch = data.batch ? [] : data.companies.filter((c) => !templated.has(c.key) && !readyOnly.has(c.key) && canTick(c, currentRecord(c, data.records[c.key])) && wantsResearch(c, currentRecord(c, data.records[c.key]), data.finds[c.key], today));
  const research = data.key ? toResearch.filter((c) => !!c.domain) : [];
  const find = toResearch.filter((c) => !c.domain);
  const possible = routedContacts(data).filter((c) => c.route.kind !== "left_out" || c.route.reason === "not_researched").length;
  const emails = Math.min(possible, data.limit);
  const waiting = waitingCompanies(data);
  /** Without a key nothing gets researched: those companies need the template, or the key. */
  const blocked = !data.batch && !data.key && waiting.length > 0;
  const undrafted = data.batch ? data.batch.drafts.filter(isUndrafted).length : 0;
  const canDraft = !!data.batch && toDraft(data.batch).length > 0 && !!data.key && data.readiness.ready;
  const running = phase !== "idle";
  const stoppedHere = () => (stop.current ? stop.current : null);

  /** After a run: Pause shows Resume; Cancel and normal ends show what happened. */
  const finish = (text: string, ok: boolean) => {
    const s = stoppedHere();
    stop.current = null;
    setRun(null);
    if (s === "pause") {
      setPaused(true);
      setMessage(null);
      return;
    }
    setMessage({ ok, text: s === "cancel" ? `Cancelled. ${text} The finished emails are kept.`.trim() : text });
  };

  const draft = async (d: CampaignData, prefix: string, existing?: DraftBatch) => {
    let b = existing;
    if (!b) {
      const inc = included(d).slice(0, d.limit);
      if (inc.length === 0) {
        finish(`${prefix}No emails to write: everyone selected is left out.`.trim(), false);
        return;
      }
      b = await saveBatch(newBatch(inc, d.template, new Date(), { personalLines: !(await loadFullAiDrafts()) }));
      await setCurrentBatch(b.id);
      setData({ ...d, batch: b });
    }
    let text = prefix;
    const pending = toDraft(b).length;
    const onSaved = (nb: DraftBatch) => setData((x) => (x ? { ...x, batch: nb } : x));
    if (pending > 0 && d.key && d.readiness.ready && !cancel.current) {
      setPhase("draft");
      setRun({ at: Date.now(), doneBefore: b.drafts.length - b.drafts.filter(isUndrafted).length, total: pending });
      try {
        const r = await runDrafting(d.key, b.id, { cancelled: () => cancel.current, onSaved });
        if (r.stopped && r.stopped !== "cancelled") text += ` Stopped: ${r.message ?? "the AI didn't answer."}`;
      } finally {
        setPhase("idle");
      }
    }
    // The default: your template plus one checked personal line per contact (human-sounding drafts §1).
    const records = (await loadCampaignData()).records;
    const lines = (await loadBatch(b.id))?.drafts.filter((x) => x.templateReason === "personal" && wantsLine(x, records)).length ?? 0;
    if (lines > 0 && d.key && d.readiness.ready && !cancel.current) {
      setPhase("draft");
      try {
        const r = await runPersonalLines(d.key, b.id, { cancelled: () => cancel.current, onSaved, only: (x) => x.templateReason === "personal" });
        if (r.stopped && r.stopped !== "cancelled") text += ` Stopped: ${r.message ?? "the AI didn't answer."}`;
      } finally {
        setPhase("idle");
      }
    }
    const fresh = await refresh();
    const left = fresh.batch ? fresh.batch.drafts.filter(isUndrafted).length : 0;
    finish(left === 0 ? text.trim() : `${text} ${plural(left, "email")} still to write.`.trim(), left === 0);
  };

  /** Must run straight from the click: Chrome needs the gesture for its single prompt (R2, W9). */
  const prepare = () => {
    setMessage(null);
    setPaused(false);
    cancel.current = false;
    stop.current = null;
    if (data.batch) {
      void draft(data, "", data.batch);
      return;
    }
    const targets = find.map((c) => findTarget(c, data.locations));
    const needAccess = [...research.filter((c) => !data.kept.has(c.key)).map((c) => c.domain!), ...targets.flatMap(targetDomains)];
    const asked: Promise<AccessResult> = needAccess.length > 0 ? requestSiteAccess(needAccess) : Promise.resolve({ ok: true });
    void asked.then(async (access) => {
      if (!access.ok) {
        setMessage({ ok: false, text: access.message });
        return;
      }
      let prefix = "";
      if (research.length + targets.length > 0) {
        setPhase("research");
        setEvents(new Map());
        setRun({ at: Date.now(), doneBefore: 0, total: research.length + targets.length });
        const onEvent = (e: RunEvent) => setEvents((m) => new Map(m).set(e.key, e));
        const go = [...research];
        try {
          if (targets.length > 0) {
            const f = await findWebsites(targets, { useExact: data.useExact, onEvent, cancelled: () => cancel.current });
            for (const u of f.used) {
              const c = find.find((x) => x.key === u.key);
              if (c) go.push({ ...c, domain: u.domain, source: "override" });
            }
          }
          if (go.length > 0 && data.key && !cancel.current) {
            const r = await runResearch(data.key, go, { onEvent, cancelled: () => cancel.current });
            if (r.stopped && r.stopped !== "cancelled") prefix += `Stopped: ${r.message ?? "the AI didn't answer."} `;
          }
        } finally {
          setPhase("idle");
        }
      }
      const fresh = await refresh();
      const still = waitingCompanies(fresh);
      if (cancel.current || still.length > 0) {
        finish(`${prefix}${plural(still.length, "company", "companies")} not researched yet: press Next to continue, or choose Use template on them.`.trim(), false);
        return;
      }
      await draft(fresh, prefix);
    });
  };

  // ---- per company actions -------------------------------------------------
  const draftsOf = (c: ResearchCompany): Draft[] => data.batch?.drafts.filter((d) => d.company.key === c.key) ?? [];
  const withBatch = async (c: ResearchCompany, f: (d: Draft) => Draft | null) => {
    if (!data.batch) return;
    let b: DraftBatch | null = data.batch;
    for (const d of draftsOf(c)) {
      if (d.state === "queued") continue;
      const next = f(d);
      if (next) b = await updateBatchDraft(data.batch.id, d.id, () => next);
    }
    if (b) setData({ ...data, batch: b });
  };
  const useTemplate = (c: ResearchCompany) =>
    data.batch ? void withBatch(c, (d) => (d.mode === "ai" ? switchToTemplate(d, data.template) : null)) : void setUseTemplateMany([c.key], true).then(refresh);
  const skip = (c: ResearchCompany) => {
    if (data.batch) return void withBatch(c, (d) => skipDraft(d));
    const byList = new Map<string, string[]>();
    for (const r of c.contacts) byList.set(r.listId, [...(byList.get(r.listId) ?? []), r.contactId]);
    void Promise.all([...byList].map(([list, ids]) => setSelected(list, ids, false))).then(refresh);
  };
  const retry = (c: ResearchCompany) => {
    setMessage(null);
    if (data.batch) {
      const ids = draftsOf(c).filter((d) => d.mode === "ai" && d.state === "failed").map((d) => d.id);
      if (!ids.length || !data.key) return;
      setPhase("draft");
      void runDrafting(data.key, data.batch.id, { onlyIds: ids, onSaved: (nb) => setData((x) => (x ? { ...x, batch: nb } : x)) }).finally(() => {
        setPhase("idle");
        void refresh();
      });
      return;
    }
    if (!c.domain || !data.key) return;
    void requestSiteAccess([c.domain]).then(async (access) => {
      if (!access.ok) return setMessage({ ok: false, text: access.message });
      setPhase("research");
      try {
        await runResearch(data.key, [c], { onEvent: (e) => setEvents((m) => new Map(m).set(e.key, e)) });
      } finally {
        setPhase("idle");
        await refresh();
      }
    });
  };

  // ---- view ---------------------------------------------------------------
  const writingKey = phase === "draft" ? data.batch?.drafts.find((d) => d.state === "pending" && d.mode === "ai")?.company.key : undefined;
  const statusOf = (c: ResearchCompany): WriteStatus =>
    companyStatus({
      event: events.get(c.key),
      record: data.records[c.key],
      drafts: draftsOf(c),
      writing: writingKey === c.key,
      running,
      siteFound: !c.domain && awaitingConfirmation(data.finds[c.key]) ? data.finds[c.key]!.match!.domain : undefined,
    });
  const progress =
    phase === "draft" && data.batch
      ? { done: data.batch.drafts.length - data.batch.drafts.filter(isUndrafted).length - (run?.doneBefore ?? 0), total: run?.total ?? data.batch.drafts.length, label: "Writing" }
      : { done: [...events.values()].filter((e) => FINISHED.has(e.stage)).length, total: run?.total ?? Math.max(events.size, 1), label: "Researching" };
  const left = run ? timeLeft(run.at, progress.done, progress.total, now) : null;
  const ready = data.batch ? data.batch.drafts.filter((d) => d.state === "drafted").length : 0;
  const finished = !running && !paused && !!data.batch && undrafted === 0;

  const review = `#${ROUTES.current("review")}`;
  const next: StepNext = running
    ? ready > 0
      ? { label: `Next: Review ${plural(ready, "ready email")}`, href: review }
      : { label: "Writing…", busy: true }
    : data.batch && undrafted === 0
      ? { label: `Next: Review ${plural(data.batch.drafts.length, "email")}`, href: review }
      : data.batch
        ? {
            label: paused ? `Resume: write ${plural(toDraft(data.batch).length, "email")}` : `Next: Write ${plural(toDraft(data.batch).length, "email")}`,
            onClick: prepare,
            ...(canDraft ? {} : { blocked: !data.key ? "Add your AI key in Settings to write the rest, or choose Use template on them." : "Finish Your email first: AI personal lines need it." }),
          }
        : {
            label: paused ? "Resume" : `Next: Write ${plural(emails, "email")}`,
            onClick: prepare,
            ...(emails === 0
              ? { blocked: "Nobody is in this campaign yet: go back and tick a list." }
              : blocked
                ? { blocked: "Some companies need your AI key (Settings) or your template: choose “Use template for them” above." }
                : {}),
          };

  return (
    <>
      {confirmDialog}
      {!data.readiness.ready && (
        <p className="notice" role="note">
          Personal lines need Your email first; until then emails use your template only.{" "}
          <button type="button" className="link" onClick={() => void openProfilePage()}>
            Open Your email
          </button>
        </p>
      )}
      {!data.template && (
        <p className="notice" role="note">
          No email template yet: companies without facts can't get an email until you save one.{" "}
          <button type="button" className="link" onClick={() => void openProfilePage("template")}>
            Write your template
          </button>
        </p>
      )}
      {blocked && (
        <div className="notice" role="note">
          {plural(waiting.length, "company", "companies")} can't be researched without your AI key.{" "}
          <a href={`#${ROUTES.settings}`}>Add your AI key</a> or{" "}
          <button type="button" className="link" onClick={() => void setUseTemplateMany(waiting.map((c) => c.key), true).then(refresh)}>
            Use template for {waiting.length === 1 ? "it" : "them"}
          </button>
        </div>
      )}

      <div className="panes">
      <section className="card pane-list" aria-labelledby="write-h">
        <h2 id="write-h">
          {running
            ? `${progress.label} ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…`
            : paused
              ? "Paused"
              : finished
                ? "Done"
                : data.batch
                  ? `${plural(undrafted, "email")} still to write`
                  : `${plural(emails, "email")} to ${plural(data.companies.length, "company", "companies")}`}
        </h2>
        {running && (
          <>
            <ProgressBar value={progress.done} max={Math.max(1, progress.total)} label={progress.label} />
            <div className="hstack write-controls">
              <span className="muted" aria-live="polite">
                {left ?? "Working out the time left…"}
                {ready > 0 && ` · ${plural(ready, "email")} ready to review`}
              </span>
              <span style={{ flex: 1 }} />
              <button
                type="button"
                className="sm"
                onClick={() => {
                  stop.current = "pause";
                  cancel.current = true;
                }}
              >
                Pause
              </button>
              <button
                type="button"
                className="sm"
                onClick={async () => {
                  if (await ask({ title: "Cancel writing?", body: "Finished emails are kept; the rest stay unwritten.", confirmLabel: "Cancel writing" })) {
                    stop.current = "cancel";
                    cancel.current = true;
                  }
                }}
              >
                Cancel
              </button>
            </div>
          </>
        )}
        {paused && <p>Paused after the current company. Finished emails are kept; press Resume to go on.</p>}
        {!running && !paused && !data.batch && <p className="muted">Press Next: Striker reads each company's website, checks the facts, then writes each email.</p>}
        {finished && data.batch && (
          <p role="status" className="status">
            {writeSummary(data.batch.drafts)} Next: Review.
          </p>
        )}
        {message && !finished && (
          <p role={message.ok ? "status" : "alert"} className={message.ok ? "status" : "warning"}>
            {message.text}
          </p>
        )}

        <ul className="rows write-list" aria-label="Companies">
          {data.companies.map((c) => {
            const st = statusOf(c);
            const problem = st.kind === "failed_research" || st.kind === "failed_draft";
            const isSel = (picked ?? data.companies[0]?.key) === c.key;
            return (
              <li key={c.key} className={isSel ? "is-selected" : undefined}>
                <Avatar name={c.name} />
                <span className="row-main">
                  <button type="button" className="row-name" aria-pressed={isSel} onClick={() => setPicked(c.key)}>
                    {c.name}
                  </button>
                  <Chip tone={st.tone} {...(st.live ? { dot: true } : {})}>
                    {st.text}
                  </Chip>
                </span>
                {!running && (
                  <span className="row-actions">
                    {st.kind === "site_found" && (
                      <button type="button" className="sm" onClick={() => void confirmFound([c.key], []).then(refresh)}>
                        Use it
                      </button>
                    )}
                    {problem && data.key && (
                      <button type="button" className="sm" onClick={() => retry(c)}>
                        Retry
                      </button>
                    )}
                    {(problem || st.kind === "site_found") && (
                      <button type="button" className="sm" onClick={() => useTemplate(c)}>
                        Use template
                      </button>
                    )}
                    {st.kind === "needs_template" && (
                      <button type="button" className="sm" onClick={() => void openProfilePage("template")}>
                        Write your template
                      </button>
                    )}
                    {(problem || st.kind === "template_used" || st.kind === "site_found") && (
                      <button type="button" className="sm ghost" onClick={() => skip(c)}>
                        Skip
                      </button>
                    )}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      {data.companies.length > 0 && (
        <CompanyDetail
          company={data.companies.find((c) => c.key === (picked ?? data.companies[0]!.key)) ?? data.companies[0]!}
          record={data.records[(picked ?? data.companies[0]!.key)] ?? null}
          drafts={(data.batch?.drafts ?? []).filter((d) => d.company.key === (picked ?? data.companies[0]!.key))}
          status={statusOf(data.companies.find((c) => c.key === (picked ?? data.companies[0]!.key)) ?? data.companies[0]!)}
        />
      )}
      </div>
      <StepFooter back={{ href: `#${ROUTES.current("recipients")}` }} next={next} />
    </>
  );
}

/** The selected company's details (UI polish §1): website, checked facts, and each email's subject and personal line. */
function CompanyDetail({ company, record, drafts, status }: { company: ResearchCompany; record: CompanyResearch | null; drafts: readonly Draft[]; status: WriteStatus }) {
  const facts = (record?.facts ?? []).filter((f) => f.kind !== "person");
  return (
    <aside className="card pane-detail" aria-labelledby="company-h">
      <div className="hstack">
        <Avatar name={company.name} />
        <h2 id="company-h" style={{ margin: 0, flex: 1 }}>
          {company.name}
        </h2>
        <Chip tone={status.tone}>{status.text}</Chip>
      </div>
      <p className="muted">{company.domain ?? "No website"}</p>
      <h3>Facts checked</h3>
      {facts.length ? (
        <ul className="plain">
          {facts.map((f, i) => (
            <li key={i}>
              {f.text} <span className="muted small">({f.label})</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">None yet.</p>
      )}
      {drafts.length > 0 && (
        <>
          <h3>Emails</h3>
          <ul className="plain">
            {drafts.map((d) => (
              <li key={d.id}>
                <strong>{d.email}</strong>
                <div className="cell-sub">Subject: {d.subject || "not written yet"}</div>
                <div>{d.personalLine ? `“${d.personalLine}”` : d.mode === "ai" ? (d.state === "drafted" ? "Written by AI." : "Not written yet.") : d.lineDropped ? `Template only: ${d.lineDropped}` : "Template only."}</div>
              </li>
            ))}
          </ul>
        </>
      )}
    </aside>
  );
}
