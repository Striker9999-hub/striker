import { onInstalled, setUninstallPage } from "@/utils/setup";

export default defineBackground(() => {
  // Clicking the toolbar icon opens the side panel.
  void browser.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true });
  // First install: open the setup wizard (M3 design §3).
  browser.runtime.onInstalled.addListener((details) => void onInstalled(details));
  // Removing the extension doesn't stop queued emails: Chrome opens the stopping guide afterwards.
  void setUninstallPage();
});
