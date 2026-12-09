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
  /** First install (M11): what Striker sets up, then the wizard. */
  welcome: "/welcome",
  /** The setup parts that can wait: AI key, signature, test email. */
  finish: "/finish",
  /** The campaign being prepared (no batch yet, or the current draft batch). */
  current: (step: CampaignStep = "recipients") => `/campaigns/current/${step}`,
  campaign: (id: string, step: CampaignStep = "send") => `/campaigns/${encodeURIComponent(id)}/${step}`,
  research: "/campaigns/current/research",
  drafts: "/campaigns/current/drafts",
  allCampaigns: "/campaigns/all",
  /** Every sent email, and the people who replied (behind Home's numbers). */
  sent: "/sent",
  replies: "/replies",
  /** Settings, opened at Sending limits. */
  limits: "/settings/limits",
} as const;

export type CampaignStep = "recipients" | "write" | "review" | "send";
export const CAMPAIGN_STEPS: readonly CampaignStep[] = ["recipients", "write", "review", "send"];

/** A step from the URL; links saved before the UX redesign used "contacts" and "prepare". */
export function campaignStepOf(s: string): CampaignStep | null {
  if (s === "contacts") return "recipients";
  if (s === "prepare") return "write";
  return (CAMPAIGN_STEPS as readonly string[]).includes(s) ? (s as CampaignStep) : null;
}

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
