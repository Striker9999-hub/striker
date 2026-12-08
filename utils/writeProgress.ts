/**
 * The Write step's plain live status per company (UX redesign §11.1):
 * Waiting → Reading website → Checking facts → Writing → Ready, or "No facts
 * found: template used". One status from the research run's events, the
 * stored research and the company's drafts. Pure.
 */
import type { Draft } from "./draftStore";
import type { RunEvent } from "./researchRun";
import type { CompanyResearch } from "./researchStore";

export type WriteKind =
  | "waiting"
  | "finding"
  | "reading"
  | "checking"
  | "checked"
  | "writing"
  | "ready"
  | "template_used"
  | "site_found"
  | "failed_research"
  | "failed_draft"
  | "needs_template"
  | "skipped";

export type WriteTone = "green" | "blue" | "yellow" | "red" | "gray";

export interface WriteStatus {
  kind: WriteKind;
  text: string;
  tone: WriteTone;
  /** Still in progress (shown with a live marker). */
  live?: true;
}

const S = (kind: WriteKind, text: string, tone: WriteTone, live?: true): WriteStatus => ({ kind, text, tone, ...(live ? { live } : {}) });

/** Template used because research found nothing usable. Thin research found a little: it has its own label. */
const WEAK = new Set(["none", "failed", "no_website", "held", "not_researched"]);

export interface StatusInput {
  /** The latest event of this run for the company. */
  event?: RunEvent | undefined;
  record?: CompanyResearch | null | undefined;
  /** This company's drafts, once the campaign has a batch. */
  drafts: readonly Draft[];
  /** The company whose email is being written right now. */
  writing: boolean;
  /** A run is going on (research or writing). */
  running: boolean;
  /** A website was found and waits for "Use it". */
  siteFound?: string | undefined;
}

export function companyStatus(i: StatusInput): WriteStatus {
  if (i.drafts.length > 0) {
    const ds = i.drafts;
    if (ds.every((d) => d.state === "skipped" || d.state === "research_later")) return S("skipped", "Skipped", "gray");
    if (i.writing) return S("writing", "Writing", "blue", true);
    if (ds.some((d) => d.state === "failed")) return S("failed_draft", "Couldn't write it", "red");
    if (ds.some((d) => d.state === "needs_template")) return S("needs_template", "Needs your template", "yellow");
    if (ds.some((d) => d.state === "pending")) return S("waiting", i.running ? "Waiting" : "Not written yet", "gray");
    if (ds.some((d) => d.templateReason === "personal" && d.state === "drafted" && !d.edited && !d.personalLine && !d.lineDropped))
      return S("waiting", i.running ? "Waiting for its personal line" : "Personal line not written yet", "gray");
    const personal = ds.some((d) => d.mode === "ai" || !!d.personalLine);
    if (!personal && ds.some((d) => d.templateReason && WEAK.has(d.templateReason))) return S("template_used", "No facts found: template used", "yellow");
    if (!personal && ds.some((d) => d.templateReason === "thin")) return S("template_used", "Few facts: template used", "yellow");
    return S("ready", "Ready", "green");
  }
  const e = i.event;
  if (e) {
    switch (e.stage) {
      case "finding":
        return S("finding", "Looking for the website", "blue", true);
      case "reading":
        return S("reading", "Reading website", "blue", true);
      case "summarising":
        return S("checking", "Checking facts", "blue", true);
      case "done":
        return S("checked", "Facts checked", "green");
      case "none":
      case "held":
      case "template":
        return S("template_used", "No facts found: template used", "yellow");
      case "failed":
        return S("failed_research", "Website didn't load", "red");
      case "found":
        return S("site_found", "Website found: check it", "yellow");
      case "not_done":
        return S("waiting", "Not done yet", "gray");
    }
  }
  if (i.siteFound) return S("site_found", `Website found: ${i.siteFound}`, "yellow");
  if (i.record?.researchedAt) {
    if (i.record.status === "ready") return S("checked", "Facts checked", "green");
    if (i.record.status === "failed") return S("failed_research", "Website didn't load", "red");
    if (i.record.status === "thin") return S("checked", "Few facts checked", "green");
    return S("template_used", "No facts found: template used", "yellow");
  }
  return S("waiting", "Waiting", "gray");
}

/** "about 2 min left", from the pace so far; null until one item is done. */
export function timeLeft(startedAtMs: number, done: number, total: number, nowMs: number): string | null {
  if (done <= 0 || total <= done) return null;
  const perItem = (nowMs - startedAtMs) / done;
  const left = Math.round((perItem * (total - done)) / 1000);
  if (left < 60) return "less than a minute left";
  const min = Math.round(left / 60);
  return `about ${min} min left`;
}

/** The plain summary at the end: "12 emails ready: 9 with a personal line, 3 template only (no facts found)." */
export function writeSummary(drafts: readonly Draft[]): string {
  const ready = drafts.filter((d) => d.state === "drafted");
  const personal = ready.filter((d) => d.mode === "ai" || !!d.personalLine).length;
  const plain = ready.length - personal;
  const noFacts = ready.filter((d) => d.mode === "template" && !d.personalLine && d.templateReason && WEAK.has(d.templateReason)).length;
  const n = (k: number, w: string) => `${k} ${w}${k === 1 ? "" : "s"}`;
  const parts: string[] = [];
  if (personal) parts.push(`${personal} with a personal line`);
  if (plain) parts.push(`${plain} template only${noFacts === 0 ? "" : noFacts === plain ? " (no facts found)" : ` (${noFacts} with no facts found)`}`);
  const other = drafts.length - ready.length;
  const tail = other ? ` ${n(other, "email")} not ready: see the companies marked below.` : "";
  return `${n(ready.length, "email")} ready${parts.length ? `: ${parts.join(", ")}` : ""}.${tail}`;
}
