import { receiveHandoff } from "@/utils/handoff";
import { onInstalled, setUninstallPage } from "@/utils/setup";

export default defineBackground(() => {
  // Clicking the toolbar icon opens the side panel.
  void browser.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true });
  // First install: open the welcome page, which starts the setup wizard (M11).
  browser.runtime.onInstalled.addListener((details) => void onInstalled(details));
  // M11: the Set up dialog in the user's Sheet hands over the connection code;
  // it waits, unsaved, until the user confirms it in the wizard.
  browser.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
    void receiveHandoff(message, sender).then(sendResponse);
    return true;
  });
  // Removing the extension doesn't stop queued emails: Chrome opens the stopping guide afterwards.
  void setUninstallPage();
});
