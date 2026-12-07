/**
 * The Striker app tab (M9 U1): a left menu and one screen per route. The
 * routes reuse the existing screens; logic is unchanged (U11).
 */
import { SignalMark } from "@/components/Signal";
import type { ReactNode } from "react";
import { Icon, type IconName } from "@/components/ui";
import { useHashRoute } from "@/hooks/useHashRoute";
import { useSenderConnection } from "@/hooks/useSenderConnection";
import { ROUTES } from "@/utils/appNav";
import { OptionsApp } from "@/entrypoints/options/OptionsApp";
import { ProfileApp } from "@/entrypoints/profile/ProfileApp";
import { ContactsApp } from "@/entrypoints/contacts/ContactsApp";
import { SetupApp } from "@/entrypoints/setup/SetupApp";
import { ResearchApp } from "@/entrypoints/research/ResearchApp";
import { DraftsApp } from "@/entrypoints/drafts/DraftsApp";
import { CampaignApp } from "@/entrypoints/campaign/CampaignApp";
import { CampaignsScreen } from "./CampaignsScreen";
import { CampaignFlow } from "./CampaignFlow";
import { HomeScreen } from "./HomeScreen";

const MENU: { route: string; label: string; icon: IconName }[] = [
  { route: ROUTES.home, label: "Home", icon: "home" },
  { route: ROUTES.campaigns, label: "Campaigns", icon: "send" },
  { route: ROUTES.contacts, label: "Contacts", icon: "users" },
  { route: ROUTES.profile, label: "Profile", icon: "user" },
  { route: ROUTES.settings, label: "Settings", icon: "gear" },
];

/** The menu item a route belongs to ("/campaigns/abc/review" → "/campaigns"). */
export function menuFor(route: string): string {
  const first = `/${route.split("/")[1] ?? ""}`;
  return MENU.some((m) => m.route === first) ? first : first === "/setup" ? ROUTES.home : ROUTES.home;
}

export function screenFor(route: string): ReactNode {
  const parts = route.split("/").filter(Boolean);
  switch (parts[0]) {
    case "settings":
      return <OptionsApp />;
    case "profile":
      return <ProfileApp />;
    case "contacts":
      return <ContactsApp />;
    case "setup":
      return <SetupApp />;
    case "campaigns": {
      if (parts.length === 1) return <CampaignsScreen />;
      if (parts[1] === "all") return <CampaignApp />;
      if (parts[1] === "current" && parts[2] === "research") return <ResearchApp />;
      if (parts[1] === "current" && parts[2] === "drafts") return <DraftsApp />;
      return <CampaignFlow id={decodeURIComponent(parts[1] ?? "current")} step={parts[2] ?? ""} />;
    }
    default:
      return <HomeScreen />;
  }
}

export function AppShell() {
  const route = useHashRoute();
  const active = menuFor(route);
  const conn = useSenderConnection();
  return (
    <div className="app">
      <nav className="app-nav" aria-label="Striker">
        <div className="brand">
          <SignalMark />
          Striker
        </div>
        {MENU.map((m) => (
          <a key={m.route} href={`#${m.route}`} aria-current={m.route === active ? "page" : undefined}>
            <Icon name={m.icon} />
            {m.label}
          </a>
        ))}
        <div className="foot">
          {conn.sender ? (
            <span className="chip green">
              <span className="dot" aria-hidden="true" />
              Sender connected
            </span>
          ) : (
            <span className="chip gray">Sender not connected</span>
          )}
          {conn.status?.devMode && <span>Test mode is on</span>}
        </div>
      </nav>
      <div className="app-main" key={route.split("/").slice(0, 3).join("/")}>
        {screenFor(route)}
      </div>
    </div>
  );
}
