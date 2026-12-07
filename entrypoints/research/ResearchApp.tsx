/**
 * Research page (M5 design §1–§8). Companies come from contacts selected
 * for campaigns, grouped by domain. One Chrome prompt per run for the
 * ticked companies (R2); the page must stay open while research runs.
 */
import { openApp, ROUTES } from "@/utils/appNav";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { loadAllContacts, openContactsPage, type Contact, type ContactList } from "@/utils/contacts";
import { estimate, estimateText, loadBudget, loadUsage, nextReset, type Estimate, type Usage } from "@/utils/geminiUsage";
import { HOLD_MESSAGES } from "@/utils/identity";
import { companiesWithKeptPages } from "@/utils/researchPages";
import { groupCompanies, NO_DOMAIN_MESSAGES, typedWebsiteDomain, type GroupableContact, type ResearchCompany, type WebsiteOverrides } from "@/utils/researchDomains";
import { runResearch, type RunEvent, type RunResult } from "@/utils/researchRun";
import {
  addNote,
  clearOverride,
  confirmHeld,
  isStale,
  loadOverrides,
  loadResearch,
  NOTE_LIMIT,
  removeNote,
  setOverride,
  STALE_DAYS,
  STATUS_LABELS,
  type CompanyResearch,
} from "@/utils/researchStore";
import { DROP_MESSAGES, FACT_KIND_LABELS, type DropReason, type Fact } from "@/utils/researchSummary";
import { loadGeminiKey } from "@/utils/settings";
import { requestsLine } from "@/utils/requestsLine";
import { openDraftsPage } from "@/utils/draftStore";
import { requestSiteAccess, type AccessResult } from "@/utils/siteAccess";
import { orderItems, type ListOrder } from "@/utils/listOrder";
import { ListOrderSelect } from "@/components/ListOrderSelect";
import { FIND_RESULT_TEXT, notSearched, type CandidateOutcome } from "@/utils/findWebsite";
import {
  awaitingConfirmation,
  confirmFound,
  findWebsites,
  isFreshFind,
  loadFinds,
  loadUseExactMatches,
  targetDomains,
  type FindRunResult,
  type FindTarget,
  type WebsiteFind,
} from "@/utils/websiteFinder";

interface Data {
  lists: ContactList[];
  contacts: { list: ContactList; contact: Contact }[];
  overrides: WebsiteOverrides;
  records: Record<string, CompanyResearch | null>;
  key: string;
  usage: Usage;
  budget: number;
  /** Companies whose pages from a failed try are still kept: no new site access needed. */
  kept: Set<string>;
  /** Looking for websites (M5.1). */
  finds: Record<string, WebsiteFind>;
  useExact: boolean;
  /** "listId:contactId" → the contact's location, for the country ending. */
  locations: Map<string, string | undefined>;
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function toGroupable({ list, contact }: { list: ContactList; contact: Contact }): GroupableContact {
  const g: GroupableContact = { listId: list.id, id: contact.id, email: contact.email };
  for (const k of ["company", "website", "firstName", "lastName", "fullName", "title"] as const) if (contact[k]) g[k] = contact[k];
  return g;
}

/** The saved research, when it's for the company's current domain. */
function currentRecord(c: ResearchCompany, rec: CompanyResearch | null | undefined): CompanyResearch | null {
  return rec && rec.domain === c.domain ? rec : null;
}

/** No website from the list, but one can be looked for (M5.1). */
const findable = (c: ResearchCompany) => notSearched(c) === null;

/**
 * Ticked by default: has a website and is not researched, failed, stale, or
 * a held company the user confirmed; or no website, and none looked for in
 * the last 30 days.
 */
function wantsResearch(c: ResearchCompany, rec: CompanyResearch | null, find: WebsiteFind | undefined, now: Date): boolean {
  if (!c.domain) return findable(c) && !(find && isFreshFind(find, now));
  if (!rec || !rec.researchedAt || rec.status === "failed") return true;
  if (rec.status === "held") return !!rec.userConfirmed;
  return isStale(rec, now);
}

const canTick = (c: ResearchCompany, rec: CompanyResearch | null) => (c.domain ? !(rec?.status === "held" && !rec.userConfirmed) : findable(c));

/** "Status" order: what needs you first (held, failed), then to do, then thin or template, then ready. */
function researchRank(c: ResearchCompany, rec: CompanyResearch | null, find: WebsiteFind | undefined): number {
  if (!c.domain) return findable(c) && (!find || awaitingConfirmation(find)) ? 1 : 2;
  if ((rec?.status === "held" && !rec.userConfirmed) || rec?.status === "failed") return 0;
  if (!rec || !rec.researchedAt || rec.status === "held" || isStale(rec)) return 1;
  return rec.status === "ready" ? 3 : 2;
}

const findTarget = (c: ResearchCompany, locations: Map<string, string | undefined>): FindTarget => ({
  company: { key: c.key, name: c.name },
  locations: c.contacts.map((x) => locations.get(`${x.listId}:${x.contactId}`)),
});

function runButtonLabel(research: number, find: number): string {
  if (research && find) return `Research ${plural(research, "company", "companies")} and look for ${plural(find, "website")}`;
  if (find) return `Look for ${plural(find, "website")}`;
  return `Research ${plural(research, "company", "companies")}`;
}

export function ResearchApp() {
  const [data, setData] = useState<Data | null>(null);
  const [listFilter, setListFilter] = useState("all");
  const [order, setOrder] = useState<ListOrder>("csv");
  /** The user's own ticks and unticks; everything else follows wantsResearch. */
  const [manual, setManual] = useState<Map<string, boolean>>(new Map());
  /** The estimate and the ticks it was made for (shown only while they still match). */
  const [estFor, setEstFor] = useState<{ e: Estimate; companies: number; contacts: number } | null>(null);
  const [running, setRunning] = useState(false);
  const [events, setEvents] = useState<Map<string, RunEvent>>(new Map());
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const cancel = useRef(false);

  const refresh = useCallback(async () => {
    const [all, overrides, key, usage, budget, finds, useExact] = await Promise.all([
      loadAllContacts(),
      loadOverrides(),
      loadGeminiKey(),
      loadUsage(),
      loadBudget(),
      loadFinds(),
      loadUseExactMatches(),
    ]);
    const contacts = all.filter((x) => x.contact.selected);
    const lists = [...new Map(all.map((x) => [x.list.id, x.list])).values()];
    const companies = groupCompanies(contacts.map(toGroupable), overrides);
    const records: Record<string, CompanyResearch | null> = {};
    await Promise.all(companies.map(async (c) => (records[c.key] = await loadResearch(c.key))));
    const kept = await companiesWithKeptPages(companies);
    const locations = new Map(contacts.map((x) => [`${x.list.id}:${x.contact.id}`, x.contact.location]));
    setData({ lists, contacts, overrides, records, key, usage, budget, kept, finds, useExact, locations });
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const companies = useMemo(() => {
    if (!data) return [];
    const contacts = listFilter === "all" ? data.contacts : data.contacts.filter((x) => x.list.id === listFilter);
    return groupCompanies(contacts.map(toGroupable), data.overrides);
  }, [data, listFilter]);

  /** As shown: CSV order by default (companies come grouped in CSV order). */
  const shown = useMemo(
    () => orderItems(companies, order, { name: (c) => c.name, status: (c) => researchRank(c, currentRecord(c, data?.records[c.key]), data?.finds[c.key]) }),
    [companies, order, data],
  );

  const isTicked = useCallback(
    (c: ResearchCompany) => {
      const rec = currentRecord(c, data?.records[c.key]);
      if (!canTick(c, rec)) return false;
      return manual.get(c.key) ?? wantsResearch(c, rec, data?.finds[c.key], new Date());
    },
    [data, manual],
  );
  const forget = (keys: readonly string[]) =>
    setManual((m) => {
      const n = new Map(m);
      keys.forEach((k) => n.delete(k));
      return n;
    });

  const ticked = useMemo(() => companies.filter(isTicked), [companies, isTicked]);
  /** Companies to research (they have a website) and to look for a website (M5.1). */
  const chosen = useMemo(() => ticked.filter((c) => !!c.domain), [ticked]);
  const toFind = useMemo(() => ticked.filter((c) => !c.domain), [ticked]);
  const contactsInChosen = chosen.reduce((n, c) => n + c.contacts.length, 0);

  useEffect(() => {
    let current = true;
    void estimate({ companies: chosen.length, contactsToDraft: contactsInChosen }).then((e) => {
      if (current) setEstFor({ e, companies: chosen.length, contacts: contactsInChosen });
    });
    return () => {
      current = false;
    };
  }, [chosen.length, contactsInChosen, data]);

  const est = estFor && estFor.companies === chosen.length && estFor.contacts === contactsInChosen ? estFor.e : null;

  if (!data) return <main className="wide" aria-busy="true">Loading…</main>;

  const held = companies.filter((c) => {
    const r = currentRecord(c, data.records[c.key]);
    return r?.status === "held" && !r.userConfirmed;
  });

  const found = companies.filter((c) => !c.domain && awaitingConfirmation(data.finds[c.key]));

  /**
   * One run: look for websites, then research. Must be called straight from
   * a click: Chrome needs the user gesture for its single prompt (R2, W9).
   */
  const startRun = (research: ResearchCompany[], find: ResearchCompany[], prefix = "") => {
    setMessage(null);
    const targets = find.map((c) => findTarget(c, data.locations));
    // Companies with pages kept from a failed try need no site access.
    const needAccess = [...research.filter((c) => !data.kept.has(c.key)).map((c) => c.domain!), ...targets.flatMap(targetDomains)];
    const asked: Promise<AccessResult> = needAccess.length > 0 ? requestSiteAccess(needAccess) : Promise.resolve({ ok: true });
    void asked.then(async (access) => {
      if (!access.ok) {
        setMessage({ ok: false, text: `${prefix}${access.message}` });
        return;
      }
      cancel.current = false;
      setRunning(true);
      setEvents(new Map());
      const onEvent = (e: RunEvent) => setEvents((m) => new Map(m).set(e.key, e));
      let f: FindRunResult | null = null;
      let r: RunResult | null = null;
      const run = [...research];
      try {
        if (targets.length > 0) {
          f = await findWebsites(targets, { useExact: data.useExact, onEvent, cancelled: () => cancel.current });
          // Setting on: exact matches are researched in this run, with the access already given.
          for (const u of f.used) {
            const c = find.find((x) => x.key === u.key);
            if (c) run.push({ ...c, domain: u.domain, source: "override" });
          }
        }
        if (run.length > 0 && data.key && !cancel.current) r = await runResearch(data.key, run, { onEvent, cancelled: () => cancel.current });
      } finally {
        setRunning(false);
      }
      const parts = [f ? findSummary(f) : "", r ? runSummary(r).text : ""].filter(Boolean);
      if (f && f.used.length > 0 && !data.key) parts.push("Add your Gemini API key in Settings to research the websites found.");
      setMessage({ ok: (r ? runSummary(r).ok : true) && (!f || f.noAccess.length === 0), text: prefix + parts.join(" ") });
      // Done companies go back to the default (fresh, so unticked); failed and
      // not-done ones are ticked for the next try.
      const again = new Set([...(r?.failed ?? []), ...(r?.notDone ?? []), ...(f?.noAccess ?? []), ...(f?.notDone ?? [])]);
      setManual((m) => {
        const n = new Map(m);
        for (const c of [...research, ...find]) {
          if (again.has(c.key)) n.set(c.key, true);
          else n.delete(c.key);
        }
        return n;
      });
      await refresh();
      setEvents(new Map());
    });
  };

  const onResearch = () => startRun([...chosen], [...toFind]);

  /** W2: ticked rows become the website and are researched now; unticked ones get the template. */
  const onConfirmFound = (keep: ResearchCompany[], drop: ResearchCompany[]) => {
    const research = keep.map((c) => ({ ...c, domain: data.finds[c.key]!.match!.domain, source: "override" as const }));
    // Asked from the click, before saving (Chrome needs the gesture).
    const asked: Promise<AccessResult> = research.length > 0 && data.key ? requestSiteAccess(research.map((c) => c.domain)) : Promise.resolve({ ok: false, reason: "nothing_to_ask", message: "" });
    void confirmFound(
      keep.map((c) => c.key),
      drop.map((c) => c.key),
    ).then(async () => {
      const saved = keep.length ? `${plural(keep.length, "website")} saved. ` : "";
      const access = await asked;
      if (research.length === 0 || !data.key || !access.ok) {
        setMessage({
          ok: research.length === 0 || !data.key || access.ok,
          text: `${saved}${drop.length ? `${plural(drop.length, "company", "companies")} will get your template. ` : ""}${research.length && !data.key ? "Add your Gemini API key in Settings, then research them." : research.length && !access.ok ? `${access.message} They're ticked for the next run.` : ""}`.trim(),
        });
        await refresh();
        return;
      }
      cancel.current = false;
      setRunning(true);
      let r: RunResult;
      try {
        r = await runResearch(data.key, research, { onEvent: (e) => setEvents((m) => new Map(m).set(e.key, e)), cancelled: () => cancel.current });
      } finally {
        setRunning(false);
      }
      const s = runSummary(r);
      setMessage({ ok: s.ok, text: `${saved}${s.text}` });
      await refresh();
      setEvents(new Map());
    });
  };

  const toggle = (key: string, on: boolean) => setManual((m) => new Map(m).set(key, on));

  return (
    <main className="wide">
      <h1>Company research</h1>
      <p className="muted">
        Striker reads public pages of the companies of contacts selected for campaigns, then asks Gemini to summarise them with quotes. Research is
        saved in this browser and reused for every contact at the same company.
      </p>
      <UsageLine usage={data.usage} budget={data.budget} />
      {data.contacts.length === 0 ? (
        <section aria-labelledby="none-h">
          <h2 id="none-h">No contacts selected</h2>
          <p>Import a contact list and select contacts for campaigns first.</p>
          <button type="button" className="primary" onClick={() => void openContactsPage()}>
            Open contacts
          </button>
        </section>
      ) : (
        <>
          {found.length > 0 && <FoundSection companies={found} finds={data.finds} disabled={running} onConfirm={onConfirmFound} />}
          {held.length > 0 && <HeldSection companies={held} records={data.records} onChanged={refresh} onConfirmed={forget} />}
          <section aria-labelledby="companies-h">
            <h2 id="companies-h">Companies</h2>
            {data.lists.length > 1 && (
              <label>
                List{" "}
                <select value={listFilter} onChange={(e) => setListFilter(e.target.value)}>
                  <option value="all">All lists</option>
                  {data.lists.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <ListOrderSelect value={order} onChange={setOrder} />
            <ul className="lists research">
              {shown.map((c) => (
                <CompanyRow
                  key={c.key}
                  company={c}
                  record={data.records[c.key] ?? null}
                  find={data.finds[c.key]}
                  ticked={isTicked(c)}
                  onTick={(on) => toggle(c.key, on)}
                  event={events.get(c.key)}
                  disabled={running}
                  onChanged={refresh}
                />
              ))}
            </ul>
          </section>
          <section aria-labelledby="run-h">
            <h2 id="run-h">Research</h2>
            <p className="muted">
              Done researching?{" "}
              <button type="button" className="link" onClick={() => void openDraftsPage()}>
                Draft emails
              </button>
            </p>
            {est && chosen.length > 0 && (
              <div className="notice" aria-label="Estimate">
                {estimateText(est, { companies: chosen.length, contactsToDraft: contactsInChosen }).map((line) => (
                  <p key={line}>{line}</p>
                ))}
                {!est.researchFits && (
                  <p className="warning">
                    That's more than the {plural(est.left, "request")} left today. Research stops at your budget; the rest can continue after the reset (
                    {nextReset(new Date()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} your time).
                  </p>
                )}
              </div>
            )}
            {toFind.length > 0 && (
              <p className="muted">
                {plural(toFind.length, "company", "companies")} without a website: Striker will look for {toFind.length === 1 ? "its" : "theirs"} from the
                company name (homepages only, no Gemini requests).{" "}
                {data.useExact ? "Exact matches are used and researched without asking (Settings)." : "Exact matches are listed for you to confirm; anything else gets your template."}
              </p>
            )}
            {!data.key && chosen.length > 0 && (
              <p className="warning">
                Add your Gemini API key in{" "}
                <button type="button" className="link" onClick={() => void openApp(ROUTES.settings)}>
                  Settings
                </button>{" "}
                first.
              </p>
            )}
            <div className="row">
              <button type="button" className="primary" disabled={running || ticked.length === 0 || (!data.key && chosen.length > 0)} onClick={onResearch}>
                {runButtonLabel(chosen.length, toFind.length)}
              </button>
              {running && (
                <button type="button" onClick={() => (cancel.current = true)}>
                  Stop after this company
                </button>
              )}
            </div>
            {running && <p className="muted">Keep this page open while research runs. Each company is saved as soon as it's done.</p>}
            <p className="muted">
              Chrome will ask once to let Striker read these sites. Striker gives each site's access back as soon as its pages are read, and never
              reads LinkedIn or other social or job sites.
            </p>
            {message && (
              <p role={message.ok ? "status" : "alert"} className={message.ok ? "status" : "error"}>
                {message.text}
              </p>
            )}
          </section>
        </>
      )}
    </main>
  );
}

function runSummary(r: RunResult): { ok: boolean; text: string } {
  const parts = [`${plural(r.done.length, "company", "companies")} researched`];
  if (r.held.length) parts.push(`${r.held.length} held for you to check`);
  if (r.none.length) parts.push(`${r.none.length} with nothing found`);
  if (r.failed.length) parts.push(`${r.failed.length} failed and stay ticked to try again`);
  let text = `${parts.join(", ")}.`;
  if (r.stopped === "cancelled") text += ` Stopped: ${plural(r.notDone.length, "company", "companies")} not done.`;
  else if (r.stopped) text += ` Stopped: ${r.message ?? "Gemini didn't answer."} ${plural(r.notDone.length, "company", "companies")} not done; they stay ticked for next time.`;
  const requests = requestsLine(r);
  if (requests) text += ` ${requests}`;
  return { ok: (!r.stopped || r.stopped === "cancelled") && r.failed.length === 0, text };
}

function findSummary(f: FindRunResult): string {
  const parts: string[] = [];
  if (f.found.length) parts.push(`${plural(f.found.length, "website")} found for you to confirm`);
  if (f.used.length) parts.push(`${plural(f.used.length, "website")} found and used`);
  if (f.template.length) parts.push(`${plural(f.template.length, "company", "companies")} without a clear match get your template`);
  if (f.noAccess.length) parts.push(`${f.noAccess.length} not checked (no access) and stay ticked`);
  if (f.notDone.length) parts.push(`${f.notDone.length} not looked for yet`);
  return parts.length ? `Websites: ${parts.join(", ")}.` : "";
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

/** A company without a website: what happened when Striker looked (M5.1). */
function noWebsiteText(c: ResearchCompany, find: WebsiteFind | undefined): string {
  if (c.problem === "set_to_none") return "No website (your choice) · template";
  const why = notSearched(c);
  if (why === "common") return FIND_RESULT_TEXT.common;
  if (why) return "No website · template";
  if (!find) return "No website · Striker will look for it";
  if (find.result === "exact") return awaitingConfirmation(find) ? `Found ${find.match!.domain} · confirm above` : "Not used (unticked) · template";
  return FIND_RESULT_TEXT[find.result];
}

function statusText(c: ResearchCompany, rec: CompanyResearch | null, event: RunEvent | undefined, find?: WebsiteFind): string {
  if (event) {
    const stage = { reading: "Reading the site…", summarising: "Summarising…", done: "Done", held: "Held", none: "Nothing found", failed: "Failed", not_done: "Not done", finding: "Looking for its website…", found: "Website found", template: "Template" }[event.stage];
    return event.message ? `${stage}: ${event.message}` : stage;
  }
  if (!c.domain) return noWebsiteText(c, find);
  if (!rec || !rec.researchedAt) return "Not researched";
  if (rec.status === "held") return rec.userConfirmed ? "Held · confirmed by you, research again to finish" : "Held";
  return `${STATUS_LABELS[rec.status]} · ${shortDate(rec.researchedAt)}${isStale(rec) ? " · stale" : ""}`;
}

function CompanyRow(props: {
  company: ResearchCompany;
  record: CompanyResearch | null;
  find: WebsiteFind | undefined;
  ticked: boolean;
  onTick: (on: boolean) => void;
  event: RunEvent | undefined;
  disabled: boolean;
  onChanged: () => Promise<void>;
}) {
  const { company: c, record, event } = props;
  const rec = currentRecord(c, record);
  const id = useId();
  const tickable = canTick(c, rec);
  return (
    <li>
      <div className="company-head">
        <label className="inline">
          <input type="checkbox" checked={props.ticked} disabled={!tickable || props.disabled} onChange={(e) => props.onTick(e.target.checked)} />
          <strong>{c.name}</strong>
        </label>{" "}
        <span className="muted">
          {c.domain ?? "no website"} · {plural(c.contacts.length, "contact")}
        </span>{" "}
        <span className="tag" id={`${id}-status`}>
          {statusText(c, rec, event, props.find)}
        </span>
      </div>
      <details>
        <summary>Details</summary>
        <CompanyDetails company={c} record={record} current={rec} find={props.find} onChanged={props.onChanged} />
      </details>
    </li>
  );
}

function CompanyDetails({
  company: c,
  record,
  current,
  find,
  onChanged,
}: {
  company: ResearchCompany;
  record: CompanyResearch | null;
  current: CompanyResearch | null;
  find?: WebsiteFind | undefined;
  onChanged: () => Promise<void>;
}) {
  const id = useId();
  const [note, setNote] = useState("");
  const notes = record?.facts.filter((f) => f.origin === "own") ?? [];
  const found = current && current.status !== "held" ? current.facts.filter((f) => f.origin === "research") : [];
  const byLabel = (l: Fact["label"]) => found.filter((f) => f.label === l);
  const names = new Map(c.contacts.map((x) => [x.email, x.name || x.email]));
  return (
    <div className="company-details">
      {!c.domain && c.problem && <p className="muted">{NO_DOMAIN_MESSAGES[c.problem]}</p>}
      {!c.domain && notSearched(c) === "common" && (
        <p className="muted">"{c.name}" is made of everyday words, so a homepage showing it could belong to anyone. Striker doesn't look for its website; add one if you know it.</p>
      )}
      {!c.domain && find && find.candidates.length > 0 && (
        <p className="muted">
          Looked for its website {shortDate(find.checkedAt)}: {find.candidates.map((x) => `${x.domain} (${CANDIDATE_TEXT[x.outcome]})`).join(", ")}. Tick it to look again.
        </p>
      )}
      {c.mismatch && <p className="warning">A contact's website and work email point at different domains. Check this is the right company.</p>}
      {current?.status === "none" && current.note && <p className="muted">Nothing found: {current.note}</p>}
      {current?.status === "failed" && (
        <p className="warning">
          Research failed: {current.note ?? "something went wrong."} It stays ticked; click Research to try again.
        </p>
      )}
      {current?.status === "thin" && <p className="muted">Thin research: drafts for these contacts will stay close to the few facts there are. Add a note, or try a different website.</p>}
      {current && isStale(current) && <p className="warning">Researched over {STALE_DAYS} days ago. Tick it and research again to refresh.</p>}
      {current?.identity && <p className="muted">Right company: checked by {current.identity}.</p>}
      {(["confirmed", "inferred", "unknown"] as const).map((l) =>
        byLabel(l).length ? (
          <div key={l}>
            <h3>{{ confirmed: "Confirmed", inferred: "Inferred", unknown: "Unknown" }[l]}</h3>
            <ul className="facts-list">
              {byLabel(l).map((f, i) => (
                <FactItem key={i} fact={f} contactName={f.about ? names.get(f.about) : undefined} />
              ))}
            </ul>
          </div>
        ) : null,
      )}
      {current?.dropped && <p className="muted">{droppedText(current.dropped)}</p>}
      {current && current.pages.length > 0 && (
        <p className="muted">
          Pages read:{" "}
          {current.pages.map((p, i) => (
            <span key={p.url}>
              {i > 0 && ", "}
              <a href={p.url} target="_blank" rel="noopener noreferrer">
                {p.title || new URL(p.url).pathname}
              </a>
            </span>
          ))}
          {current.careersElsewhere && ` · Careers page hosted on ${current.careersElsewhere} (not read).`}
        </p>
      )}
      <h3>Your notes</h3>
      {notes.length === 0 ? (
        <p className="muted">None yet.</p>
      ) : (
        <ul className="facts-list">
          {notes.map((n) => (
            <li key={n.text}>
              <span className="tag">Your note</span> {n.text}{" "}
              <button type="button" className="link" onClick={() => void removeNote(c.key, n.text).then(onChanged)}>
                Remove note
              </button>
            </li>
          ))}
        </ul>
      )}
      <label htmlFor={`${id}-note`}>Add a note about {c.name}</label>
      <textarea id={`${id}-note`} rows={2} maxLength={NOTE_LIMIT} value={note} onChange={(e) => setNote(e.target.value)} />
      <button
        type="button"
        disabled={!note.trim()}
        onClick={() =>
          void addNote({ key: c.key, domain: c.domain, name: c.name }, note).then(async () => {
            setNote("");
            await onChanged();
          })
        }
      >
        Add note
      </button>
      <WebsiteForm company={c} onChanged={onChanged} />
      {record && record.domain !== c.domain && record.researchedAt && <p className="muted">Earlier research for {record.domain ?? "another website"} isn't used.</p>}
    </div>
  );
}

const CANDIDATE_TEXT: Record<CandidateOutcome, string> = {
  exact: "exact match",
  uncertain: "uncertain match",
  failed_check: "not this company",
  unreachable: "no site",
};

function droppedText(d: Partial<Record<DropReason, number>>): string {
  const total = Object.values(d).reduce((n, v) => n + (v ?? 0), 0);
  const parts = (Object.entries(d) as [DropReason, number][]).map(([k, v]) => `${v} ${DROP_MESSAGES[k]}`);
  return `${plural(total, "fact")} from Gemini dropped: ${parts.join(", ")}.`;
}

function FactItem({ fact: f, contactName }: { fact: Fact; contactName?: string | undefined }) {
  return (
    <li>
      <span className="tag">{FACT_KIND_LABELS[f.kind]}</span> {f.text}
      {f.reason && <span className="muted"> ({f.reason})</span>}
      {contactName && <span className="muted"> · about {contactName}</span>}
      {f.quote && (
        <div className="muted">
          “{f.quote}”
          {f.url && (
            <>
              {" — "}
              <a href={f.url} target="_blank" rel="noopener noreferrer">
                {new URL(f.url).hostname + new URL(f.url).pathname}
              </a>
            </>
          )}
          {f.publishedAt && ` · published ${shortDate(f.publishedAt)}`}
          {f.retrievedAt && ` · read ${shortDate(f.retrievedAt)}`}
        </div>
      )}
    </li>
  );
}

function WebsiteForm({ company: c, onChanged }: { company: ResearchCompany; onChanged: () => Promise<void> }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    const r = typedWebsiteDomain(value);
    if (!r.ok) return setError(r.message);
    await setOverride(c.key, r.domain);
    setOpen(false);
    setValue("");
    setError(null);
    await onChanged();
  };
  return (
    <div className="row">
      {open ? (
        <div>
          <label htmlFor={`${id}-site`}>Website for {c.name}</label>
          <input id={`${id}-site`} type="text" value={value} placeholder="acme.com" aria-invalid={!!error} onChange={(e) => setValue(e.target.value)} />
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button type="button" className="primary" onClick={() => void save()}>
            Save website
          </button>{" "}
          <button type="button" onClick={() => setOpen(false)}>
            Cancel
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setOpen(true)}>
          {c.domain ? "Use a different website" : "Add a website"}
        </button>
      )}
      {c.source === "override" || c.problem === "set_to_none" ? (
        <button type="button" onClick={() => void clearOverride(c.key).then(onChanged)}>
          Use the list's website
        </button>
      ) : (
        c.domain && (
          <button type="button" onClick={() => void setOverride(c.key, null).then(onChanged)}>
            No website
          </button>
        )
      )}
    </div>
  );
}

/** W2: one list per run of exact matches, all ticked; "Confirm all" saves the ticked ones. */
function FoundSection(props: {
  companies: ResearchCompany[];
  finds: Record<string, WebsiteFind>;
  disabled: boolean;
  onConfirm: (keep: ResearchCompany[], drop: ResearchCompany[]) => void;
}) {
  const { companies, finds } = props;
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const keep = companies.filter((c) => !unticked.has(c.key));
  const drop = companies.filter((c) => unticked.has(c.key));
  return (
    <section aria-labelledby="found-h">
      <h2 id="found-h">Found websites</h2>
      <p className="muted">
        Striker found these websites by the exact company name. Ticked ones become the company's website and are researched; unticked ones get your
        template. You can also ignore this list: until you confirm, these contacts get your template.
      </p>
      <ul className="lists">
        {companies.map((c) => {
          const m = finds[c.key]!.match!;
          return (
            <li key={c.key}>
              <label className="inline">
                <input
                  type="checkbox"
                  checked={!unticked.has(c.key)}
                  onChange={(e) =>
                    setUnticked((s) => {
                      const n = new Set(s);
                      if (e.target.checked) n.delete(c.key);
                      else n.add(c.key);
                      return n;
                    })
                  }
                />
                <strong>{c.name}</strong>
              </label>{" "}
              <a href={`https://${m.domain}/`} target="_blank" rel="noopener noreferrer">
                {m.domain}
              </a>{" "}
              <span className="muted">
                · homepage shows "{m.matched}"{m.title && m.title !== m.matched ? ` · title "${m.title}"` : ""} · {plural(c.contacts.length, "contact")}
              </span>
            </li>
          );
        })}
      </ul>
      <button type="button" className="primary" disabled={props.disabled} onClick={() => props.onConfirm(keep, drop)}>
        Confirm all{drop.length ? ` (${keep.length} of ${companies.length})` : ""}
      </button>
    </section>
  );
}

function HeldSection(props: { companies: ResearchCompany[]; records: Record<string, CompanyResearch | null>; onChanged: () => Promise<void>; onConfirmed: (keys: string[]) => void }) {
  const { companies, records, onChanged } = props;
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [note, setNote] = useState<string | null>(null);
  const confirm = async (keys: string[]) => {
    const n = await confirmHeld(keys);
    props.onConfirmed(keys);
    setChecked(new Set());
    setNote(`${plural(n, "company", "companies")} confirmed. ${n === 1 ? "It's" : "They're"} ticked for the next research run.`);
    await onChanged();
  };
  return (
    <section aria-labelledby="held-h">
      <h2 id="held-h">Check these companies</h2>
      <p className="muted">
        Striker couldn't confirm these websites belong to the companies in your list, so they weren't sent to Gemini. Until you decide, their contacts
        get your template, with nothing from the site. Open the site to check; once confirmed and researched, they get AI drafts.
      </p>
      <ul className="lists">
        {companies.map((c) => {
          const rec = records[c.key]!;
          return (
            <li key={c.key}>
              <label className="inline">
                <input
                  type="checkbox"
                  checked={checked.has(c.key)}
                  onChange={(e) =>
                    setChecked((s) => {
                      const n = new Set(s);
                      if (e.target.checked) n.add(c.key);
                      else n.delete(c.key);
                      return n;
                    })
                  }
                />
                <strong>{c.name}</strong>
              </label>{" "}
              <a href={`https://${c.domain}/`} target="_blank" rel="noopener noreferrer">
                {c.domain}
              </a>
              <div className="muted">
                {rec.hold ? HOLD_MESSAGES[rec.hold.reason] : ""}
                {rec.hold?.detail && ` It goes to ${rec.hold.detail}.`}
              </div>
              <div className="row">
                <button type="button" onClick={() => void confirm([c.key])}>
                  This is the right site
                </button>
                <WebsiteForm company={c} onChanged={onChanged} />
              </div>
            </li>
          );
        })}
      </ul>
      <button type="button" className="primary" disabled={checked.size === 0} onClick={() => void confirm([...checked])}>
        Confirm all checked
      </button>
      {note && (
        <p role="status" className="status">
          {note}
        </p>
      )}
    </section>
  );
}
