/** Campaign step 1 (M9 §4): tick the lists, see who gets an email and who's left out. */
import { useCallback, useEffect, useRef, useState } from "react";
import { EmptyState, Icon, StepFooter } from "@/components/ui";
import { ROUTES } from "@/utils/appNav";
import { setListInCampaign, setSelected } from "@/utils/contacts";
import { LEFT_OUT_LABELS } from "@/utils/draftRouting";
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
  return (
    <>
      <section aria-labelledby="lists-h">
        <h2 id="lists-h">Lists</h2>
        <ul className="rows">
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
                      if (on && !mine.some((x) => x.contact.selected)) {
                        await setSelected(
                          l.id,
                          mine.map((x) => x.contact.id),
                          true,
                        );
                      }
                      await refresh();
                    })()
                  }
                />
                <a href={`#${ROUTES.contacts}`}>Pick contacts</a>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="card" aria-labelledby="sum-h">
        <h2 id="sum-h">
          <Icon name="mail" /> Who gets an email
        </h2>
        <div className="grid cols-3">
          <div>
            <div className="big">{emails}</div>
            <div className="muted">{emails === 1 ? "email" : "emails"}</div>
          </div>
          <div>
            <div className="big">{data.routed.filter((rc) => rc.contacts.some((c) => !out.includes(c))).length}</div>
            <div className="muted">companies</div>
          </div>
          <div>
            <div className="big">{out.length}</div>
            <div className="muted">left out</div>
          </div>
        </div>
        {over > 0 && (
          <p className="muted">
            Up to {data.limit} go in this campaign (three days of your daily cap); the other {over} wait for the next one.
          </p>
        )}
        {out.length > 0 && (
          <details>
            <summary>Details</summary>
            <ul className="plain">
              {out.map((c) => (
                <li key={`${c.listId}:${c.contactId}`}>
                  {c.email}: {c.route.kind === "left_out" ? LEFT_OUT_LABELS[c.route.reason] : ""}
                </li>
              ))}
            </ul>
          </details>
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
