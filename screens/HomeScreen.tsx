/** Home (M9 §3). First version: links to each area; the next-step card comes in step 7. */
import { Icon } from "@/components/ui";
import { ROUTES } from "@/utils/appNav";

export function HomeScreen() {
  return (
    <main>
      <h1>Home</h1>
      <p className="sub">Where your outreach stands.</p>
      <div className="grid cols-3">
        <a className="card" href={`#${ROUTES.current()}`}>
          <h2>
            <Icon name="send" /> Campaigns
          </h2>
          <p className="muted">Prepare, review and send.</p>
        </a>
        <a className="card" href={`#${ROUTES.contacts}`}>
          <h2>
            <Icon name="users" /> Contacts
          </h2>
          <p className="muted">Import and choose who to email.</p>
        </a>
        <a className="card" href={`#${ROUTES.profile}`}>
          <h2>
            <Icon name="user" /> Profile
          </h2>
          <p className="muted">Resume, sample email, template.</p>
        </a>
      </div>
    </main>
  );
}
