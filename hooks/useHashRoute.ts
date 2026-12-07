import { useEffect, useState } from "react";

/** The app's route from the URL hash ("#/campaigns/abc/review" → "/campaigns/abc/review"); "/home" when empty. */
export function currentRoute(hash: string = location.hash): string {
  const r = hash.replace(/^#/, "");
  return r.startsWith("/") ? r : "/home";
}

export function useHashRoute(): string {
  const [route, setRoute] = useState(currentRoute());
  useEffect(() => {
    const on = () => setRoute(currentRoute());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}
