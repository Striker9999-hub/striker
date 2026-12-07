/**
 * The pages before M9 forward to the matching app route for one version
 * (U10), so bookmarks and Chrome's Options item keep working.
 */
import { appUrl, ROUTES } from "./appNav";

export type OldPage = "options" | "profile" | "contacts" | "research" | "drafts" | "campaign" | "setup";

/** The app route for an old page and its hash ("#template" on the profile page is a section). */
export function forwardRoute(page: OldPage, hash: string): string {
  const section = hash.replace(/^#\/?/, "").split("/").pop() ?? "";
  switch (page) {
    case "options":
      return ROUTES.settings;
    case "profile":
      return section ? `${ROUTES.profile}/${section}` : ROUTES.profile;
    case "contacts":
      return ROUTES.contacts;
    case "research":
      return ROUTES.current("prepare");
    case "drafts":
      return ROUTES.current("review");
    case "campaign":
      return ROUTES.allCampaigns;
    case "setup":
      return ROUTES.setup;
  }
}

export function forwardOldPage(page: OldPage): void {
  location.replace(appUrl(forwardRoute(page, location.hash)));
}
