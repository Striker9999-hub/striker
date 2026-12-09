/**
 * M11: the first page after installing. Says what setup creates and where,
 * then opens the wizard. Opened once by runtime.onInstalled.
 */
import { Card, PageHeader } from "@/components/ui";
import { openApp, ROUTES } from "@/utils/appNav";
import { PRIVACY_URL } from "@/utils/setup";

export function WelcomeScreen() {
  return (
    <main className="wizard">
      <PageHeader title="Welcome to Striker" hint="Personal job-search emails, reviewed by you and sent at a safe pace from your own Gmail." />
      <Card title="What setup does (about 8 minutes)">
        <ol>
          <li>You copy the Striker Sheet into your Google Drive. It holds your queue, send log and settings.</li>
          <li>Its small script deploys itself and connects to this extension. It sends your emails through your Gmail.</li>
          <li>Optional: a free Gemini key, for company research and drafts.</li>
          <li>Your name and signature, then a test email to yourself.</li>
        </ol>
        <p>
          Everything stays in <strong>your</strong> Google account and this browser. Striker has no server, and its developer receives nothing.{" "}
          <a href={PRIVACY_URL} target="_blank" rel="noreferrer">
            Privacy policy
          </a>
        </p>
        <p>Nothing is ever sent without your review: you approve every email, and sending stays within safe daily limits.</p>
        <button type="button" className="primary" onClick={() => void openApp(ROUTES.setup)}>
          Start setup
        </button>
      </Card>
    </main>
  );
}
