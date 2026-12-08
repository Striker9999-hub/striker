/**
 * Page sections with the collapse rules (UX redesign §6): an unfinished
 * section is open; a finished one is one line, "✓ Title · summary  [Edit]".
 * The title line is a real button (Enter and Space toggle it, screen
 * readers hear aria-expanded). Nothing is remembered between visits, and
 * there's no Expand all / Collapse all. A link to a section's id (#id or
 * #/page/id) opens it.
 */
import { type ReactNode, useEffect, useId, useState } from "react";

function hashTargets(id: string | undefined): boolean {
  if (!id || typeof location === "undefined") return false;
  const last = location.hash.slice(1).split("/").pop();
  return last === id;
}

export function Section({
  title,
  id,
  done = false,
  summary,
  action,
  className,
  children,
}: {
  title: ReactNode;
  /** The section's element id, for links (#id or #/page/id open it). */
  id?: string;
  /** Finished and valid: starts as one line with Edit. */
  done?: boolean;
  /** The one line shown after the title when finished ("connected, v1.10.0"). */
  summary?: ReactNode;
  /** Extra controls on the title line (outside the toggle). */
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const auto = useId();
  const headingId = `${auto}-h`;
  const bodyId = `${auto}-body`;
  const [open, setOpen] = useState<boolean>(() => hashTargets(id) || !done);

  // A section that stops being finished (the sender needs an update, say) opens by itself.
  useEffect(() => {
    if (!done) setOpen(true);
  }, [done]);

  // Opened by a link: bring it into view once.
  useEffect(() => {
    if (hashTargets(id)) document.getElementById(id!)?.scrollIntoView?.({ block: "start" });
  }, [id]);

  useEffect(() => {
    if (!id) return;
    const onHash = () => hashTargets(id) && setOpen(true);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [id]);

  const line = done && !open;
  return (
    <section id={id} className={["collapsible", line ? "is-done" : "", className].filter(Boolean).join(" ")} aria-labelledby={headingId}>
      <div className="section-head">
        <h2 id={headingId}>
          <button type="button" className="section-toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}>
            <span className={line ? "chevron tick" : "chevron"} aria-hidden="true">
              {line ? "✓" : open ? "▾" : "▸"}
            </span>
            {title}
          </button>
        </h2>
        {line && summary && <span className="section-summary">{summary}</span>}
        {line && (
          <button type="button" className="sm" onClick={() => setOpen(true)} aria-label={typeof title === "string" ? `Edit ${title}` : "Edit"}>
            Edit
          </button>
        )}
        {action && !line && <div className="card-action">{action}</div>}
      </div>
      <div id={bodyId} className="section-body" hidden={!open}>
        {children}
      </div>
    </section>
  );
}
