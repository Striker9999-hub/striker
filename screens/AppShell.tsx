/**
 * The Striker app tab (M9 U1): a left menu and one screen per route. The
 * routes reuse the existing screens; logic is unchanged (U11).
 */
import { SignalMark } from "@/components/Signal";
import { useEffect, type ReactNode } from "react";
import { Icon, type IconName } from "@/components/ui";
import { useConfirm } from "@/components/Dialog";
import { useHashRoute } from "@/hooks/useHashRoute";
import { LEAVE_QUESTION } from "@/utils/unsaved";
import { useSenderConnection } from "@/hooks/useSenderConnection";
import { ROUTES } from "@/utils/appNav";
import { OptionsApp } from "@/entrypoints/options/OptionsApp";
import { ContactsApp } from "@/entrypoints/contacts/ContactsApp";
import { SetupApp } from "@/entrypoints/setup/SetupApp";
import { FinishSetupScreen } from "@/entrypoints/setup/FinishSetup";
import { CampaignApp } from "@/entrypoints/campaign/CampaignApp";
import { CampaignsScreen } from "./CampaignsScreen";
import { CampaignFlow } from "./CampaignFlow";
import { HomeScreen } from "./HomeScreen";
import { WelcomeScreen } from "./WelcomeScreen";
import { RepliesScreen, SentScreen } from "./SentScreen";

const MENU: { route: string; label: string; icon: IconName }[] = [
  { route: ROUTES.home, label: "Home", icon: "home" },
  { route: ROUTES.campaigns, label: "Campaigns", icon: "send" },
  { route: ROUTES.contacts, label: "Contacts", icon: "users" },
  { route: ROUTES.settings, label: "Settings", icon: "gear" },
];

/** The menu item a route belongs to ("/campaigns/abc/review" → "/campaigns"). */
export function menuFor(route: string): string {
  const first = `/${route.split("/")[1] ?? ""}`;
  if (first === ROUTES.profile) return ROUTES.settings;
  return MENU.some((m) => m.route === first) ? first : ROUTES.home;
}

export function screenFor(route: string): ReactNode {
  const parts = route.split("/").filter(Boolean);
  switch (parts[0]) {
    case "settings":
      return <OptionsApp />;
    case "profile":
      // Profile is "Your email" in Settings now (UX redesign §10.1); old links open it there.
      return <OptionsApp />;
    case "contacts":
      return <ContactsApp />;
    case "setup":
      return <SetupApp />;
    case "welcome":
      return <WelcomeScreen />;
    case "finish":
      return <FinishSetupScreen />;
    case "sent":
      return <SentScreen />;
    case "replies":
      return <RepliesScreen />;
    case "campaigns": {
      if (parts.length === 1) return <CampaignsScreen />;
      if (parts[1] === "all") return <CampaignApp />;
      // The separate Research and all-drafts pages are gone (UX redesign §10.1): Write and Review do both.
      if (parts[1] === "current" && parts[2] === "research") return <CampaignFlow id="current" step="write" />;
      if (parts[1] === "current" && parts[2] === "drafts") return <CampaignFlow id="current" step="review" />;
      return <CampaignFlow id={decodeURIComponent(parts[1] ?? "current")} step={parts[2] ?? ""} />;
    }
    default:
      return <HomeScreen />;
  }
}

/**
 * Alt+← / Alt+→ go back and forward (UI polish §5). Chrome does this itself;
 * handling it here (and preventing Chrome's own) keeps it working wherever
 * the browser's shortcut doesn't reach the page. Text fields keep their own
 * Alt+arrow behaviour. Backspace never navigates.
 */
function useAltArrows() {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.("input, textarea, select, [contenteditable=true]")) return;
      e.preventDefault();
      if (e.key === "ArrowLeft") history.back();
      else history.forward();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
}

/**
 * Mouse Back/Forward buttons (buttons 3 and 4) as a fallback: Chrome doesn't
 * always pass them to an extension page as navigation. Handled here on
 * mouseup and cancelled (with their mousedown), so Chrome never goes twice.
 */
export function mouseNavigation(e: Pick<MouseEvent, "button" | "defaultPrevented" | "preventDefault">): "back" | "forward" | null {
  if (e.button !== 3 && e.button !== 4) return null;
  e.preventDefault();
  return e.button === 3 ? "back" : "forward";
}

function useMouseButtons() {
  useEffect(() => {
    const down = (e: MouseEvent) => void mouseNavigation(e);
    const up = (e: MouseEvent) => {
      const go = mouseNavigation(e);
      if (go === "back") history.back();
      else if (go === "forward") history.forward();
    };
    window.addEventListener("mousedown", down, true);
    window.addEventListener("mouseup", up, true);
    return () => {
      window.removeEventListener("mousedown", down, true);
      window.removeEventListener("mouseup", up, true);
    };
  }, []);
}

export function AppShell() {
  const [ask, leaveDialog] = useConfirm();
  const route = useHashRoute(() => ask(LEAVE_QUESTION));
  useAltArrows();
  useMouseButtons();
  const active = menuFor(route);
  const conn = useSenderConnection();
  return (
    <div className="app">
      <nav className="app-nav" aria-label="Striker">
        <div className="brand">
          <SignalMark />
          <span className="nav-label">Striker</span>
        </div>
        {MENU.map((m) => (
          <a key={m.route} href={`#${m.route}`} aria-current={m.route === active ? "page" : undefined} title={m.label}>
            <Icon name={m.icon} />
            <span className="nav-label">{m.label}</span>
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
      {leaveDialog}
    </div>
  );
}
