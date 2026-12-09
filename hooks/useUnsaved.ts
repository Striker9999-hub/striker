import { useEffect, useRef, useState } from "react";
import { useSectionReport, useSectionSaved } from "@/components/Section";
import { setUnsaved } from "@/utils/unsaved";

/** Registers this editor as unsaved while `dirty` is true (and never after it unmounts), on the page and in its section. */
export function useUnsaved(dirty: boolean): void {
  const key = useRef(Symbol("unsaved"));
  const report = useSectionReport();
  useEffect(() => {
    const k = key.current;
    setUnsaved(k, dirty);
    report?.(k, dirty);
    return () => {
      setUnsaved(k, false);
      report?.(k, false);
    };
  }, [dirty, report]);
}

/**
 * Dirty when `value` differs from a snapshot taken once `ready` (the saved
 * values loaded). `markSaved()` takes a new snapshot on the next render, so
 * values tidied by the save don't count as changes.
 */
export function useDirty(value: unknown, ready = true): [boolean, () => void] {
  const json = JSON.stringify(value);
  const [base, setBase] = useState<string | null>(null);
  useEffect(() => {
    if (ready && base === null) setBase(json);
  }, [ready, base, json]);
  const dirty = base !== null && json !== base;
  useUnsaved(dirty);
  // A save (markSaved) also collapses the enclosing finished section.
  const saved = useSectionSaved();
  return [dirty, () => {
    setBase(null);
    saved();
  }];
}
