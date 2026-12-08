// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { cleanTheme, loadTheme, saveTheme, THEME_KEY } from "@/utils/theme";

const script = readFileSync(resolve(`public/theme.js`), "utf8");
const runScript = () => new Function(script)();

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
});

describe("theme", () => {
  it("is Dark on a new install, before the first paint and in Settings", () => {
    runScript();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(loadTheme()).toBe("dark");
    expect(cleanTheme("nonsense")).toBe("dark");
  });

  it("keeps a choice already made", () => {
    for (const t of ["light", "system", "dark"] as const) {
      localStorage.setItem(THEME_KEY, t);
      runScript();
      expect(document.documentElement.getAttribute("data-theme")).toBe(t);
      expect(loadTheme()).toBe(t);
    }
  });

  it("saves and applies a new choice", () => {
    saveTheme("light");
    expect(localStorage.getItem(THEME_KEY)).toBe("light");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
  });

  it("every page loads theme.js before its app, and the CSS falls back to dark", () => {
    for (const p of ["app", "sidepanel", "options", "contacts", "profile", "setup", "campaign", "research", "drafts"]) {
      const html = readFileSync(resolve(`entrypoints/${p}/index.html`), "utf8");
      expect(html.indexOf("/theme.js"), p).toBeGreaterThan(-1);
      expect(html.indexOf("/theme.js"), p).toBeLessThan(html.indexOf("main.tsx"));
    }
    const css = readFileSync(resolve(`components/striker.css`), "utf8");
    expect(css).toMatch(/:root \{[^}]*color-scheme: dark;/);
    expect(css).not.toContain("prefers-color-scheme");
  });
});
