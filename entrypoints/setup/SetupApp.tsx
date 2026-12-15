/**
 * Setup wizard, three screens: copy the Sheet, set it up and connect, done.
 * Set up in the Sheet deploys the web app and hands the code over; the
 * wizard connects by itself (it asks only when that would replace a
 * connected sender). The Apps Script API setting is asked for only if
 * Set up finds it off (sender 1.17.0's dialog). The AI key, signature and
 * test email wait on the Finish setup page (Home lists them).
 */
import { type ReactNode, useEffect, useRef, useState } from "react";
import { ConnectForm } from "@/components/ConnectForm";
import { SenderErrorMessage } from "@/components/SenderErrorMessage";
import { type PictureLine, SetupPicture } from "@/components/SetupPicture";
import { Card, LearnMore, PageHeader, ProgressBar } from "@/components/ui";
import { type SenderConnection, useSenderConnection } from "@/hooks/useSenderConnection";
import { AUTHORIZATION_HELP } from "@/shared/statusText";
import { openApp, ROUTES } from "@/utils/appNav";
import { SHEET_NAME_SENDER, isSenderVersionSupported } from "@/utils/connection";
import { type PendingConnection, WIZARD_PING, clearPendingConnection, loadPendingConnection, pendingConnectionItem } from "@/utils/handoff";
import type { SenderError } from "@/utils/sender";
import { callSender } from "@/utils/sender";
import { hasStoredSendSettings, saveSendSettings } from "@/utils/settings";
import {
  APPS_SCRIPT_API_SETTING_URL,
  DEFAULT_SHEET_NAME,
  STEP_IDS,
  saveSetupProgress,
  startAnotherSender,
  type SetupProgress,
  type StepId,
  isSetupComplete,
  loadSetupProgress,
  markSetupComplete,
  openTab,
  recordStartingCap,
  saveSetupStep,
  SETUP_GUIDE_URL,
  startingCapItem,
  templateCopyUrl,
} from "@/utils/setup";

const TITLES: Record<StepId, string> = {
  copy: "Copy the Striker Sheet",
  connect: "Connect your Sheet",
  done: "You're connected",
};

interface StepProps {
  conn: SenderConnection;
  progress: SetupProgress;
  next(from?: SetupProgress): void;
}

/** Sheet tab names the sender uses; Set up / repair creates any that are missing. */
export const SHEET_TABS = ["Settings", "Queue", "SendLog", "Exclusions", "Outcomes", "Contacted", "QueueArchive"] as const;

/** The code the Set up dialog handed over, waiting for confirmation; also tells the background this wizard is open. */
function usePendingConnection(): [PendingConnection | null, () => Promise<void>] {
  const [pending, setPending] = useState<PendingConnection | null>(null);
  useEffect(() => {
    void loadPendingConnection().then(setPending);
    const unwatch = pendingConnectionItem.watch(() => void loadPendingConnection().then(setPending));
    // sendResponse, not a returned Promise: older Chrome versions ignore a Promise here.
    const onPing = (m: unknown, _sender: unknown, sendResponse: (r: boolean) => void) => {
      if ((m as { type?: string } | null)?.type !== WIZARD_PING) return undefined;
      sendResponse(true);
      return true;
    };
    browser.runtime.onMessage?.addListener(onPing);
    return () => {
      unwatch();
      browser.runtime.onMessage?.removeListener(onPing);
    };
  }, []);
  const clear = async () => {
    await clearPendingConnection();
    setPending(null);
  };
  return [pending, clear];
}

export function SetupApp() {
  const conn = useSenderConnection();
  const [progress, setProgress] = useState<SetupProgress | null>(null);
  const [pending, clearPending] = usePendingConnection();

  /** Opened on a finished setup (not finished just now): "You're already set up". */
  const [openedDone, setOpenedDone] = useState(false);
  useEffect(() => {
    void loadSetupProgress().then((p) => {
      setOpenedDone(isSetupComplete(p) && !p.another);
      setProgress(p);
    });
  }, []);

  // 1.16.0: once connected, rename the copy to "Striker" (only while it's still "Copy of Striker").
  const status = conn.status;
  useEffect(() => {
    if (!progress || !status || !conn.sender || progress.sheet) return;
    // Only while the wizard runs: an existing setup's Sheet is never renamed from here.
    if (isSetupComplete(progress) && !progress.another) return;
    if (!isSenderVersionSupported(status.version, SHEET_NAME_SENDER) || !status.sheetName || !status.sheetUrl) return;
    let cancelled = false;
    void (async () => {
      const wanted = progress.sheetName ?? DEFAULT_SHEET_NAME;
      const r = await callSender(conn.sender!, "renameSheet", { name: wanted });
      const sheet = r.ok ? { name: r.data.name, url: r.data.url } : { name: status.sheetName!, url: status.sheetUrl! };
      if (!cancelled) setProgress(await saveSetupProgress({ ...(await loadSetupProgress()), sheet }));
    })();
    return () => {
      cancelled = true;
    };
  }, [progress, status, conn.sender]);

  if (!progress) return <main aria-busy="true">Loading…</main>;

  // Already connected and set up: never start the wizard by itself.
  if (openedDone && conn.sender && isSetupComplete(progress) && !progress.another && !pending) {
    return <AlreadySetUp conn={conn} onAnother={async () => setProgress(await startAnotherSender(progress))} />;
  }

  const index = STEP_IDS.indexOf(progress.step);
  const go = async (to: StepId, done: StepId | null, from = progress) => setProgress(await saveSetupStep(from, done, to));
  const next = (from?: SetupProgress) => {
    const to = STEP_IDS[index + 1];
    if (to) void go(to, progress.step, from);
  };
  const back = () => {
    const to = STEP_IDS[index - 1];
    if (to) void go(to, null);
  };

  /** After a hand-over or a pasted code: on to "You're connected". */
  const connected = async () => {
    await clearPending();
    const latest = await loadSetupProgress();
    if (STEP_IDS.indexOf(latest.step) >= STEP_IDS.indexOf("done")) return;
    let p = latest;
    for (const id of ["copy", "connect"] as const) p = await saveSetupStep(p, id, "done");
    // A new sender: name its Sheet again (the effect above).
    const { sheet: _old, ...rest } = p;
    setProgress(await saveSetupProgress(rest));
  };

  const props: StepProps = { conn, progress, next };
  const body: Record<StepId, ReactNode> = {
    copy: <CopySheet {...props} />,
    connect: <ConnectSheet {...props} onConnected={connected} />,
    done: <Done conn={conn} progress={progress} onFinish={async () => setProgress(await markSetupComplete(progress))} />,
  };
  // Connect by itself only when nothing would be replaced and the user is in the wizard's first two steps.
  const autoConnect = Boolean(pending) && !conn.sender && progress.step !== "done";

  return (
    <main className="wizard">
      <PageHeader
        title="Set up Striker"
        hint="Two steps, about 5 minutes."
        action={
          <a className="btn" href={SETUP_GUIDE_URL} target="_blank" rel="noreferrer">
            Setup guide
          </a>
        }
      />
      {pending &&
        (autoConnect ? (
          <AutoConnect pending={pending} conn={conn} onConnected={connected} onDecline={clearPending} />
        ) : (
          <ConfirmConnection pending={pending} conn={conn} onConnected={connected} onDecline={clearPending} />
        ))}
      <ProgressBar value={index + 1} max={STEP_IDS.length} label="Setup progress" />
      {progress.sheet && <SheetLine sheet={progress.sheet} />}
      <Card title={`Step ${index + 1} of ${STEP_IDS.length}: ${TITLES[progress.step]}`}>
        {body[progress.step]}
        {index > 0 && progress.step !== "done" && (
          <p>
            <button type="button" onClick={back}>
              Back
            </button>
          </p>
        )}
      </Card>
    </main>
  );
}

/** "Your Sheet: Striker – Sales", with a link to open it. */
function SheetLine({ sheet }: { sheet: { name: string; url: string } }) {
  return (
    <p className="muted">
      Your Sheet:{" "}
      <a href={sheet.url} target="_blank" rel="noreferrer">
        {sheet.name}
      </a>{" "}
      (find it in Google Drive under this name).
    </p>
  );
}

function AlreadySetUp({ conn, onAnother }: { conn: SenderConnection; onAnother(): Promise<void> }) {
  const sheetName = conn.status?.sheetName;
  return (
    <main className="wizard">
      <PageHeader title="You're already set up" hint="Striker is connected to your sender." />
      <Card>
        {sheetName && conn.status?.sheetUrl && <SheetLine sheet={{ name: sheetName, url: conn.status.sheetUrl }} />}
        <button type="button" className="primary" onClick={() => void openApp(ROUTES.home)}>
          Open Home
        </button>{" "}
        <button type="button" onClick={() => void onAnother()}>
          Set up another sender
        </button>
        <p className="muted">Another sender means a new copy of the Sheet, for example in another Google account. Striker uses one sender at a time.</p>
      </Card>
    </main>
  );
}

function NextButton({ next, label = "Next", disabled = false }: { next(): void; label?: string; disabled?: boolean }) {
  return (
    <button type="button" className="primary" onClick={() => next()} disabled={disabled}>
      {label}
    </button>
  );
}

/** The Sheet just sent its code and nothing is connected yet: connect at once, no question. */
function AutoConnect({
  pending,
  conn,
  onConnected,
  onDecline,
}: {
  pending: PendingConnection;
  conn: SenderConnection;
  onConnected(): Promise<void>;
  onDecline(): Promise<void>;
}) {
  const [error, setError] = useState<SenderError | null>(null);
  const started = useRef<string | null>(null);
  useEffect(() => {
    if (started.current === pending.code) return;
    started.current = pending.code;
    void (async () => {
      const r = await conn.connect({ code: pending.code });
      if (r.ok) await onConnected();
      else setError(r.error);
    })();
  }, [pending.code, conn, onConnected]);
  return (
    <Card className="setup-confirm" title={`Connecting to “${pending.sheetName}”…`}>
      {error ? (
        <>
          <SenderErrorMessage error={error} />
          <button type="button" onClick={() => void onDecline()}>
            Close
          </button>
        </>
      ) : (
        <p role="status">Your Sheet sent its connection code. One moment.</p>
      )}
    </Card>
  );
}

/** "Connect to the sender in '…'?": only when it would replace a connected sender. */
function ConfirmConnection({
  pending,
  conn,
  onConnected,
  onDecline,
}: {
  pending: PendingConnection;
  conn: SenderConnection;
  onConnected(): Promise<void>;
  onDecline(): Promise<void>;
}) {
  const [error, setError] = useState<SenderError | null>(null);
  const [busy, setBusy] = useState(false);
  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const r = await conn.connect({ code: pending.code });
      if (r.ok) await onConnected();
      else setError(r.error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="setup-confirm" title={`Connect to the sender in “${pending.sheetName}”?`}>
      <p>Your Sheet just sent its connection code. Connect only if you ran Striker → Set up in your own copy a moment ago.</p>
      {conn.sender && <p>Striker then uses this sender instead of the one it's connected to now. The old Sheet keeps what it already queued.</p>}
      {error && <SenderErrorMessage error={error} />}
      <button type="button" className="primary" onClick={() => void confirm()} disabled={busy}>
        {busy ? "Connecting…" : "Connect"}
      </button>{" "}
      <button type="button" onClick={() => void onDecline()} disabled={busy}>
        Not mine
      </button>
    </Card>
  );
}

const COPY_PICTURE: PictureLine[] = [
  { kind: "text", text: "Copy document" },
    { kind: "text", text: "The attached Apps Script file will also be copied.", muted: true },
  { kind: "button", text: "Cancel" },
  { kind: "button", text: "Make a copy", primary: true, mark: 1 },
];

function CopySheet({ next }: StepProps) {
  const url = templateCopyUrl();
  const [opened, setOpened] = useState(false);
  if (!url) {
    return (
      <>
        <p>The ready-made Sheet isn't available in this build. Follow the setup guide to create your Sheet and add the sender by hand.</p>
        <a className="btn" href={SETUP_GUIDE_URL} target="_blank" rel="noreferrer">
          Open the setup guide
        </a>{" "}
        <NextButton next={next} label="I have my Sheet" />
      </>
    );
  }
  return (
    <>
      <p>Your own copy of the Striker Sheet holds your queue and sends your emails. It stays in your Google Drive.</p>
      <button
        type="button"
        className={opened ? undefined : "primary"}
        onClick={() => {
          setOpened(true);
          void openTab(url);
        }}
      >
        Make my copy
      </button>
      <SetupPicture title="docs.google.com" lines={COPY_PICTURE} alt="Google's Copy document window: click Make a copy." />
      <p className="muted">Click Make a copy in the tab that opens, then come back here.</p>
      <NextButton next={next} label="I've made my copy" disabled={!opened} />{" "}
      {!opened && (
        <button type="button" className="link" onClick={() => next()}>
          I already have my copy
        </button>
      )}
    </>
  );
}

const MENU_PICTURE: PictureLine[] = [
  { kind: "text", text: "Extensions   Help   Striker" },
  { kind: "menu", items: [{ text: "Set up / repair", mark: 1 }, { text: "Show status" }, { text: "Pause sending" }] },
];

const UNVERIFIED_PICTURE: PictureLine[] = [
  { kind: "text", text: "Google hasn't verified this app" },
  { kind: "text", text: "The app is requesting access to sensitive info in your Google Account.", muted: true },
  { kind: "link", text: "Advanced", mark: 1 },
  { kind: "link", text: "Go to Striker (unsafe)", mark: 2 },
  { kind: "button", text: "Allow", primary: true, mark: 3 },
];

const DIALOG_PICTURE: PictureLine[] = [
  { kind: "text", text: "Your sender is deployed and ready." },
  { kind: "button", text: "Connect Striker", primary: true, mark: 1 },
  { kind: "text", text: "Or copy this connection code and paste it into Striker.", muted: true },
];

/** One instruction and one picture at a time; the wizard moves on by itself once the Sheet connects. */
function ConnectSheet({ conn, onConnected }: StepProps & { onConnected(): Promise<void> }) {
  const [part, setPart] = useState(0);
  const [pasting, setPasting] = useState(false);
  const { sender, status, error } = conn;
  const versionOk = status ? isSenderVersionSupported(status.version) : false;

  const parts: { title: string; body: ReactNode; next?: string }[] = [
    {
      title: "1. Open Set up in your Sheet",
      body: (
        <>
          <p>
            In your copy of the Sheet, click <strong>Striker</strong> in the menu bar, then <strong>Set up / repair</strong>.
          </p>
          <SetupPicture title="Your copy of the Sheet" lines={MENU_PICTURE} alt="The Sheet's menu bar: Striker, then Set up / repair." />
          <p className="muted">The Striker menu is right of Help. It appears a few seconds after the Sheet loads; if it doesn't, reload the page.</p>
        </>
      ),
      next: "Done",
    },
    {
      title: "2. Allow access",
      body: (
        <>
          <p>
            Google now shows a warning, because it hasn't reviewed <em>your</em> copy of the script. That's expected: the copy is yours and runs only in
            your account.
          </p>
          <p>
            Choose your account, then click <strong>Advanced</strong>, <strong>Go to Striker (unsafe)</strong> and <strong>Allow</strong>.
          </p>
          <SetupPicture
            title="accounts.google.com"
            lines={UNVERIFIED_PICTURE}
            alt="Google's warning page: click Advanced, then Go to Striker (unsafe), then Allow."
          />
          <LearnMore summary="What does it get access to?">
            <p>
              Your Gmail (to send the emails you approve), this Sheet (the queue and log), and its own script (to deploy and update itself). Striker has no
              server: nothing goes to its developer.
            </p>
          </LearnMore>
        </>
      ),
      next: "I clicked Allow",
    },
    {
      title: "3. Connect",
      body: (
        <>
          <p>
            Click <strong>Striker → Set up / repair</strong> once more. In the window that opens, click <strong>Connect Striker</strong>. This page then
            finishes by itself.
          </p>
          <SetupPicture title="Striker connection code" lines={DIALOG_PICTURE} alt="The Set up window: click Connect Striker." />
          <p className="muted">
            If the window says one Google setting is off, click its <strong>Open the setting</strong> button, switch it on, then{" "}
            <strong>Try again</strong>.
          </p>
        </>
      ),
    },
  ];
  const current = parts[part]!;

  return (
    <>
      <h3>{current.title}</h3>
      {current.body}
      {status && !versionOk && (
        <div className="notice" role="note">
          Your sender is too old for this extension. In your Sheet, run Striker → Set up / repair, or update it from Settings → Your sender.
        </div>
      )}
      {status?.needsAuthorization && (
        <div className="notice" role="note">
          Your sender needs permission: run Striker → Set up / repair again and click Allow. {AUTHORIZATION_HELP}
        </div>
      )}
      {error && sender && <SenderErrorMessage error={error} />}
      <p>
        {part > 0 && (
          <>
            <button type="button" onClick={() => setPart(part - 1)}>
              Previous
            </button>{" "}
          </>
        )}
        {current.next && (
          <button type="button" className="primary" onClick={() => setPart(part + 1)}>
            {current.next}
          </button>
        )}
      </p>
      {part === parts.length - 1 &&
        (pasting ? (
          <ConnectForm
            busy={conn.busy}
            connect={conn.connect}
            onConnected={() => {
              setPasting(false);
              void onConnected();
            }}
            onCancel={() => setPasting(false)}
          />
        ) : (
          <p className="muted" role="status">
            Waiting for your Sheet…{" "}
            <button type="button" className="link" onClick={() => setPasting(true)}>
              Paste the connection code instead
            </button>
          </p>
        ))}
      <LearnMore summary="Something isn't working">
        <ul>
          <li>No Striker menu: reload the Sheet, and check you're in your copy, not the original (the original can't be edited).</li>
          <li>After Allow, nothing happened: that's normal the first time. Click Striker → Set up / repair again.</li>
          <li>“One Google setting is off”: <a href={APPS_SCRIPT_API_SETTING_URL} target="_blank" rel="noreferrer">open the setting</a>, switch Google Apps Script API on, wait a minute, then Try again.</li>
          <li>“Google blocked the deployment” or “your organisation's admin”: use a personal Gmail account.</li>
          <li>Connect Striker can't reach the extension: copy the code from the window and paste it here.</li>
        </ul>
      </LearnMore>
    </>
  );
}

function Done({ conn, progress, onFinish }: { conn: SenderConnection; progress: SetupProgress; onFinish(): Promise<void> }) {
  async function finish() {
    // NFR07: the starting pace is the Sheet's; changing it is in Settings, not here.
    const cap = conn.status?.settings.dailySends;
    if (cap && !(await startingCapItem.getValue())) await recordStartingCap(cap);
    // A new setup starts from the Sheet's sending settings (1.18.0: New York for unknown locations).
    const sheet = conn.status?.settings;
    if (sheet && !(await hasStoredSendSettings())) await saveSendSettings(sheet);
    await onFinish();
  }
  if (isSetupComplete(progress)) {
    return (
      <>
        <p className="status" role="status">
          Setup is complete.
        </p>
        <button type="button" className="primary" onClick={() => void openApp(ROUTES.home)}>
          Open Home
        </button>{" "}
        <button type="button" onClick={() => void openApp(ROUTES.finish)}>
          Finish setup
        </button>
      </>
    );
  }
  return (
    <>
      <p className="status" role="status">
        Striker is connected to your Sheet.
      </p>
      <p>
        It starts in <strong>test mode</strong>: only your own test addresses receive email. Home lists what's left, all optional: an AI key, your
        signature and a test email.
      </p>
      <LearnMore summary="How to send for real">
        <p>Use the Test mode switch in Settings → Your sender (it asks first), or set the row DEV_MODE to FALSE in your Sheet's Settings tab. Your test addresses are in the row DEV_ALLOWLIST.</p>
      </LearnMore>
      <button
        type="button"
        className="primary"
        onClick={async () => {
          await finish();
          await openApp(ROUTES.home);
        }}
      >
        Go to Home
      </button>
    </>
  );
}
