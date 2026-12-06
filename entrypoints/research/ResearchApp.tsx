/**
 * Research page (M5 design §1–§8). Companies come from contacts selected
 * for campaigns, grouped by domain. One Chrome prompt per run for the
 * ticked companies (R2); the page must stay open while research runs.
 */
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
import { requestSiteAccess, type AccessResult } from "@/utils/siteAccess";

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

/** Ticked by default: has a website and is not researched, failed, stale, or a held company the user confirmed. */
function wantsResearch(c: ResearchCompany, rec: CompanyResearch | null, now: Date): boolean {
  if (!c.domain) return false;
  if (!rec || !rec.researchedAt || rec.status === "failed") return true;
  if (rec.status === "held") return !!rec.userConfirmed;
  return isStale(rec, now);
}

const canTick = (c: ResearchCompany, rec: CompanyResearch | null) => !!c.domain && !(rec?.status === "held" && !rec.userConfirmed);

export function ResearchApp() {
  const [data, setData] = useState<Data | null>(null);
  const [listFilter, setListFilter] = useState("all");
  /** The user's own ticks and unticks; everything else follows wantsResearch. */
  const [manual, setManual] = useState<Map<string, boolean>>(new Map());
  /** The estimate and the ticks it was made for (shown only while they still match). */
  const [estFor, setEstFor] = useState<{ e: Estimate; companies: number; contacts: number } | null>(null);
  const [running, setRunning] = useState(false);
  const [events, setEvents] = useState<Map<string, RunEvent>>(new Map());
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const cancel = useRef(false);

  const refresh = useCallback(async () => {
    const [all, overrides, key, usage, budget] = await Promise.all([loadAllContacts(), loadOverrides(), loadGeminiKey(), loadUsage(), loadBudget()]);
    const contacts = all.filter((x) => x.contact.selected);
    const lists = [...new Map(all.map((x) => [x.list.id, x.list])).values()];
    const companies = groupCompanies(contacts.map(toGroupable), overrides);
    const records: Record<string, CompanyResearch | null> = {};
    await Promise.all(companies.map(async (c) => (records[c.key] = await loadResearch(c.key))));
    const kept = await companiesWithKeptPages(companies);
    setData({ lists, contacts, overrides, records, key, usage, budget, kept });
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const companies = useMemo(() => {
    if (!data) return [];
    const contacts = listFilter === "all" ? data.contacts : data.contacts.filter((x) => x.list.id === listFilter);
    return groupCompanies(contacts.map(toGroupable), data.overrides);
  }, [data, listFilter]);

  const isTicked = useCallback(
    (c: ResearchCompany) => {
      const rec = currentRecord(c, data?.records[c.key]);
      if (!canTick(c, rec)) return false;
      return manual.get(c.key) ?? wantsResearch(c, rec, new Date());
    },
    [data, manual],
  );
  const forget = (keys: readonly string[]) =>
    setManual((m) => {
      const n = new Map(m);
      keys.forEach((k) => n.delete(k));
      return n;
    });

  const chosen = useMemo(() => companies.filter(isTicked), [companies, isTicked]);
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

  const onResearch = () => {
    setMessage(null);
    const run = [...chosen];
    // Companies with pages kept from a failed try need no site access.
    const needAccess = run.filter((c) => !data.kept.has(c.key)).map((c) => c.domain!);
    // Straight from the click, before any await: Chrome needs the user gesture for its prompt (R2).
    const asked: Promise<AccessResult> = needAccess.length > 0 ? requestSiteAccess(needAccess) : Promise.resolve({ ok: true });
    void asked.then(async (access) => {
      if (!access.ok) {
        setMessage({ ok: false, text: access.message });
        return;
      }
      cancel.current = false;
      setRunning(true);
      setEvents(new Map());
      let r: RunResult;
      try {
        r = await runResearch(data.key, run, { onEvent: (e) => setEvents((m) => new Map(m).set(e.key, e)), cancelled: () => cancel.current });
      } finally {
        setRunning(false);
      }
      setMessage(runSummary(r));
      // Done companies go back to the default (fresh, so unticked); failed and
      // not-done ones are ticked for the next try.
      const again = new Set([...r.failed, ...r.notDone]);
      setManual((m) => {
        const n = new Map(m);
        for (const c of run) {
          if (again.has(c.key)) n.set(c.key, true);
          else n.delete(c.key);
        }
        return n;
      });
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
            <ul className="lists research">
              {companies.map((c) => (
                <CompanyRow
                  key={c.key}
                  company={c}
                  record={data.records[c.key] ?? null}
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
            {!data.key && (
              <p className="warning">
                Add your Gemini API key in{" "}
                <button type="button" className="link" onClick={() => void browser.runtime.openOptionsPage()}>
                  Settings
                </button>{" "}
                first.
              </p>
            )}
            <div className="row">
              <button type="button" className="primary" disabled={running || chosen.length === 0 || !data.key} onClick={onResearch}>
                Research {plural(chosen.length, "company", "companies")}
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

const REQUEST_REASONS: [keyof RunResult["requests"], (n: number) => string][] = [
  ["batch", (n) => plural(n, "batch", "batches")],
  ["split", (n) => `${n} after a timeout split a batch`],
  ["shorter", (n) => `${n} with shorter text after a timeout`],
  ["single", (n) => `${n} company by company after an unusable answer`],
  ["strict", (n) => `${n} stricter ${n === 1 ? "retry" : "retries"} after all facts were dropped`],
  ["wait", (n) => `${n} after waiting out a per-minute limit`],
];

const duration = (ms: number) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
};
const RESULT_WORDS: Record<string, string> = { timeout: "timed out", too_long: "answer too long", bad_reply: "unusable answer", safety: "blocked", rate_limited: "per-minute limit", daily_limit: "daily limit" };

/**
 * "Gemini requests this run: 3 (1 batch, 2 after a timeout split a batch).
 * Model: gemini-2.5-flash-lite. Times: 3 min 30 s (timed out); 48 s; 41 s."
 */
export function requestsLine(r: Pick<RunResult, "requests" | "timings">): string | null {
  const total = Object.values(r.requests).reduce((a, b) => a + (b ?? 0), 0);
  if (total === 0) return null;
  const parts = REQUEST_REASONS.filter(([k]) => r.requests[k]).map(([k, f]) => f(r.requests[k]!));
  let line = `Gemini requests this run: ${total} (${parts.join(", ")}).`;
  const models = [...new Set(r.timings.map((t) => t.model).filter(Boolean))];
  if (models.length) line += ` Model: ${models.join(", ")}.`;
  if (r.timings.length) line += ` Times: ${r.timings.map((t) => (t.result === "ok" ? duration(t.ms) : `${duration(t.ms)} (${RESULT_WORDS[t.result] ?? t.result})`)).join("; ")}.`;
  return line;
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

function UsageLine({ usage, budget }: { usage: Usage; budget: number }) {
  const { research, drafting, profile } = usage.byKind;
  return (
    <p className={usage.exhausted ? "warning" : "muted"}>
      Gemini requests today: {usage.requests} of your {budget} (research {research}, drafting {drafting}, resume {profile}).
      {usage.exhausted && " Gemini says today's limit is used up; it resets at midnight Pacific time."}
    </p>
  );
}

function statusText(c: ResearchCompany, rec: CompanyResearch | null, event: RunEvent | undefined): string {
  if (event) {
    const stage = { reading: "Reading the site…", summarising: "Summarising…", done: "Done", held: "Held", none: "Nothing found", failed: "Failed", not_done: "Not done" }[event.stage];
    return event.message ? `${stage}: ${event.message}` : stage;
  }
  if (!c.domain) return "No website";
  if (!rec || !rec.researchedAt) return "Not researched";
  if (rec.status === "held") return rec.userConfirmed ? "Held · confirmed by you, research again to finish" : "Held";
  return `${STATUS_LABELS[rec.status]} · ${shortDate(rec.researchedAt)}${isStale(rec) ? " · stale" : ""}`;
}

function CompanyRow(props: {
  company: ResearchCompany;
  record: CompanyResearch | null;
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
          {statusText(c, rec, event)}
        </span>
      </div>
      <details>
        <summary>Details</summary>
        <CompanyDetails company={c} record={record} current={rec} onChanged={props.onChanged} />
      </details>
    </li>
  );
}

function CompanyDetails({ company: c, record, current, onChanged }: { company: ResearchCompany; record: CompanyResearch | null; current: CompanyResearch | null; onChanged: () => Promise<void> }) {
  const id = useId();
  const [note, setNote] = useState("");
  const notes = record?.facts.filter((f) => f.origin === "own") ?? [];
  const found = current && current.status !== "held" ? current.facts.filter((f) => f.origin === "research") : [];
  const byLabel = (l: Fact["label"]) => found.filter((f) => f.label === l);
  const names = new Map(c.contacts.map((x) => [x.email, x.name || x.email]));
  return (
    <div className="company-details">
      {!c.domain && c.problem && <p className="muted">{NO_DOMAIN_MESSAGES[c.problem]}</p>}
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
        Striker couldn't confirm these websites belong to the companies in your list, so they weren't sent to Gemini. Contacts at a held company
        can't be drafted or sent until you decide. Open the site to check.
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
