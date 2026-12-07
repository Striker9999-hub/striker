/**
 * Navigation to the Striker app tab (M9 U1). Inside the app, a route change
 * only updates the hash; elsewhere (side panel, old pages) it opens the app
 * in a new tab. tabs.create needs no permission.
 */
export const APP_PAGE = "/app.html";

export const ROUTES = {
  home: "/home",
  campaigns: "/campaigns",
  contacts: "/contacts",
  profile: "/profile",
  settings: "/settings",
  setup: "/setup",
  /** The campaign being prepared (no batch yet, or the current draft batch). */
  current: (step: CampaignStep = "contacts") => `/campaigns/current/${step}`,
  campaign: (id: string, step: CampaignStep = "send") => `/campaigns/${encodeURIComponent(id)}/${step}`,
  research: "/campaigns/current/research",
  drafts: "/campaigns/current/drafts",
  allCampaigns: "/campaigns/all",
} as const;

export type CampaignStep = "contacts" | "prepare" | "review" | "send";

export function appUrl(route: string): string {
  return `${browser.runtime.getURL(APP_PAGE)}#${route}`;
}

const inApp = () => typeof location !== "undefined" && location.pathname.endsWith(APP_PAGE);

export async function openApp(route: string): Promise<void> {
  if (inApp()) {
    location.hash = route;
    window.scrollTo?.(0, 0);
    return;
  }
  await browser.tabs.create({ url: appUrl(route) });
}
