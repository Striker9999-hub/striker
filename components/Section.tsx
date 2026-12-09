/**
 * Page sections with the collapse rules (UX redesign §6, design system
 * "Collapsible sections"). An unfinished section is open; a finished one is
 * one line, "✓ Title · summary", and the whole line opens it (one real
 * button stretched over the row: click anywhere, or focus it and press
 * Enter or Space). Inside a SectionScope, a successful save collapses the
 * section back to its line (with the new summary); Cancel or Escape closes
 * it without saving, asking first when there are unsaved edits, and puts
 * the saved values back. Nothing is remembered between visits, and there's
 * no Expand all / Collapse all. A link to a section's id (#id or #/page/id)
 * opens it.
 */
import { createContext, type ReactNode, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { dialogOpen, useConfirm } from "./Dialog";

function hashTargets(id: string | undefined): boolean {
  if (!id || typeof location === "undefined") return false;
  const last = location.hash.slice(1).split("/").pop();
  return last === id;
}

interface Scope {
  /** Editors inside report their unsaved state (useUnsaved). */
  report: (key: symbol, dirty: boolean) => void;
  dirty: boolean;
  /** A save succeeded: the section collapses (when finished). */
  saved: () => void;
  savedTick: number;
  /** Cancel: the section and its editor start again from the saved values. */
  reset: () => void;
  generation: number;
}

const ScopeContext = createContext<Scope | null>(null);

/**
 * Wraps one section's editor component. Cancel remounts it (so its fields
 * go back to what's saved), and it collects the editor's unsaved state and
 * successful saves for the Section inside.
 */
export function SectionScope({ children }: { children: ReactNode }) {
  const [generation, setGeneration] = useState(0);
  const [savedTick, setSavedTick] = useState(0);
  const dirtyKeys = useRef(new Set<symbol>());
  const [dirty, setDirty] = useState(false);
  const report = useCallback((key: symbol, on: boolean) => {
    if (on) dirtyKeys.current.add(key);
    else dirtyKeys.current.delete(key);
    setDirty(dirtyKeys.current.size > 0);
  }, []);
  const saved = useCallback(() => setSavedTick((n) => n + 1), []);
  const reset = useCallback(() => {
    dirtyKeys.current.clear();
    setDirty(false);
    setGeneration((g) => g + 1);
  }, []);
  const value = useMemo(() => ({ report, dirty, saved, savedTick, reset, generation }), [report, dirty, saved, savedTick, reset, generation]);
  return (
    <ScopeContext.Provider value={value}>
      <SectionGeneration key={generation}>{children}</SectionGeneration>
    </ScopeContext.Provider>
  );
}

function SectionGeneration({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

/** For editors: report unsaved edits to the enclosing section (no-op outside one). */
export function useSectionReport(): Scope["report"] | null {
  return useContext(ScopeContext)?.report ?? null;
}

/** Call after a successful save: the section collapses to its one line (when finished). */
export function useSectionSaved(): () => void {
  const scope = useContext(ScopeContext);
  return scope?.saved ?? noop;
}

const noop = () => undefined;

const DISCARD = {
  title: "Discard your changes?",
  body: "What you changed in this section isn't saved yet.",
  confirmLabel: "Discard changes",
  cancelLabel: "Keep editing",
  danger: true,
} as const;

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
  /** Finished and valid: starts as one clickable line. */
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
  const scope = useContext(ScopeContext);
  const [open, setOpen] = useState<boolean>(() => (scope && scope.generation > 0 && done ? false : hashTargets(id) || !done));
  const [ask, confirmDialog] = useConfirm();

  // A section that stops being finished (the sender needs an update, say) opens by itself.
  useEffect(() => {
    if (!done) setOpen(true);
  }, [done]);

  // A successful save collapses it, once it's finished (the first save may finish it).
  const seenTick = useRef(scope?.savedTick ?? 0);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (!scope || scope.savedTick === seenTick.current) return;
    seenTick.current = scope.savedTick;
    setPending(true);
  }, [scope?.savedTick]);
  useEffect(() => {
    if (pending && done) {
      setOpen(false);
      setPending(false);
    }
  }, [pending, done]);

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

  /** Close a finished section without saving: ask first when something changed, then put the saved values back. */
  const cancel = async () => {
    if (scope?.dirty && !(await ask(DISCARD))) return;
    if (scope?.dirty) scope.reset();
    else setOpen(false);
  };

  const line = done && !open;
  const collapsible = done && open;
  return (
    <section
      id={id}
      className={["collapsible", line ? "is-done" : "", className].filter(Boolean).join(" ")}
      aria-labelledby={headingId}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !collapsible || dialogOpen() || e.defaultPrevented) return;
        e.preventDefault();
        void cancel();
      }}
    >
      {confirmDialog}
      <div className={line ? "section-head section-row" : "section-head"}>
        <h2 id={headingId}>
          <button
            type="button"
            className="section-toggle"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => {
              if (collapsible) void cancel();
              else setOpen(!open);
            }}
          >
            <span className={line ? "chevron tick" : "chevron"} aria-hidden="true">
              {line ? "✓" : open ? "▾" : "▸"}
            </span>
            {title}
          </button>
        </h2>
        {line && summary && <span className="section-summary">{summary}</span>}
        {action && !line && <div className="card-action">{action}</div>}
      </div>
      <div id={bodyId} className="section-body" hidden={!open}>
        {children}
        {collapsible && (
          <p className="section-cancel">
            <button type="button" onClick={() => void cancel()}>
              Cancel
            </button>
          </p>
        )}
      </div>
    </section>
  );
}
