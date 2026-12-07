/**
 * "A sender update is ready" (M11 §4.1 item 3): one banner with what's new and
 * one action, instead of version numbers in several places. On Settings it
 * shows the steps; elsewhere its button opens Settings.
 */
import { LATEST_SENDER_VERSION, senderReleaseUrl, senderUpdateAdds, senderUpdateReady } from "@/utils/connection";
import { openApp, ROUTES } from "@/utils/appNav";
import { LearnMore } from "./ui";

export const UPDATE_STEPS =
  "Copy the new Code.js into your Apps Script project, then Deploy → Manage deployments → Edit → Version: New version → Deploy. " +
  "That keeps your URL and connection code. If Google asks for access again, open the Sheet → Striker → Set up / repair and allow it.";

/** Says "Needs the latest sender" where a feature is missing. */
export const NEEDS_LATEST_SENDER = "Needs the latest sender.";

export function UpdateBanner({ version, steps }: { version: unknown; steps?: boolean }) {
  if (!senderUpdateReady(version)) return null;
  const adds = senderUpdateAdds(version);
  return (
    <div className="notice action" role="note" aria-label="Sender update">
      <div>
        <strong>A sender update is ready.</strong>
        {adds && ` It adds ${adds}.`}
        {steps && (
          <LearnMore summary="How to update">
            <p>
              You have {typeof version === "string" ? version : "an old version"}; the new one is {LATEST_SENDER_VERSION}. {UPDATE_STEPS}
            </p>
            <p>
              <a href={senderReleaseUrl()} target="_blank" rel="noreferrer">
                Download sender {LATEST_SENDER_VERSION} (Code.js and appsscript.json)
              </a>
            </p>
          </LearnMore>
        )}
      </div>
      {!steps && (
        <button type="button" className="sm" onClick={() => void openApp(ROUTES.settings)}>
          Update sender
        </button>
      )}
    </div>
  );
}
