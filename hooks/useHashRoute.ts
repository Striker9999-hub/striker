import { useEffect, useRef, useState } from "react";
import { clearUnsaved, hasUnsaved } from "@/utils/unsaved";

/** The app's route from the URL hash ("#/campaigns/abc/review" → "/campaigns/abc/review"); "/home" when empty. */
export function currentRoute(hash: string = location.hash): string {
  const r = hash.replace(/^#/, "");
  return r.startsWith("/") ? r : "/home";
}

const idxOf = (state: unknown): number | null => {
  const i = (state as { strikerIdx?: unknown } | null)?.strikerIdx;
  return typeof i === "number" ? i : null;
};

/**
 * The route, following the browser history: links, the menu, Back/Forward
 * (mouse buttons, Alt+←/→) all change the hash (UI polish §5). With unsaved
 * edits (`utils/unsaved.ts`), a change is undone first and `ask` decides;
 * leaving then goes on to where the user was heading. Each history entry
 * carries its position, so Back and Forward can be undone exactly.
 */
export function useHashRoute(ask?: () => Promise<boolean>): string {
  // Stamp the entry the app opened on during the first render, before anything can navigate.
  const [route, setRoute] = useState(() => {
    if (idxOf(history.state) === null) history.replaceState({ ...(history.state ?? {}), strikerIdx: 0 }, "");
    return currentRoute();
  });
  const at = useRef({ route: currentRoute(), idx: idxOf(history.state) ?? 0 });
  const askRef = useRef(ask);
  askRef.current = ask;

  useEffect(() => {
    const stamp = (idx: number) => history.replaceState({ ...(history.state ?? {}), strikerIdx: idx }, "");

    let undoing = false;
    let allow = false;
    const accept = () => {
      const idx = idxOf(history.state) ?? at.current.idx + 1;
      if (idxOf(history.state) === null) stamp(idx);
      at.current = { route: currentRoute(), idx };
      setRoute(at.current.route);
    };

    const on = () => {
      const next = currentRoute();
      if (undoing) {
        if (next === at.current.route) undoing = false;
        return;
      }
      if (next === at.current.route) return;
      if (allow || !hasUnsaved() || !askRef.current) {
        allow = false;
        accept();
        return;
      }
      // Undo the change, then ask.
      const target = { hash: location.hash, idx: idxOf(history.state) };
      undoing = true;
      if (target.idx === null) history.back();
      else history.go(at.current.idx - target.idx);
      void askRef.current().then((leave) => {
        if (!leave) return;
        clearUnsaved();
        allow = true;
        if (target.idx === null) location.hash = target.hash;
        else history.go(target.idx - at.current.idx);
      });
    };
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (!hasUnsaved()) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("hashchange", on);
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      window.removeEventListener("hashchange", on);
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, []);
  return route;
}
