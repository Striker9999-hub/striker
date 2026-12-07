/** Campaigns (M9 §4). First version: the campaign being prepared and all sent campaigns. */
import { ROUTES } from "@/utils/appNav";

export function CampaignsScreen() {
  return (
    <main>
      <h1>Campaigns</h1>
      <p className="sub">Prepare a campaign in four steps, then follow its progress.</p>
      <div className="grid cols-2">
        <a className="card" href={`#${ROUTES.current()}`}>
          <h2>Campaign in preparation</h2>
          <p className="muted">Contacts → Prepare → Review → Send &amp; track</p>
        </a>
        <a className="card" href={`#${ROUTES.allCampaigns}`}>
          <h2>All campaigns</h2>
          <p className="muted">Progress, replies and outcomes.</p>
        </a>
      </div>
    </main>
  );
}
