import { useEffect, useRef } from "react";

/**
 * Calls `fn` every `ms` while the page is visible, and once when it becomes
 * visible again (C13). No background polling: only open pages refresh.
 */
export function useVisibleInterval(fn: () => void, ms: number): void {
  const saved = useRef(fn);
  saved.current = fn;
  useEffect(() => {
    const visible = () => document.visibilityState !== "hidden";
    const timer = setInterval(() => {
      if (visible()) saved.current();
    }, ms);
    const onVisibility = () => {
      if (visible()) saved.current();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [ms]);
}
