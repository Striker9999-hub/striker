/**
 * Web app URL and connection code rules (M3 design §1.1, §1.2, §2.4).
 *
 * Shared by the sender (which builds the code from the WEBAPP_URL Settings
 * row) and the extension (which parses it). Pure: no browser or Apps Script
 * globals, so base64url is done here for the ASCII-only payload.
 */

/** A DNS name with at least two labels, as Google Workspace puts in its web app URLs. */
const DOMAIN = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+";
/** "macros" for personal accounts, "a/macros/<domain>" for Google Workspace accounts. */
const MACROS = `(?:macros|a/macros/${DOMAIN})`;

/**
 * The only URL the secret may ever be posted to: a deployed web app's /exec
 * link on script.google.com, either
 * https://script.google.com/macros/s/<id>/exec or (Workspace)
 * https://script.google.com/a/macros/<domain>/s/<id>/exec.
 */
export const WEBAPP_URL_PATTERN = new RegExp(`^https://script\\.google\\.com/${MACROS}/s/[A-Za-z0-9_-]{20,}/exec$`);
const DEV_URL_PATTERN = new RegExp(`^https://script\\.google\\.com/${MACROS}/s/[^/?#]+/dev(?:[?#].*)?$`);
export const SECRET_PATTERN = /^[0-9a-f]{64}$/;
export const CONNECTION_CODE_PREFIX = "striker1.";

export interface Connection {
  url: string;
  secret: string;
}

export function isValidWebAppUrl(value: unknown): value is string {
  return typeof value === "string" && WEBAPP_URL_PATTERN.test(value);
}

export function isValidSecret(value: unknown): value is string {
  return typeof value === "string" && SECRET_PATTERN.test(value);
}

/** Why a WEBAPP_URL cell can't be used; null when it can (after trimming). */
export type WebAppUrlProblem = "empty" | "dev" | "invalid";

export function webAppUrlProblem(raw: string | undefined): WebAppUrlProblem | null {
  const value = (raw ?? "").trim();
  if (value === "") return "empty";
  if (isValidWebAppUrl(value)) return null;
  if (DEV_URL_PATTERN.test(value)) return "dev";
  return "invalid";
}

const WHERE_TO_FIND =
  "In Apps Script, open Deploy → Manage deployments, select the web app and copy its Web app URL " +
  "(it ends in /exec). Paste it into the Settings tab, row WEBAPP_URL, then run Striker → Set up / repair again.";

/** Text the Sheet shows (setup, Generate new secret, Show status) for each problem. */
export const WEBAPP_URL_HELP: Record<WebAppUrlProblem, string> = {
  empty: `Paste your web app URL first. ${WHERE_TO_FIND}`,
  dev: `WEBAPP_URL is the /dev test URL, which only works for you in the editor. ${WHERE_TO_FIND}`,
  invalid: `WEBAPP_URL isn't a web app URL (https://script.google.com/macros/s/…/exec, or …/a/macros/<your domain>/s/…/exec for Google Workspace). ${WHERE_TO_FIND}`,
};

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** base64url without padding, for printable ASCII only. */
function encodeAscii(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i += 3) {
    const a = text.charCodeAt(i);
    const b = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
    const c = i + 2 < text.length ? text.charCodeAt(i + 2) : 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64.charAt((n >> 18) & 63) + B64.charAt((n >> 12) & 63);
    if (i + 1 < text.length) out += B64.charAt((n >> 6) & 63);
    if (i + 2 < text.length) out += B64.charAt(n & 63);
  }
  return out;
}

/** Strict inverse of encodeAscii; null on any non-alphabet character or bad length. */
function decodeAscii(code: string): string | null {
  if (code.length % 4 === 1) return null;
  let out = "";
  for (let i = 0; i < code.length; i += 4) {
    const chunk = code.slice(i, i + 4);
    const values = [...chunk].map((ch) => B64.indexOf(ch));
    if (values.some((v) => v < 0)) return null;
    const [w = 0, x = 0, y = 0, z = 0] = values;
    const n = (w << 18) | (x << 12) | (y << 6) | z;
    out += String.fromCharCode((n >> 16) & 255);
    if (chunk.length > 2) out += String.fromCharCode((n >> 8) & 255);
    if (chunk.length > 3) out += String.fromCharCode(n & 255);
  }
  // Reject non-canonical encodings (stray low bits), so each code has one form.
  return encodeAscii(out) === code ? out : null;
}

/** `striker1.<base64url(JSON {"u": url, "s": secret})>`. Throws on invalid input. */
export function formatConnectionCode(url: string, secret: string): string {
  if (!isValidWebAppUrl(url) || !isValidSecret(secret)) throw new Error("invalid_connection");
  return CONNECTION_CODE_PREFIX + encodeAscii(JSON.stringify({ u: url, s: secret }));
}

/**
 * Parses a pasted code strictly: prefix, base64url, a JSON object with
 * exactly the keys `u` and `s`, both passing the format rules. Anything else
 * returns null; a pasted code is data only (NFR15).
 */
export function parseConnectionCode(code: unknown): Connection | null {
  if (typeof code !== "string") return null;
  const trimmed = code.trim();
  if (!trimmed.startsWith(CONNECTION_CODE_PREFIX)) return null;
  const json = decodeAscii(trimmed.slice(CONNECTION_CODE_PREFIX.length));
  if (json === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const keys = Object.keys(value).sort();
  if (keys.length !== 2 || keys[0] !== "s" || keys[1] !== "u") return null;
  const { u, s } = value as Record<string, unknown>;
  if (!isValidWebAppUrl(u) || !isValidSecret(s)) return null;
  return { url: u, secret: s };
}

/** "g•••@gmail.com": enough to recognise the address, not to harvest it. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "•••";
  return `${email[0]}•••${email.slice(at)}`;
}
