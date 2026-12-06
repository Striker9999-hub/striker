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
};

/** Covers the domain itself and its subdomains. */
export function originPattern(domain: string): string {
  return `https://*.${domain}/*`;
}

function patterns(domains: readonly string[]): string[] {
  return [...new Set(domains.filter((d) => d && !isBlockedSite(d)).map(originPattern))];
}

/**
 * One Chrome prompt for these companies. Must be called straight from a
 * click (Chrome needs the user gesture). Chrome grants all or none.
 */
export async function requestSiteAccess(domains: readonly string[]): Promise<boolean> {
  const origins = patterns(domains);
  if (origins.length === 0) return false;
  try {
    return await permissionsApi.request(origins);
  } catch {
    return false;
  }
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
