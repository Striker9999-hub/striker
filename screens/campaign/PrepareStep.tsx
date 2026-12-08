/**
 * Campaign step 2 (M9 §4, U4): one button researches the companies that
 * need it (looking for missing websites too), then drafts every email (AI or
 * template, by the existing routing). Same budget, stop and resume as the
 * Research and Drafts pages; their details stay one click away.
 */
import { Section, SectionGroup } from "@/components/Section";
import { useCallback, useEffect, useRef, useState } from "react";
import { Chip, Icon, ProgressBar, StepFooter, type ChipTone, type StepNext } from "@/components/ui";
import { ROUTES } from "@/utils/appNav";
import { canTick, currentRecord, findTarget, isUndrafted, wantsResearch } from "@/utils/campaignPlan";
import { runDrafting, toDraft } from "@/utils/draftRun";
import { newBatch, saveBatch, setCurrentBatch, setUseTemplateMany, type DraftBatch } from "@/utils/draftStore";
import { openProfilePage } from "@/utils/profileStore";
import { runResearch, type RunEvent, type RunStage } from "@/utils/researchRun";
import type { ResearchCompany } from "@/utils/researchDomains";
import { STATUS_LABELS } from "@/utils/researchStore";
import { requestSiteAccess, type AccessResult } from "@/utils/siteAccess";
import { awaitingConfirmation, confirmFound, findWebsites, targetDomains } from "@/utils/websiteFinder";
import { included, loadCampaignData, plural, routedContacts, type CampaignData } from "./campaignData";

type Phase = "idle" | "research" | "draft";
type Message = { ok: boolean; text: string };

const STAGE: Record<RunStage, [ChipTone, string]> = {
  finding: ["blue", "Looking for website"],
  reading: ["blue", "Reading website"],
  summarising: ["blue", "Summarising"],
  done: ["green", "Researched"],
  held: ["yellow", "Held: check it"],
  none: ["gray", "Nothing found"],
  failed: ["red", "Failed"],
  not_done: ["gray", "Not done"],
  found: ["yellow", "Website found"],
  template: ["gray", "Template"],
};
const FINISHED = new Set<RunStage>(["done", "held", "none", "failed", "not_done", "found", "template"]);
const SHORT_LIST = 8;

/** Companies still without research that would otherwise be left out. */
const waitingCompanies = (d: CampaignData) => d.routed.filter((rc) => rc.contacts.some((c) => c.route.kind === "left_out" && c.route.reason === "not_researched")).map((rc) => rc.company);

function companyChip(c: ResearchCompany, d: CampaignData, ev: RunEvent | undefined): [ChipTone, string] {
  if (ev) return STAGE[ev.stage];
  if (!c.domain) return awaitingConfirmation(d.finds[c.key]) ? ["yellow", "Website found"] : ["gray", "Template (no website)"];
  const rec = currentRecord(c, d.records[c.key]);
  if (!rec?.researchedAt) return ["gray", "To research"];
  return [rec.status === "ready" ? "green" : rec.status === "failed" ? "red" : rec.status === "held" ? "yellow" : "gray", STATUS_LABELS[rec.status]];
}

export function PrepareStep() {
  const [data, setData] = useState<CampaignData | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [events, setEvents] = useState<Map<string, RunEvent>>(new Map());
  const [message, setMessage] = useState<Message | null>(null);
  const cancel = useRef(false);
  const refresh = useCallback(async () => {
    const d = await loadCampaignData();
    setData(d);
    return d;
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  if (!data) return <p aria-busy="true">Loading…</p>;

  const now = new Date();
  /** Companies the user sent to the template (or the setting did): not researched (D4). */
  const templated = new Set(data.routed.filter((rc) => rc.contacts.some((c) => c.route.kind === "template" && c.route.reason === "not_researched")).map((rc) => rc.company.key));
  const toResearch = data.batch ? [] : data.companies.filter((c) => !templated.has(c.key) && canTick(c, currentRecord(c, data.records[c.key])) && wantsResearch(c, currentRecord(c, data.records[c.key]), data.finds[c.key], now));
  const research = data.key ? toResearch.filter((c) => !!c.domain) : [];
  const find = toResearch.filter((c) => !c.domain);
  const possible = routedContacts(data).filter((c) => c.route.kind !== "left_out" || c.route.reason === "not_researched").length;
  const emails = Math.min(possible, data.limit);
  const waiting = waitingCompanies(data);
  /** Without a key nothing gets researched: those companies need the template, or the key. */
  const blocked = !data.batch && !data.key && waiting.length > 0;
  const undrafted = data.batch ? data.batch.drafts.filter(isUndrafted).length : 0;
  const canDraft = !!data.batch && toDraft(data.batch).length > 0 && !!data.key && data.readiness.ready;
  const found = data.companies.filter((c) => !c.domain && awaitingConfirmation(data.finds[c.key]));

  const draft = async (d: CampaignData, prefix: string, existing?: DraftBatch) => {
    let b = existing;
    if (!b) {
      const inc = included(d).slice(0, d.limit);
      if (inc.length === 0) {
        setMessage({ ok: false, text: `${prefix}No emails to prepare: everyone selected is left out.`.trim() });
        return;
      }
      b = await saveBatch(newBatch(inc, d.template));
      await setCurrentBatch(b.id);
      setData({ ...d, batch: b });
    }
    let text = prefix;
    if (toDraft(b).length > 0 && d.key && d.readiness.ready) {
      cancel.current = false;
      setPhase("draft");
      try {
        const r = await runDrafting(d.key, b.id, { cancelled: () => cancel.current, onSaved: (nb) => setData((x) => (x ? { ...x, batch: nb } : x)) });
        text += ` ${plural(r.done, "email")} drafted${r.failed ? `, ${r.failed} couldn't be drafted` : ""}.`;
        if (r.stopped === "cancelled") text += " Stopped: draft the rest with Prepare.";
        else if (r.stopped) text += ` Stopped: ${r.message ?? "Gemini didn't answer."}`;
      } finally {
        setPhase("idle");
      }
    }
    const fresh = await refresh();
    const left = fresh.batch ? fresh.batch.drafts.filter(isUndrafted).length : 0;
    setMessage({ ok: left === 0, text: (left === 0 ? `${text} Every email is ready to review.` : `${text} ${plural(left, "email")} still to draft.`).trim() });
  };

  /** Must run straight from the click: Chrome needs the gesture for its single prompt (R2, W9). */
  const prepare = () => {
    setMessage(null);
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
        cancel.current = false;
        setPhase("research");
        setEvents(new Map());
        const onEvent = (e: RunEvent) => setEvents((m) => new Map(m).set(e.key, e));
        const run = [...research];
        try {
          if (targets.length > 0) {
            const f = await findWebsites(targets, { useExact: data.useExact, onEvent, cancelled: () => cancel.current });
            for (const u of f.used) {
              const c = find.find((x) => x.key === u.key);
              if (c) run.push({ ...c, domain: u.domain, source: "override" });
            }
            if (f.found.length) prefix += `${plural(f.found.length, "website")} found for you to confirm. `;
          }
          if (run.length > 0 && data.key && !cancel.current) {
            const r = await runResearch(data.key, run, { onEvent, cancelled: () => cancel.current });
            prefix += `${plural(r.done.length, "company", "companies")} researched${r.failed.length ? `, ${r.failed.length} failed` : ""}.`;
            if (r.stopped && r.stopped !== "cancelled") prefix += ` Stopped: ${r.message ?? "Gemini didn't answer."}`;
          }
        } finally {
          setPhase("idle");
        }
      }
      const fresh = await refresh();
      setEvents(new Map());
      const still = waitingCompanies(fresh);
      if (cancel.current || still.length > 0) {
        setMessage({
          ok: false,
          text: `${prefix} ${plural(still.length, "company", "companies")} not researched yet. Prepare again to continue, or use your template for them.`.trim(),
        });
        return;
      }
      await draft(fresh, prefix);
    });
  };

  const running = phase !== "idle";
  const progress =
    phase === "draft" && data.batch
      ? { done: data.batch.drafts.length - data.batch.drafts.filter(isUndrafted).length, total: data.batch.drafts.length, label: "Drafting emails" }
      : { done: [...events.values()].filter((e) => FINISHED.has(e.stage)).length, total: Math.max(events.size, research.length + find.length), label: "Researching companies" };
  const shown = data.companies.slice(0, SHORT_LIST);
  const ready = data.batch ? data.batch.drafts.filter((d) => d.state === "drafted").length : 0;
  const review = `#${ROUTES.current("review")}`;
  const next: StepNext = running
    ? ready > 0
      ? { label: `Next: Review ${plural(ready, "ready email")}`, href: review }
      : { label: "Writing…", busy: true }
    : data.batch && undrafted === 0
      ? { label: `Next: Review ${plural(data.batch.drafts.length, "email")}`, href: review }
      : data.batch
        ? {
            label: `Next: Write ${plural(toDraft(data.batch).length, "email")}`,
            onClick: prepare,
            ...(canDraft ? {} : { blocked: !data.key ? "Add your AI key in Settings to write the rest, or use your template for them." : "Finish Your email in Settings first: AI emails need it." }),
          }
        : {
            label: `Next: Write ${plural(emails, "email")}`,
            onClick: prepare,
            ...(emails === 0
              ? { blocked: "Nobody is in this campaign yet: go back and tick a list." }
              : blocked
                ? { blocked: "These companies need your AI key (Settings) or your template: choose “Use template” above." }
                : {}),
          };

  return (
    <SectionGroup name="prepare">
      {!data.readiness.ready && (
        <p className="notice" role="note">
          AI drafts need your profile, sample email and preferences; until then only template emails get drafted.{" "}
          <button type="button" className="link" onClick={() => void openProfilePage()}>
            Open profile
          </button>
        </p>
      )}
      {!data.template && (
        <p className="notice" role="note">
          No email template yet: companies with little information can't get an email until you save one.{" "}
          <button type="button" className="link" onClick={() => void openProfilePage("template")}>
            Write a template
          </button>
        </p>
      )}
      <Section
        className="card"
        storeKey="prepare"
        title={
          <>
            <Icon name="bolt" /> Prepare
          </>
        }
      >
        {data.batch ? (
          <p className="muted">
            {undrafted === 0 ? `All ${plural(data.batch.drafts.length, "email")} are drafted.` : `${plural(undrafted, "email")} of ${data.batch.drafts.length} still to draft.`}
          </p>
        ) : (
          <p className="muted">
            {research.length + find.length > 0
              ? `Researches ${plural(research.length, "company", "companies")}${find.length ? ` and looks for ${plural(find.length, "website")}` : ""}, then drafts each email.`
              : "Research is up to date: drafts each email."}
          </p>
        )}
        {blocked && (
          <div className="notice" role="note">
            {plural(waiting.length, "company", "companies")} can't be researched without your Gemini API key (<a href={`#${ROUTES.settings}`}>Settings</a>).{" "}
            <button
              type="button"
              className="link"
              onClick={() =>
                void setUseTemplateMany(
                  waiting.map((c) => c.key),
                  true,
                ).then(refresh)
              }
            >
              Use template for {waiting.length === 1 ? "it" : "them"}
            </button>
          </div>
        )}
        {!blocked && !data.batch && waiting.length > 0 && message && !message.ok && (
          <p>
            <button
              type="button"
              className="link"
              onClick={() =>
                void setUseTemplateMany(
                  waiting.map((c) => c.key),
                  true,
                ).then(refresh)
              }
            >
              Use template for {plural(waiting.length, "unresearched company", "unresearched companies")}
            </button>
          </p>
        )}
        {running ? (
          <>
            <ProgressBar value={progress.done} max={progress.total} label={progress.label} />
            <p className="muted" aria-live="polite">
              {progress.label}: {progress.done} of {progress.total}
            </p>
            <button type="button" onClick={() => (cancel.current = true)}>
              Stop after this {phase === "draft" ? "email" : "company"}
            </button>
          </>
        ) : null}
        {message && (
          <p role={message.ok ? "status" : "alert"} className={message.ok ? "status" : "warning"}>
            {message.text}
          </p>
        )}
      </Section>
      {found.length > 0 && (
        <Section className="card" storeKey="found" title={`${plural(found.length, "website")} found`}>
          <ul className="plain">
            {found.map((c) => (
              <li key={c.key}>
                {c.name} → {data.finds[c.key]!.match!.domain}
              </li>
            ))}
          </ul>
          <p className="muted">{data.batch ? "This campaign uses your template for them; confirmed websites are researched next time." : "Confirm to research them; otherwise they get your template."}</p>
          <button
            type="button"
            onClick={() =>
              void confirmFound(
                found.map((c) => c.key),
                [],
              ).then(refresh)
            }
          >
            Confirm all
          </button>
        </Section>
      )}
      <Section title="Companies">
        <ul className="rows" aria-label="Companies">
          {shown.map((c) => {
            const [tone, text] = companyChip(c, data, events.get(c.key));
            return (
              <li key={c.key}>
                <strong style={{ flex: 1 }}>{c.name}</strong>
                <span className="muted">{plural(c.contacts.length, "contact")}</span>
                <Chip tone={tone}>{text}</Chip>
              </li>
            );
          })}
        </ul>
        {data.companies.length > SHORT_LIST && <p className="muted">and {data.companies.length - SHORT_LIST} more.</p>}
        <p>
          <a href={`#${ROUTES.research}`}>Research details</a> · <a href={`#${ROUTES.drafts}`}>Draft details</a>
        </p>
      </Section>
      <StepFooter back={{ href: `#${ROUTES.current("recipients")}` }} next={next} />
    </SectionGroup>
  );
}
