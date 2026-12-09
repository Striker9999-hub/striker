/** Campaign step 1 (UX redesign §5.1): tick lists and people, see who gets an email and who's left out and why. */
import { useCallback, useEffect, useRef, useState } from "react";
import { Chip, EmptyState, StepFooter } from "@/components/ui";
import { Avatar } from "@/components/Avatar";
import { ROUTES } from "@/utils/appNav";
import { setListInCampaign, setSelected } from "@/utils/contacts";
import { leftOutLabel } from "@/utils/draftRouting";
import { leftOut, loadCampaignData, plural, routedContacts, type CampaignData } from "./campaignData";

/**
 * A list's box: ticked when the list is in this campaign. Unticking leaves
 * the list out and keeps its contacts' ticks for later; ticking it again
 * brings those ticks back (or ticks everyone, if none were ticked).
 */
function ListBox({ name, count, selected, out, onChange }: { name: string; count: number; selected: number; out: boolean; onChange: (on: boolean) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const on = !out && selected > 0;
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = on && selected < count;
  }, [on, selected, count]);
  return (
    <label className="hstack" style={{ flex: 1 }}>
      <input ref={ref} type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} aria-label={`Use ${name}`} />
      <span>
        <strong>{name}</strong>
        <span className="muted">
          {" · "}
          {out ? `left out (${selected} of ${count} ticked, kept for later)` : selected === count ? plural(count, "contact") : `${selected} of ${count} contacts`}
        </span>
      </span>
    </label>
  );
}

export function ContactsStep() {
  const [data, setData] = useState<CampaignData | null>(null);
  const [shown, setShown] = useState(50);
  const refresh = useCallback(async () => setData(await loadCampaignData()), []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  if (!data) return <p aria-busy="true">Loading…</p>;

  if (data.batch) {
    return (
      <>
        <section className="card" aria-labelledby="who-h">
          <h2 id="who-h">Recipients</h2>
          <p>
            This campaign has {plural(data.batch.drafts.length, "email")} already. To change who's in it, delete the campaign and start again.
          </p>
        </section>
        <StepFooter back={{ href: `#${ROUTES.campaigns}`, label: "Campaigns" }} next={{ label: "Next: Write", href: `#${ROUTES.current("write")}` }} />
      </>
    );
  }
  if (data.lists.length === 0) {
    return <EmptyState title="No contacts yet." text="Import a CSV to start." action={<a className="btn primary" href={`#${ROUTES.contacts}`}>Import contacts</a>} />;
  }

  const selectable = (listId: string) => data.all.filter((x) => x.list.id === listId && !x.contact.sheet?.excluded);
  const all = routedContacts(data);
  const out = leftOut(data);
  const emails = all.length - out.length;
  const over = Math.max(0, emails - data.limit);
  const companies = data.routed.filter((rc) => rc.contacts.some((c) => !out.includes(c))).length;
  const routeOf = new Map(all.map((c) => [`${c.listId}:${c.contactId}`, c.route]));
  const people = data.all.filter((x) => !x.list.leftOut);
  const toggle = async (listId: string, ids: string[], on: boolean) => {
    await setSelected(listId, ids, on);
    await refresh();
  };
  return (
    <>
      <p>Choose who gets this campaign.</p>
      <ul className="rows" aria-label="Lists">
        {data.lists.map((l) => {
          const mine = selectable(l.id);
          return (
            <li key={l.id}>
              <ListBox
                name={l.name}
                count={mine.length}
                selected={mine.filter((x) => x.contact.selected).length}
                out={!!l.leftOut}
                onChange={(on) =>
                  void (async () => {
                    await setListInCampaign(l.id, on);
                    // Ticking a list with nobody ticked ticks everyone who can get an email.
                    if (on && !mine.some((x) => x.contact.selected)) await setSelected(l.id, mine.map((x) => x.contact.id), true);
                    await refresh();
                  })()
                }
              />
            </li>
          );
        })}
      </ul>
      <section aria-labelledby="sum-h">
        <h2 id="sum-h" className="sr-only">
          Who gets an email
        </h2>
        <p className="status-line" role="status">
          {plural(emails, "email")} to {plural(companies, "company", "companies")}
          {out.length > 0 && ` · ${out.length} left out`}
        </p>
        {over > 0 && (
          <p className="muted">
            Up to {data.limit} go in this campaign (three days of your daily cap); the other {over} wait for the next one.
          </p>
        )}
        {people.length > 0 && (
          <ul className="rows recipients" aria-label="Recipients">
            {people.slice(0, shown).map(({ list, contact }) => {
              const route = routeOf.get(`${list.id}:${contact.id}`);
              const out = contact.sheet?.excluded ? ({ kind: "left_out", reason: "excluded" } as const) : route?.kind === "left_out" && route.reason !== "not_researched" ? route : null;
              const reason = out?.reason ?? null;
              const name = contactName(contact);
              return (
                <li key={`${list.id}:${contact.id}`} className={reason ? "is-out" : undefined}>
                  <input
                    type="checkbox"
                    aria-label={`Include ${name || contact.email}`}
                    checked={!reason && contact.selected}
                    disabled={!!reason}
                    onChange={(e) => void toggle(list.id, [contact.id], e.target.checked)}
                  />
                  <Avatar name={contact.company || name || contact.email} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <strong>{name || contact.email}</strong>
                    <span className="cell-sub">
                      {[contact.company, name ? contact.email : ""].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  {out && <Chip tone={reason === "excluded" ? "red" : "yellow"}>{leftOutLabel(out)}</Chip>}
                </li>
              );
            })}
          </ul>
        )}
        {people.length > shown && (
          <button type="button" className="ghost" onClick={() => setShown(shown + 50)}>
            Show more ({people.length - shown} left)
          </button>
        )}
      </section>
      <StepFooter
        back={{ href: `#${ROUTES.campaigns}`, label: "Campaigns" }}
        next={{
          label: emails > 0 ? `Next: Write ${plural(Math.min(emails, data.limit), "email")}` : "Next: Write emails",
          href: `#${ROUTES.current("write")}`,
          ...(emails > 0 ? {} : { blocked: "Tick a list first: nobody gets this campaign yet." }),
        }}
      />
    </>
  );
}

function contactName(c: { firstName?: string; lastName?: string; fullName?: string }): string {
  return c.fullName?.trim() || [c.firstName, c.lastName].filter(Boolean).join(" ").trim();
}
