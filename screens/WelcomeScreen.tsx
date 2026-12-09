/**
 * M11: the first page after installing. Says what setup creates and where,
 * then opens the wizard. Opened once by runtime.onInstalled.
 */
import { useEffect, useState } from "react";
import { Card, PageHeader } from "@/components/ui";
import { openApp, ROUTES } from "@/utils/appNav";
import { loadSender } from "@/utils/connection";
import { PRIVACY_URL, loadSetupProgress, startAnotherSender } from "@/utils/setup";

export function WelcomeScreen() {
  const [connected, setConnected] = useState<boolean | null>(null);
  useEffect(() => {
    void loadSender().then((s) => setConnected(Boolean(s)));
  }, []);
  if (connected === null) return <main aria-busy="true">Loading…</main>;
  if (connected) {
    return (
      <main className="wizard">
        <PageHeader title="You're already set up" hint="Striker is connected to your sender." />
        <Card>
          <button type="button" className="primary" onClick={() => void openApp(ROUTES.home)}>
            Open Home
          </button>{" "}
          <button
            type="button"
            onClick={async () => {
              await startAnotherSender(await loadSetupProgress());
              await openApp(ROUTES.setup);
            }}
          >
            Set up another sender
          </button>
        </Card>
      </main>
    );
  }
  return (
    <main className="wizard">
      <PageHeader title="Welcome to Striker" hint="Personal job-search emails, reviewed by you and sent at a safe pace from your own Gmail." />
      <Card title="Setup: two steps, about 5 minutes">
        <ol>
          <li>Copy the Striker Sheet into your Google Drive. It holds your queue, send log and settings.</li>
          <li>Run Set up in that Sheet and allow access. Its small script then connects to this extension and sends your emails through your Gmail.</li>
        </ol>
        <p className="muted">Your AI key, signature and a test email can wait: Home lists them afterwards.</p>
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
