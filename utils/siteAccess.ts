/**
 * Per-site access for research (FR11, M5 design §3, R2). The manifest
 * declares only optional_host_permissions, so nothing is granted at
 * install. Striker asks for `https://*.<domain>/*` for the companies being
 * researched, in one Chrome prompt, and gives each site back when that
 * company is done. Social and job-board sites are never asked for (FR12).
 */
import { isBlockedSite } from "./researchDomains";

/** Swappable in tests. */
export const permissionsApi = {
  request: (origins: string[]): Promise<boolean> => browser.permissions.request({ origins }),
  contains: (origins: string[]): Promise<boolean> => browser.permissions.contains({ origins }),
  remove: (origins: string[]): Promise<boolean> => browser.permissions.remove({ origins }),
  /** optional_host_permissions of the running copy of Striker. */
  /** Milliseconds, for telling a real answer from one Chrome gave without a prompt. */
  now: (): number => performance.now(),
  optionalOrigins: (): readonly string[] => (browser.runtime.getManifest() as { optional_host_permissions?: string[] }).optional_host_permissions ?? [],
};

/** Covers the domain itself and its subdomains. */
export function originPattern(domain: string): string {
  return `https://*.${domain}/*`;
}

function patterns(domains: readonly string[]): string[] {
  return [...new Set(domains.filter((d) => d && !isBlockedSite(d)).map(originPattern))];
}

export type AccessResult = { ok: true } | { ok: false; reason: "refused" | "no_prompt" | "not_in_manifest" | "chrome_error" | "nothing_to_ask"; message: string };

export const ACCESS_MESSAGES = {
  refused: "Chrome access to the sites wasn't given, so nothing was researched.",
  no_prompt:
    "Chrome said no without showing its prompt. In chrome://extensions, check that only one Striker is installed and that Striker → Details → Site access isn't blocked, then try again.",
  not_in_manifest: "This installed copy of Striker can't ask Chrome for site access. In chrome://extensions, remove any older Striker copies, reload Striker from the latest build, and try again.",
  nothing_to_ask: "None of these companies has a website Striker can read.",
} as const;

/** Nobody answers Chrome's prompt this fast: a "no" sooner than this means it was never shown. */
export const NO_PROMPT_MS = 200;

/**
 * One Chrome prompt for these companies. Chrome grants all or none.
 *
 * Deliberately not async: chrome.permissions.request is called
 * synchronously, inside the click, because Chrome refuses it ("must be
 * called during a user gesture") once the click's activation has passed.
 * Chrome's errors are reported, not hidden as a refusal.
 */
export function requestSiteAccess(domains: readonly string[]): Promise<AccessResult> {
  const origins = patterns(domains);
  if (origins.length === 0) return Promise.resolve({ ok: false, reason: "nothing_to_ask", message: ACCESS_MESSAGES.nothing_to_ask });
  let declared: readonly string[];
  try {
    declared = permissionsApi.optionalOrigins();
  } catch {
    declared = [];
  }
  if (!declared.includes("https://*/*")) return Promise.resolve({ ok: false, reason: "not_in_manifest", message: ACCESS_MESSAGES.not_in_manifest });
  const started = permissionsApi.now();
  let pending: Promise<boolean>;
  try {
    pending = permissionsApi.request(origins);
  } catch (e) {
    pending = Promise.reject(e);
  }
  return pending.then(
    (granted): AccessResult => {
      if (granted) return { ok: true };
      if (permissionsApi.now() - started < NO_PROMPT_MS) return { ok: false, reason: "no_prompt", message: ACCESS_MESSAGES.no_prompt };
      return { ok: false, reason: "refused", message: ACCESS_MESSAGES.refused };
    },
    (e: unknown): AccessResult => ({ ok: false, reason: "chrome_error", message: `Chrome didn't show its access prompt: ${e instanceof Error ? e.message : String(e)}` }),
  );
}

export async function hasSiteAccess(domain: string): Promise<boolean> {
  const origins = patterns([domain]);
  if (origins.length === 0) return false;
  try {
    return await permissionsApi.contains(origins);
  } catch {
    return false;
  }
}

/** Gives a site back once its company is researched. */
export async function removeSiteAccess(domains: readonly string[]): Promise<void> {
  const origins = patterns(domains);
  if (origins.length === 0) return;
  try {
    await permissionsApi.remove(origins);
  } catch {
    // Already removed or never granted.
  }
}
