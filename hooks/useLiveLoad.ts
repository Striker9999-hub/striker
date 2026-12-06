import { useEffect, useState } from "react";

/**
 * Loads a value from chrome.storage.local and loads it again whenever
 * local storage changes, so a page that stays open (the side panel) shows
 * what other Striker pages saved. Null until the first load finishes.
 */
export function useLiveLoad<T>(load: () => Promise<T>): T | null {
  const [value, setValue] = useState<T | null>(null);
  useEffect(() => {
    let current = true;
    let seq = 0;
    const run = () => {
      const mine = ++seq;
      void load().then((v) => {
        if (current && mine === seq) setValue(() => v);
      });
    };
    const onChanged = (_changes: unknown, area: string) => {
      if (area === "local") run();
    };
    run();
    browser.storage.onChanged.addListener(onChanged);
    return () => {
      current = false;
      browser.storage.onChanged.removeListener(onChanged);
    };
    // `load` is a module-level function in every caller, so it never changes.
  }, []);
  return value;
}
