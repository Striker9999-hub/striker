/**
 * WCAG AA contrast for the design tokens in both themes (UX redesign §2).
 * Reads components/striker.css, so the check always matches what ships.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../../components/striker.css", import.meta.url), "utf8");
const tokens = new Map<string, [string, string]>();
for (const m of css.matchAll(/--([a-z0-9-]+):\s*light-dark\((#[0-9a-f]{6}),\s*(#[0-9a-f]{6})\)/gi)) tokens.set(m[1]!, [m[2]!, m[3]!]);

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
export function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const TEXT = 4.5;
const NON_TEXT = 3;
/** [foreground, background, minimum]. */
const PAIRS: [string, string, number][] = [
  ...["bg", "card", "sidebar", "secondary", "secondary-hover", "nav-current", "gray-soft", "primary-soft", "yellow-soft", "red-soft", "green-soft"].map((bg) => ["ink", bg, TEXT] as [string, string, number]),
  // Grey labels (#6B7280) sit on white, the sidebar and the status tints; on grey fills (buttons, chips) text uses --gray-ink.
  ...["bg", "card", "sidebar", "yellow-soft", "red-soft", "green-soft"].map((bg) => ["muted", bg, TEXT] as [string, string, number]),
  ["gray-ink", "secondary", TEXT],
  ["gray-ink", "gray-soft", TEXT],
  ["gray-ink", "sidebar", TEXT],
  ["gray-ink", "nav-current", TEXT],
  ["on-primary", "primary", TEXT],
  // The cyan button and focus ring stand out from the page (non-text 3:1).
  ["primary", "bg", NON_TEXT],
  ["primary", "card", NON_TEXT],
  ["primary", "sidebar", NON_TEXT],
  // Cyan as text: current step, the "in progress" chip, the current menu icon.
  ["cyan", "cyan-soft", TEXT],
  ["cyan", "card", TEXT],
  ["cyan", "bg", TEXT],
  // Inline links are cyan with a thin underline, wherever text sits.
  ...["sidebar", "secondary", "primary-soft", "yellow-soft", "red-soft", "green-soft", "gray-soft"].map((bg) => ["cyan", bg, TEXT] as [string, string, number]),
  ["cyan", "nav-current", NON_TEXT],
  ["ink", "cyan-soft", TEXT],
  ["pink-line", "sidebar", NON_TEXT],
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => [`av${i}-fg`, `av${i}-bg`, TEXT] as [string, string, number]),
  ["primary-ink", "card", TEXT],
  ["green", "green-soft", TEXT],
  ["green", "card", TEXT],
  ["yellow-ink", "yellow-soft", TEXT],
  ["yellow-ink", "card", TEXT],
  ["yellow", "card", NON_TEXT],
  ["red", "red-soft", TEXT],
  ["red", "card", TEXT],
  ["line-strong", "card", NON_TEXT],
  ["line-strong", "bg", NON_TEXT],
];

describe("design tokens pass WCAG AA in Light and Dark", () => {
  it("every token in the pairs is defined with light-dark()", () => {
    for (const [fg, bg] of PAIRS) {
      expect(tokens.has(fg), fg).toBe(true);
      expect(tokens.has(bg), bg).toBe(true);
    }
  });
  for (const [theme, i] of [["Light", 0], ["Dark", 1]] as const) {
    it.each(PAIRS)(`${theme}: --%s on --%s`, (fg, bg, min) => {
      const r = ratio(tokens.get(fg)![i], tokens.get(bg)![i]);
      expect(r, `${theme} --${fg} on --${bg} is ${r.toFixed(2)}:1`).toBeGreaterThanOrEqual(min);
    });
  }
  it("matches the spec's main colours", () => {
    expect(tokens.get("bg")).toEqual(["#ffffff", "#0b0b0c"]);
    expect(tokens.get("sidebar")![0]).toBe("#f7f7f8");
    expect(tokens.get("card")).toEqual(["#ffffff", "#151517"]);
    expect(tokens.get("line")).toEqual(["#e5e7eb", "#26262a"]);
    expect(tokens.get("muted")![0]).toBe("#6b7280");
    expect(tokens.get("primary")).toEqual(["#0e7490", "#67e8f9"]);
    expect(tokens.get("on-primary")![0]).toBe("#ffffff");
  });
});
