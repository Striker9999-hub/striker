/** Campaigns (M9 §4): the campaign being prepared and all sent campaigns. */
import { Icon, PageHeader } from "@/components/ui";
import { ROUTES } from "@/utils/appNav";

export function CampaignsScreen() {
  return (
    <main>
      <PageHeader
        title="Campaigns"
        hint="Prepare in four steps, then follow progress."
        action={
          <a className="btn primary" href={`#${ROUTES.current("recipients")}`}>
            <Icon name="plus" /> New campaign
          </a>
        }
      />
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
