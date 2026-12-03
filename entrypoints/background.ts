import { onInstalled } from "@/utils/setup";

export default defineBackground(() => {
  // Clicking the toolbar icon opens the side panel.
  void browser.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true });
  // First install: open the setup wizard (M3 design §3).
  browser.runtime.onInstalled.addListener((details) => void onInstalled(details));
});
