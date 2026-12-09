/**
 * M11 setup wizard (docs/m11-polish-design.md §2): one step per screen, a
 * check before Next, progress saved after every step. Path A: copy the Sheet,
 * turn on the Apps Script API setting, Striker → Set up deploys the web app
 * and hands the code over (confirmed here). Path B: deploy by hand with the
 * same dialog. Copy and paste of the code always works too.
 */
import { type ReactNode, useEffect, useId, useState } from "react";
import { ConnectForm } from "@/components/ConnectForm";
import { SenderErrorMessage } from "@/components/SenderErrorMessage";
import { type PictureLine, SetupPicture } from "@/components/SetupPicture";
import { Card, Field, LearnMore, PageHeader, ProgressBar } from "@/components/ui";
import { GEMINI_KEY_URL, GeminiKeySection } from "@/entrypoints/options/OptionsApp";
import { type SenderConnection, useSenderConnection } from "@/hooks/useSenderConnection";
import { DEFAULT_OPT_OUT_LINE } from "@/shared/optout";
import { AUTHORIZATION_HELP, formatClock, isSameDayIn } from "@/shared/statusText";
import type { TestEmailResult } from "@/shared/types";
import { openApp, ROUTES } from "@/utils/appNav";
import { SHEET_NAME_SENDER, isSenderVersionSupported, loadSender } from "@/utils/connection";
import { type PendingConnection, WIZARD_PING, clearPendingConnection, loadPendingConnection, pendingConnectionItem } from "@/utils/handoff";
import { type PreferencesForm, toForm, validatePreferences } from "@/utils/preferences";
import { loadPreferences, savePreferences } from "@/utils/profileStore";
import { type SenderError, callSender } from "@/utils/sender";
import {
  APPS_SCRIPT_API_SETTING_URL,
  DEFAULT_SHEET_NAME,
  MAX_SHEET_NAME,
  STEP_IDS,
  cleanSheetName,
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
  setManualDeploy,
  SETUP_GUIDE_URL,
  startingCapItem,
  templateCopyUrl,
} from "@/utils/setup";

const TITLES: Record<StepId, string> = {
  copy: "Copy the Striker Sheet",
  api: "Turn on one Google setting",
  connect: "Set up in your Sheet",
  ai: "Connect AI (optional)",
  you: "You and your signature",
  test: "Send yourself a test email",
  done: "You're ready",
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

  // 1.16.0: once connected, name the copy as chosen in step 1 (only while it's still "Copy of Striker").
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
  /** `from`: progress a step has just changed (path B), so the move doesn't overwrite it. */
  const next = (from?: SetupProgress) => {
    const to = STEP_IDS[index + 1];
    if (to) void go(to, progress.step, from);
  };
  const back = () => {
    const to = STEP_IDS[index - 1];
    if (to) void go(to, null);
  };

  /** After a confirmed hand-over: the steps up to "Set up in your Sheet" are done. */
  const connected = async () => {
    await clearPending();
    if (STEP_IDS.indexOf(progress.step) > STEP_IDS.indexOf("connect")) return;
    let p = progress;
    for (const id of ["copy", "api", "connect"] as const) p = await saveSetupStep(p, id, "ai");
    // A new sender: name its Sheet again (the effect above).
    const { sheet: _old, ...rest } = p;
    setProgress(await saveSetupProgress(rest));
  };

  const props: StepProps = { conn, progress, next };
  const body: Record<StepId, ReactNode> = {
    copy: <CopySheet {...props} />,
    api: <ApiSetting {...props} />,
    connect: <SetUpInSheet {...props} />,
    ai: <AiKey {...props} />,
    you: <YouAndSignature {...props} />,
    test: <TestEmail {...props} />,
    done: <Done conn={conn} progress={progress} onFinish={async () => setProgress(await markSetupComplete(progress))} />,
  };

  return (
    <main className="wizard">
      <PageHeader
        title="Set up Striker"
        hint="About 8 minutes. Progress is saved after every step."
        action={
          <a className="btn" href={SETUP_GUIDE_URL} target="_blank" rel="noreferrer">
            Setup guide
          </a>
        }
      />
      {pending && <ConfirmConnection pending={pending} conn={conn} onConnected={connected} onDecline={clearPending} />}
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

/** "Connect to the sender in '…'?": nothing is saved before this. */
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
  { kind: "text", text: "Name: Striker" },
  { kind: "text", text: "The attached Apps Script file will also be copied.", muted: true },
  { kind: "button", text: "Cancel" },
  { kind: "button", text: "Make a copy", primary: true, mark: 1 },
];

function CopySheet({ progress, next }: StepProps) {
  const url = templateCopyUrl();
  const [opened, setOpened] = useState(false);
  const [name, setName] = useState(progress.sheetName ?? DEFAULT_SHEET_NAME);
  /** Saves the name with the step, so step 3 can use it. */
  const go = async () => next(await saveSetupProgress({ ...progress, sheetName: cleanSheetName(name) || DEFAULT_SHEET_NAME }));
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
      <p>
        Make your own copy of the Striker Sheet. The sender script comes with it. Both stay in <strong>your</strong> Google Drive; Striker has no server.
      </p>
      <Field label="Sheet name" hint="Type the same name in Google's Copy dialog, in the Name box. If you leave it as “Copy of Striker”, Striker renames it in step 3.">
        <input value={name} maxLength={MAX_SHEET_NAME} onChange={(e) => setName(e.target.value)} placeholder={DEFAULT_SHEET_NAME} />
      </Field>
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
      <p className="muted">Your copy opens in a new tab. Keep it open: you'll need it in step 3.</p>
      <NextButton next={() => void go()} label="I've made my copy" disabled={!opened} />{" "}
      {!opened && (
        <button type="button" className="link" onClick={() => void go()}>
          I already have my copy
        </button>
      )}
    </>
  );
}

const API_PICTURE: PictureLine[] = [
  { kind: "text", text: "Settings" },
  { kind: "toggle", text: "Google Apps Script API", on: true, mark: 1 },
];

function ApiSetting({ progress, next }: StepProps) {
  const choose = async (manual: boolean) => next(await setManualDeploy(progress, manual));
  return (
    <>
      <p>This lets Striker deploy its sender for you in step 3, and update it later with one click.</p>
      <button type="button" className="primary" onClick={() => void openTab(APPS_SCRIPT_API_SETTING_URL)}>
        Open the setting
      </button>
      <SetupPicture title="script.google.com/home/usersettings" lines={API_PICTURE} alt="Apps Script settings: switch Google Apps Script API to On." />
      <p>Switch <strong>Google Apps Script API</strong> to On, then come back here.</p>
      <LearnMore summary="Is this safe?">
        <p>
          The setting lets scripts you own change their own code and deployments. Only your copy of the Striker script uses it, inside your account. Turning it
          off later only stops one-click sender updates.
        </p>
      </LearnMore>
      <NextButton next={() => void choose(false)} label="It's on" />{" "}
      <button type="button" className="link" onClick={() => void choose(true)}>
        Skip: I'll deploy the sender by hand
      </button>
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

const DEPLOY_PICTURE: PictureLine[] = [
  { kind: "text", text: "New deployment" },
  { kind: "text", text: "Select type ⚙ → Web app" },
  { kind: "text", text: "Execute as: Me" },
  { kind: "text", text: "Who has access: Anyone" },
  { kind: "button", text: "Deploy", primary: true, mark: 1 },
];

function SetUpInSheet({ conn, progress, next }: StepProps) {
  const [pasting, setPasting] = useState(false);
  const { sender, status, error } = conn;
  const versionOk = status ? isSenderVersionSupported(status.version) : false;
  const ready = Boolean(sender && status) && versionOk && !status?.needsAuthorization;

  return (
    <>
      <ol>
        <li>
          In your copy of the Sheet, wait for the <strong>Striker</strong> menu (reload the page if it doesn't appear after 10 seconds).
        </li>
        <li>
          Click <strong>Striker → Set up / repair</strong>.
          <SetupPicture title="Your copy of the Sheet" lines={MENU_PICTURE} alt="The Sheet's menu bar: Striker, then Set up / repair." />
        </li>
        <li>
          Google asks for access. Choose your account. On “Google hasn't verified this app”, click <strong>Advanced</strong>, then{" "}
          <strong>Go to Striker (unsafe)</strong>, then <strong>Allow</strong>.
          <SetupPicture
            title="accounts.google.com"
            lines={UNVERIFIED_PICTURE}
            alt="Google's warning page: click Advanced, then Go to Striker (unsafe), then Allow."
          />
          <LearnMore summary="Why does Google say unverified?">
            <p>
              The script is your own copy and runs only in your account. Google shows this warning for every script it hasn't reviewed. Striker has no server:
              nothing is sent to its developer.
            </p>
          </LearnMore>
        </li>
        <li>
          Click <strong>Striker → Set up / repair</strong> once more. {progress.manual ? "The dialog shows how to deploy by hand." : "It deploys your sender."}
        </li>
        <li>
          In the dialog, click <strong>Connect Striker</strong>. Striker asks you to confirm here, then names your Sheet{" "}
          <strong>“{progress.sheetName ?? DEFAULT_SHEET_NAME}”</strong> if it's still called “Copy of Striker”.
          <SetupPicture title="Striker connection code" lines={DIALOG_PICTURE} alt="The Set up dialog: click Connect Striker." />
        </li>
      </ol>
      {progress.manual && (
        <LearnMore summary="Deploying by hand">
          <p>In your Sheet: Extensions → Apps Script → Deploy → New deployment. Choose Web app, Execute as Me, Who has access Anyone, then Deploy.</p>
          <SetupPicture title="Apps Script" lines={DEPLOY_PICTURE} alt="New deployment: type Web app, Execute as Me, Who has access Anyone, then Deploy." />
          <p>Copy the Web app URL (it ends in /exec), paste it into the Set up dialog and click Save and connect.</p>
        </LearnMore>
      )}
      {ready && status ? (
        <p className="status" role="status">
          Connected to your sender (version {status.version}).
        </p>
      ) : (
        <>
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
          {pasting ? (
            <ConnectForm busy={conn.busy} connect={conn.connect} onConnected={() => setPasting(false)} onCancel={() => setPasting(false)} />
          ) : (
            <p className="muted">
              Waiting for your Sheet…{" "}
              <button type="button" className="link" onClick={() => setPasting(true)}>
                Paste the connection code instead
              </button>
            </p>
          )}
          <LearnMore summary="Something isn't working">
            <ul>
              <li>No Striker menu: reload the Sheet, and check you're in your copy, not the original.</li>
              <li>“Google blocked the deployment” or “your organisation's admin”: use a personal Gmail account.</li>
              <li>The dialog says the setting is off: open the setting from step 2, switch it On, then run Set up again.</li>
              <li>Connect Striker can't reach the extension: copy the code from the dialog and paste it here.</li>
              <li>“That isn't a Striker connection code”: copy it again from the dialog, all of it.</li>
            </ul>
          </LearnMore>
        </>
      )}
      <NextButton next={next} disabled={!ready} />
    </>
  );
}

function AiKey({ next }: StepProps) {
  return (
    <>
      <p>
        Striker uses Google's Gemini to research companies and draft emails. A free key takes a minute:{" "}
        <a href={GEMINI_KEY_URL} target="_blank" rel="noreferrer">
          open Google AI Studio
        </a>
        , click <strong>Create API key</strong>, copy it and paste it below.
      </p>
      <GeminiKeySection />
      <NextButton next={next} label="Next" /> <span className="muted">You can skip this and add a key later in Settings.</span>
    </>
  );
}

function YouAndSignature({ next }: StepProps) {
  const id = useId();
  const [form, setForm] = useState<PreferencesForm | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof PreferencesForm, string>>>({});
  const [other, setOther] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void loadPreferences().then((p) => setForm(toForm(p)));
  }, []);
  if (!form) return <p aria-busy="true">Loading…</p>;

  const set = (k: "yourName" | "signature" | "optOutLine") => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  async function save() {
    if (!form) return;
    const r = validatePreferences(form);
    // Only the three fields on this screen can be wrong here; the rest keep their saved values or defaults.
    const mine = r.ok ? {} : Object.fromEntries(Object.entries(r.errors).filter(([k]) => k === "yourName" || k === "signature" || k === "optOutLine"));
    setErrors(mine);
    setOther(!r.ok && Object.keys(mine).length === 0);
    if (!r.ok) return;
    setBusy(true);
    try {
      await savePreferences(r.preferences);
      next();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p>How your emails end. You can add your resume and job preferences later in Settings → Your email.</p>
      <Field label="Your name" error={errors.yourName}>
        <input id={`${id}-name`} value={form.yourName} onChange={set("yourName")} autoComplete="name" />
      </Field>
      <Field label="Signature" hint="Your name and, if you like, a role and one link. No phone numbers needed." error={errors.signature}>
        <textarea id={`${id}-sig`} rows={3} value={form.signature} onChange={set("signature")} />
      </Field>
      <Field label="Opt-out line" hint="Added after your signature, so people can ask not to be contacted again." error={errors.optOutLine}>
        <input id={`${id}-opt`} value={form.optOutLine} onChange={set("optOutLine")} placeholder={DEFAULT_OPT_OUT_LINE} />
      </Field>
      {other && (
        <p className="error" role="alert">
          Something else in your saved profile needs fixing first: open Settings → Your email, then come back.
        </p>
      )}
      <NextButton next={() => void save()} label={busy ? "Saving…" : "Save and continue"} disabled={busy} />
    </>
  );
}

const UNSURE: ReadonlySet<SenderError["kind"]> = new Set(["offline", "unreadable", "timeout", "send_failed", "internal_error", "other"]);
/** Refusals after which a test email from earlier today may be what the user needs (status is re-read). */
const REFUSED_TODAY: ReadonlySet<SenderError["kind"]> = new Set(["test_limit_reached", "cap_reached", "google_limit"]);

function TestEmail({ conn, next }: StepProps) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TestEmailResult | null>(null);
  const [error, setError] = useState<SenderError | null>(null);
  const [unsure, setUnsure] = useState(false);
  const [arrived, setArrived] = useState<boolean | null>(null);

  /** Never retried (§1.3): after an unclear failure, re-read status and ask the user to check their inbox. */
  async function send() {
    setBusy(true);
    setError(null);
    setUnsure(false);
    setArrived(null);
    try {
      const sender = await loadSender();
      if (!sender) {
        setError({ kind: "invalid_connection", message: "Not connected to your sender. Go back to the Connect step." });
        return;
      }
      const r = await callSender(sender, "sendTestEmail");
      if (r.ok) {
        setResult(r.data);
      } else {
        setError(r.error);
        if (UNSURE.has(r.error.kind)) {
          setUnsure(true);
          await conn.check();
        } else if (REFUSED_TODAY.has(r.error.kind)) {
          await conn.check();
        }
      }
    } finally {
      setBusy(false);
    }
  }

  // Sender 1.2.0+: a test email Gmail accepted earlier today, counted in the
  // Sheet's time zone like the 3-a-day limit (setup retried the same day).
  const lastAt = conn.status?.lastTestEmailAt ?? null;
  const earlierToday =
    !result && arrived !== true && conn.status ? isSameDayIn(lastAt, new Date(), conn.status.sheetTimeZone) : false;

  return (
    <>
      <p>
        Striker sends a short, fixed test email to your own Gmail address. It works at any time of day and counts toward
        today's limit. You can send at most 3 a day.
      </p>
      <button type="button" className={result ? undefined : "primary"} onClick={() => void send()} disabled={busy || unsure}>
        {busy ? "Sending…" : result ? "Send another" : "Send test email"}
      </button>
      {error && <SenderErrorMessage error={error} />}
      {earlierToday && lastAt && (
        <div className="notice" role="note">
          <p>Your sender already sent a test email today, at {formatClock(lastAt)}. If it reached your inbox, you don't need another.</p>
          <button
            type="button"
            onClick={() => {
              setUnsure(false);
              setError(null);
              setArrived(true);
            }}
          >
            I already received a test email today
          </button>
        </div>
      )}
      {unsure && (
        <div className="notice" role="note">
          <p>It may or may not have gone out. Check your inbox (and Spam) before sending another.</p>
          <button
            type="button"
            onClick={() => {
              setUnsure(false);
              setError(null);
              setArrived(true);
            }}
          >
            It arrived
          </button>
          <button type="button" onClick={() => setUnsure(false)}>
            I checked: it didn't arrive
          </button>
        </div>
      )}
      {result && (
        <>
          <p className="status" role="status">
            Sent to {result.to} at {formatClock(result.sentAt)}. Did it arrive?
          </p>
          <button type="button" onClick={() => setArrived(true)}>
            I got it
          </button>
          <button type="button" onClick={() => setArrived(false)}>
            It didn't arrive
          </button>
        </>
      )}
      {arrived === true && !result && (
        <p className="status" role="status">
          Good: sending works.
        </p>
      )}
      {arrived === false && (
        <div className="notice" role="note">
          <p>Give it a minute, then check:</p>
          <ol>
            <li>Your Spam folder.</li>
            <li>Gmail's Sent folder: if it's there, sending works and the email is on its way.</li>
            <li>In the Sheet, Striker → Show status, for any problem the sender reports.</li>
          </ol>
        </div>
      )}
      <NextButton next={next} disabled={arrived !== true} />
    </>
  );
}

function Done({ conn, progress, onFinish }: { conn: SenderConnection; progress: SetupProgress; onFinish(): Promise<void> }) {
  async function finish() {
    // NFR07: the starting pace is the Sheet's; changing it is in Settings, not here.
    const cap = conn.status?.settings.dailySends;
    if (cap && !(await startingCapItem.getValue())) await recordStartingCap(cap);
    await onFinish();
  }
  if (isSetupComplete(progress)) {
    return (
      <>
        <p className="status" role="status">
          Setup is complete.
        </p>
        <button type="button" className="primary" onClick={() => void openApp(ROUTES.contacts)}>
          Import your contacts
        </button>{" "}
        <button type="button" onClick={() => void openApp(ROUTES.settings)}>
          Open settings
        </button>
      </>
    );
  }
  return (
    <>
      <p>
        Your sender is ready in <strong>test mode</strong>: only your test addresses receive email, everyone else is skipped. Try Striker on addresses you own
        first.
      </p>
      <LearnMore summary="How to send for real">
        <p>In your Sheet's Settings tab, set the row DEV_MODE to FALSE. Your test addresses are in the row DEV_ALLOWLIST. Striker never turns test mode off for you.</p>
      </LearnMore>
      <button type="button" className="primary" onClick={() => void finish()}>
        Finish setup
      </button>
    </>
  );
}
