/**
 * Collapsible page sections (design system: "Sections"). Every section's
 * title line carries a chevron (▸ closed, ▾ open) and is a real button, so
 * Enter and Space toggle it and screen readers hear aria-expanded. The
 * choice is remembered per page in localStorage (UI state only, no user
 * data). `done` sections start closed until the user opens them; a link to
 * a section's id (#id or #/page/id) opens it. Inside a SectionGroup with 4
 * or more sections, ExpandCollapseAll shows "Expand all / Collapse all".
 */
import { type ReactNode, createContext, useContext, useEffect, useId, useState } from "react";

type Command = { kind: "expand" | "collapse"; n: number };

interface Group {
  name: string;
  count: number;
  command: Command | null;
  register: () => () => void;
  run: (kind: Command["kind"]) => void;
}

const GroupContext = createContext<Group | null>(null);

/** Pages with at least this many sections show Expand all / Collapse all. */
export const EXPAND_ALL_MIN_SECTIONS = 4;

export function SectionGroup({ name, children }: { name: string; children: ReactNode }) {
  const [count, setCount] = useState(0);
  const [command, setCommand] = useState<Command | null>(null);
  const group: Group = {
    name,
    count,
    command,
    register: () => {
      setCount((c) => c + 1);
      return () => setCount((c) => c - 1);
    },
    run: (kind) => setCommand((c) => ({ kind, n: (c?.n ?? 0) + 1 })),
  };
  return <GroupContext.Provider value={group}>{children}</GroupContext.Provider>;
}

export function ExpandCollapseAll() {
  const group = useContext(GroupContext);
  if (!group || group.count < EXPAND_ALL_MIN_SECTIONS) return null;
  return (
    <div className="expand-all">
      <button type="button" className="link" onClick={() => group.run("expand")}>
        Expand all
      </button>
      <span aria-hidden="true"> · </span>
      <button type="button" className="link" onClick={() => group.run("collapse")}>
        Collapse all
      </button>
    </div>
  );
}

const STORE_PREFIX = "striker:section:";

function readChoice(key: string): boolean | null {
  try {
    const v = localStorage.getItem(STORE_PREFIX + key);
    return v === "open" ? true : v === "closed" ? false : null;
  } catch {
    return null;
  }
}

function saveChoice(key: string, open: boolean): void {
  try {
    localStorage.setItem(STORE_PREFIX + key, open ? "open" : "closed");
  } catch {
    // storage unavailable: the choice lasts until the page closes
  }
}

function hashTargets(id: string | undefined): boolean {
  if (!id || typeof location === "undefined") return false;
  const last = location.hash.slice(1).split("/").pop();
  return last === id;
}

export function Section({
  title,
  id,
  done = false,
  action,
  className,
  storeKey,
  children,
}: {
  /** The title line; a non-text title needs a storeKey. */
  title: ReactNode;
  /** The section's element id, for links (#id or #/page/id open it). */
  id?: string;
  /** Finished: starts closed unless the user opened it before. */
  done?: boolean;
  /** Extra controls on the title line (outside the toggle). */
  action?: ReactNode;
  className?: string;
  /** What the remembered choice is stored under; defaults to the title. */
  storeKey?: string;
  children: ReactNode;
}) {
  const group = useContext(GroupContext);
  const key = `${group?.name ?? "page"}:${storeKey ?? id ?? (typeof title === "string" ? title : "section")}`;
  const auto = useId();
  const headingId = `${auto}-h`;
  const bodyId = `${auto}-body`;
  const [open, setOpen] = useState<boolean>(() => (hashTargets(id) ? true : (readChoice(key) ?? !done)));

  const toggle = (next: boolean) => {
    setOpen(next);
    saveChoice(key, next);
  };

  useEffect(() => group?.register(), []);

  const command = group?.command;
  useEffect(() => {
    if (command) toggle(command.kind === "expand");
  }, [command?.n]);

  useEffect(() => {
    if (!id) return;
    const onHash = () => hashTargets(id) && setOpen(true);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [id]);

  return (
    <section id={id} className={["collapsible", className].filter(Boolean).join(" ")} aria-labelledby={headingId}>
      <div className="section-head">
        <h2 id={headingId}>
          <button type="button" className="section-toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => toggle(!open)}>
            <span className="chevron" aria-hidden="true">
              {open ? "▾" : "▸"}
            </span>
            {title}
          </button>
        </h2>
        {action && <div className="card-action">{action}</div>}
      </div>
      <div id={bodyId} className="section-body" hidden={!open}>
        {children}
      </div>
    </section>
  );
}
