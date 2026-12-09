/**
 * M11: the Set up dialog in the user's Sheet hands the connection code to the
 * extension (externally_connectable), and the extension sends the sender
 * bundle for one-click updates. Shared by both sides; pure.
 */

/**
 * Extension ids the Set up dialog sends the code to. The manifest `key`
 * (wxt.config.ts) pins the first one for every unpacked or GitHub install;
 * add the Chrome Web Store id here once the store item exists.
 */
export const EXTENSION_IDS: readonly string[] = ["iecakieblnmcemfmpaklblnbmgmpnaij"];

/** Pages allowed to message the extension: Apps Script dialogs are served from here. */
export const HANDOFF_ORIGIN_PATTERN = "https://*.googleusercontent.com/*";

export const HANDOFF_TYPE = "striker-connect";

export interface HandoffMessage {
  type: typeof HANDOFF_TYPE;
  /** The connection code (striker1.…), checked by the extension like a pasted one. */
  code: string;
  /** The Sheet's name, shown in the extension's confirmation. */
  sheetName: string;
}

export function isHandoffMessage(v: unknown): v is HandoffMessage {
  if (typeof v !== "object" || v === null) return false;
  const m = v as Record<string, unknown>;
  return (
    m.type === HANDOFF_TYPE &&
    typeof m.code === "string" &&
    m.code.length > 0 &&
    m.code.length < 2_000 &&
    typeof m.sheetName === "string" &&
    m.sheetName.length <= 200
  );
}

/** What updateSender hashes: the bundle and its manifest, in one string. */
export function bundleDigestInput(code: string, manifest: string): string {
  return `${code}\n\u0000\n${manifest}`;
}

/** "1.15.0" > "1.14.2"; null when either isn't MAJOR.MINOR.PATCH. */
export function compareVersions(a: string, b: string): number | null {
  const parse = (v: string) => (/^\d+\.\d+\.\d+$/.test(v) ? v.split(".").map(Number) : null);
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
  return 0;
}
