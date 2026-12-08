import { useEffect, useRef, useState } from "react";
import { setUnsaved } from "@/utils/unsaved";

/** Registers this editor as unsaved while `dirty` is true (and never after it unmounts). */
export function useUnsaved(dirty: boolean): void {
  const key = useRef(Symbol("unsaved"));
  useEffect(() => {
    const k = key.current;
    setUnsaved(k, dirty);
    return () => setUnsaved(k, false);
  }, [dirty]);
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
  return [dirty, () => setBase(null)];
}
