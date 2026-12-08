/**
 * Dark (default for new installs), Light or Follow system (UX redesign §2). Kept in
 * localStorage, which every extension page shares and can read before the
 * first paint (public/theme.js); this is a display choice, not user data.
 */
export type Theme = "light" | "dark" | "system";
export const THEMES: readonly Theme[] = ["dark", "light", "system"];
export const THEME_LABELS: Readonly<Record<Theme, string>> = { light: "Light", dark: "Dark", system: "Follow system" };
export const THEME_KEY = "striker.theme";

export function cleanTheme(v: unknown): Theme {
  return v === "light" || v === "system" ? v : "dark";
}

export function loadTheme(): Theme {
  try {
    return cleanTheme(localStorage.getItem(THEME_KEY));
  } catch {
    return "dark";
  }
}

export function applyTheme(t: Theme, root: HTMLElement = document.documentElement): void {
  root.setAttribute("data-theme", t);
}

export function saveTheme(t: Theme): void {
  try {
    localStorage.setItem(THEME_KEY, t);
  } catch {
    // Storage blocked: the choice still applies to this page.
  }
  applyTheme(t);
}

/** Keeps this page in step when another Striker page changes the theme. */
export function followThemeChanges(): () => void {
  const on = (e: StorageEvent) => {
    if (e.key === THEME_KEY) applyTheme(cleanTheme(e.newValue));
  };
  window.addEventListener("storage", on);
  return () => window.removeEventListener("storage", on);
}
