import { type ReactNode, useEffect, useId, useState } from "react";
import { openApp, ROUTES } from "@/utils/appNav";
import { ConnectForm } from "@/components/ConnectForm";
import { SenderErrorMessage } from "@/components/SenderErrorMessage";
import { LearnMore } from "@/components/ui";
import { GeminiKeySection } from "@/entrypoints/options/OptionsApp";
import { type SenderConnection, useSenderConnection } from "@/hooks/useSenderConnection";
import { WEBAPP_URL_HELP, webAppUrlProblem } from "@/shared/connection";
import { DEFAULT_DAILY_SENDS, MAX_DAILY_SENDS } from "@/shared/limits";
import { AUTHORIZATION_HELP, formatClock, isSameDayIn } from "@/shared/statusText";
import type { TestEmailResult } from "@/shared/types";
import { describeSettings, isSenderVersionSupported, loadSender } from "@/utils/connection";
import { type SenderError, callSender } from "@/utils/sender";
import { loadSendSettings, saveSendSettings } from "@/utils/settings";
import {
  STEP_IDS,
  SUGGESTED_CAP_NEW_ACCOUNT,
  type SetupProgress,
  type StepId,
  isSetupComplete,
  loadSetupProgress,
  markSetupComplete,
  openTab,
  recordStartingCap,
  saveSetupStep,
  templateCopyUrl,
} from "@/utils/setup";

const TITLES: Record<StepId, string> = {
  welcome: "Welcome",
  copy: "Copy the Sheet",
  deploy: "Deploy the web app",
  url: "Paste the web app URL",
  code: "Get the connection code",
  connect: "Connect",
  pace: "Sending pace",
  ai: "AI key (optional)",
  test: "Test email",
  done: "Done",
};

interface StepProps {
  conn: SenderConnection;
  next(): void;
  /** Jumps ahead, marking the current step done. */
  skipTo(id: StepId): void;
}

/** M3 design §3: from "extension installed" to "test email received". */
export function SetupApp() {
  const conn = useSenderConnection();
  const [progress, setProgress] = useState<SetupProgress | null>(null);

  useEffect(() => {
    void loadSetupProgress().then(setProgress);
  }, []);

  if (!progress) return <main aria-busy="true">Loading…</main>;

  const index = STEP_IDS.indexOf(progress.step);
  const go = async (to: StepId, done: StepId | null) => setProgress(await saveSetupStep(progress, done, to));
  const next = () => {
    const to = STEP_IDS[index + 1];
    if (to) void go(to, progress.step);
  };
  const back = () => {
    const to = STEP_IDS[index - 1];
    if (to) void go(to, null);
  };
  const skipTo = (to: StepId) => void go(to, progress.step);
  const reachable = (id: StepId) => id === progress.step || progress.completed.includes(id);

  const props: StepProps = { conn, next, skipTo };
  const body: Record<StepId, ReactNode> = {
    welcome: <Welcome {...props} />,
    copy: <CopySheet {...props} />,
    deploy: <Deploy {...props} />,
    url: <PasteUrl {...props} />,
    code: <GetCode {...props} />,
    connect: <Connect {...props} />,
    pace: <Pace {...props} />,
    ai: <AiKey {...props} />,
    test: <TestEmail {...props} />,
    done: <Done progress={progress} onFinish={async () => setProgress(await markSetupComplete(progress))} />,
  };

  return (
    <main className="wizard">
      <h1>Set up Striker</h1>
      <p className="muted">
        About 10–15 minutes. Your progress is saved after every step, so you can close this tab and come back.
      </p>
      <nav aria-label="Setup steps">
        <ol className="steps">
          {STEP_IDS.map((id, i) => (
            <li key={id}>
              <button
                type="button"
                className="step"
                aria-current={id === progress.step ? "step" : undefined}
                disabled={!reachable(id)}
                onClick={() => void go(id, null)}
              >
                {i + 1}. {TITLES[id]}
                {progress.completed.includes(id) && id !== progress.step ? " ✓" : ""}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <section aria-labelledby="step-h">
        <h2 id="step-h">
          Step {index + 1} of {STEP_IDS.length}: {TITLES[progress.step]}
        </h2>
        {body[progress.step]}
        {index > 0 && !isSetupComplete(progress) && (
          <button type="button" onClick={back}>
            Back
          </button>
        )}
      </section>
    </main>
  );
}

function NextButton({ next, label = "Next", disabled = false }: { next(): void; label?: string; disabled?: boolean }) {
  return (
    <button type="button" className="primary" onClick={next} disabled={disabled}>
      {label}
    </button>
  );
}

function Welcome({ next, skipTo }: StepProps) {
  return (
    <>
      <p>Striker sends your outreach from your own Gmail, at a safe pace. To do that, it sets up two things in your Google account:</p>
      <ul>
        <li>a Google Sheet that holds your queue, send log, exclusions and settings, and</li>
        <li>a small script attached to it that sends the emails.</li>
      </ul>
      <p>
        Both live in <strong>your</strong> account. Nothing is sent to the Striker developer, and there is no Striker
        server.
      </p>
      <NextButton next={next} label="Start" />
      <p className="muted">
        Already deployed your sender and copied its connection code from the Sheet?{" "}
        <button type="button" className="link" onClick={() => skipTo("connect")}>
          I already have a connection code
        </button>
      </p>
    </>
  );
}

function CopySheet({ next }: StepProps) {
  const url = templateCopyUrl();
  return (
    <>
      <p>Make your own copy of the Striker Sheet. Copying the Sheet also copies its script.</p>
      {url ? (
        <button type="button" onClick={() => void openTab(url)}>
          Make my copy
        </button>
      ) : (
        <div className="notice" role="note">
          This build has no template Sheet configured (WXT_TEMPLATE_SHEET_ID). Make a copy of your own Striker Sheet in
          Google Drive (File → Make a copy) instead.
        </div>
      )}
      <p className="muted">Google opens the copy in a new tab. Keep it open for the next steps.</p>
      <NextButton next={next} label="Done, I have my copy" />
    </>
  );
}

function Deploy({ next }: StepProps) {
  return (
    <>
      <ol>
        <li>In your copy of the Sheet, open Extensions → Apps Script.</li>
        <li>Click Deploy → New deployment. Next to "Select type", click the gear and choose Web app.</li>
        <li>
          Set <strong>Execute as: Me</strong> and <strong>Who has access: Anyone</strong>. Striker's script checks a
          secret on every request, so only your extension can use it.
        </li>
        <li>Click Deploy, then Authorize access, and choose your Google account.</li>
      </ol>
      <div className="notice" role="note">
        <strong>"Google hasn't verified this app"?</strong> That's expected: the script is your own copy, not a
        published app. Click Advanced → Go to (your project's name), then Allow.
      </div>
      <NextButton next={next} label="Deployed" />
    </>
  );
}

function PasteUrl({ next }: StepProps) {
  const id = useId();
  const [url, setUrl] = useState("");
  const problem = url.trim() === "" ? null : webAppUrlProblem(url);
  return (
    <>
      <ol>
        <li>
          Copy the <strong>Web app URL</strong> from the deployment dialog. It ends in <code>/exec</code>. (Later you can
          find it under Deploy → Manage deployments.)
        </li>
        <li>
          In the Sheet, open the <strong>Settings</strong> tab and paste it into the value cell of the row{" "}
          <strong>WEBAPP_URL</strong>.
        </li>
      </ol>
      <label htmlFor={`${id}-url`}>Check the URL (optional, not saved)</label>
      <input
        id={`${id}-url`}
        type="text"
        autoComplete="off"
        spellCheck={false}
        placeholder="https://script.google.com/macros/s/…/exec"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
      />
      {url.trim() !== "" && (
        <p className={problem ? "warning" : "status"} role="status">
          {problem ? WEBAPP_URL_HELP[problem] : "That's a web app URL. Paste it into the WEBAPP_URL row."}
        </p>
      )}
      <NextButton next={next} label="Pasted" />
    </>
  );
}

function GetCode({ next }: StepProps) {
  return (
    <>
      <ol>
        <li>
          Back in the Sheet, reload the page if you don't see a <strong>Striker</strong> menu, then choose Striker → Set
          up / repair.
        </li>
        <li>
          If Google asks for access, allow it (including "See your primary Google Account email address"), then run
          Striker → Set up / repair again.
        </li>
        <li>
          Copy the <strong>connection code</strong> it shows. It's shown only once.
        </li>
      </ol>
      <p className="muted">
        If the Sheet says "Striker is set up" without a code, setup was run before: use Striker → Generate new secret
        to get a new code. If it says to paste your web app URL first, go back one step.
      </p>
      <NextButton next={next} label="I have the code" />
    </>
  );
}

function Connect({ conn, next }: StepProps) {
  const [replacing, setReplacing] = useState(false);
  const { sender, status, error } = conn;
  const connected = Boolean(sender && status) && !replacing;
  const versionOk = status ? isSenderVersionSupported(status.version) : false;
  const ready = connected && versionOk && !status?.needsAuthorization;

  return (
    <>
      {!connected ? (
        <>
          <p>Paste the connection code from the Sheet.</p>
          {error && sender && <SenderErrorMessage error={error} />}
          <ConnectForm
            busy={conn.busy}
            connect={conn.connect}
            onConnected={() => setReplacing(false)}
            onCancel={replacing ? () => setReplacing(false) : undefined}
          />
        </>
      ) : (
        status && (
          <>
            <p className="status" role="status">
              Connected to your sender.
            </p>
            <dl className="facts">
              <dt>Version</dt>
              <dd>{status.version ?? "unknown"}</dd>
              <dt>Sheet time zone</dt>
              <dd>{status.sheetTimeZone ?? "unknown"}</dd>
              <dt>Test mode</dt>
              <dd>{status.devMode ? `On (${status.allowlistCount} test ${status.allowlistCount === 1 ? "address" : "addresses"})` : "Off"}</dd>
              <dt>Sending</dt>
              <dd>{status.paused ? "Paused" : "Running"}</dd>
            </dl>
            {!versionOk && (
              <div className="notice" role="note">
                Your sender is older than this extension. Copy the latest script into your Apps Script project and
                deploy a new version (Deploy → Manage deployments → Edit → New version).
              </div>
            )}
            {status.needsAuthorization && (
              <div className="notice" role="note">
                {AUTHORIZATION_HELP}
              </div>
            )}
            <button type="button" onClick={() => setReplacing(true)}>
              Use a different code
            </button>
            <button type="button" onClick={() => void conn.check()} disabled={conn.busy}>
              Check again
            </button>
          </>
        )
      )}
      <NextButton next={next} disabled={!ready} />
    </>
  );
}

function Pace({ conn, next }: StepProps) {
  const id = useId();
  /** What the connected Sheet uses now: never overwritten without the user changing it here. */
  const sheet = conn.status?.settings;
  const [isNew, setIsNew] = useState<boolean | null>(null);
  const [cap, setCap] = useState(sheet ? String(sheet.dailySends) : "");
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<SenderError | null>(null);
  const [busy, setBusy] = useState(false);

  const choose = (value: boolean) => {
    setIsNew(value);
    setCap(String(value ? SUGGESTED_CAP_NEW_ACCOUNT : DEFAULT_DAILY_SENDS));
    setSaved(null);
  };

  /** Keeps the Sheet as it is: nothing is sent to it. */
  async function keep() {
    if (!sheet) return;
    const final = await saveSendSettings(sheet);
    await recordStartingCap(final.dailySends);
    setCap(String(final.dailySends));
    setSaved(describeSettings(final));
  }

  async function save() {
    if (sheet && Number(cap) === sheet.dailySends) return keep();
    setBusy(true);
    setError(null);
    try {
      // The Sheet is the source of truth: change only the daily cap.
      const base = sheet ?? (await loadSendSettings());
      // A fixed number a day here; a range can be set later in Settings.
      const local = await saveSendSettings({ ...base, dailySends: Number(cap), dailySendsMin: Number(cap) });
      const r = await conn.pushSettings(local);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      const final = await saveSendSettings(r.data.settings);
      await recordStartingCap(final.dailySends);
      setCap(String(final.dailySends));
      setSaved(describeSettings(final));
    } finally {
      setBusy(false);
    }
  }

  const changes = sheet !== undefined && cap.trim() !== "" && Number(cap) !== sheet.dailySends;

  return (
    <>
      {sheet && (
        <div className="notice" role="group" aria-label="Your Sheet's pace">
          <p>
            Your Sheet is set to <strong>{sheet.dailySends} emails a day</strong>. Keep it, or choose a new pace below.
          </p>
          <button type="button" className="primary" onClick={() => void keep()} disabled={busy}>
            Keep {sheet.dailySends} a day
          </button>
        </div>
      )}
      <fieldset>
        <legend>Is this Gmail account new, or rarely used for sending?</legend>
        <label>
          <input type="radio" name={`${id}-new`} checked={isNew === true} onChange={() => choose(true)} />
          Yes
        </label>
        <label>
          <input type="radio" name={`${id}-new`} checked={isNew === false} onChange={() => choose(false)} />
          No, I send email from it regularly
        </label>
      </fieldset>
      {isNew !== null && (
        <>
          <p className="muted">
            {isNew
              ? `New or quiet accounts should start slowly: ${SUGGESTED_CAP_NEW_ACCOUNT} emails a day. Striker records this as your starting point.`
              : `Established accounts can start at ${DEFAULT_DAILY_SENDS} emails a day and later go up to ${MAX_DAILY_SENDS}, gradually.`}
          </p>
          <label htmlFor={`${id}-cap`}>Emails per day</label>
          <input
            id={`${id}-cap`}
            type="number"
            min={1}
            max={MAX_DAILY_SENDS}
            step={1}
            value={cap}
            onChange={(e) => {
              setCap(e.target.value);
              setSaved(null);
            }}
          />
          <button type="button" onClick={() => void save()} disabled={busy}>
            {busy ? "Saving…" : changes ? `Change my Sheet from ${sheet!.dailySends} to ${cap} a day` : "Save to my Sheet"}
          </button>
        </>
      )}
      {error && <SenderErrorMessage error={error} />}
      {saved && (
        <p className="status" role="status">
          Saved. Your sender now uses: {saved}.
        </p>
      )}
      <NextButton next={next} disabled={!saved} />
    </>
  );
}

function AiKey({ next }: StepProps) {
  return (
    <>
      <GeminiKeySection />
      <NextButton next={next} label="Next (or skip)" />
    </>
  );
}

const UNSURE: ReadonlySet<SenderError["kind"]> = new Set(["offline", "unreadable", "timeout", "send_failed", "internal_error", "other"]);
/** Refusals after which a test email from earlier today may be what the user needs (status is re-read). */
const REFUSED_TODAY: ReadonlySet<SenderError["kind"]> = new Set(["test_limit_reached", "cap_reached"]);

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

function Done({ progress, onFinish }: { progress: SetupProgress; onFinish(): Promise<void> }) {
  if (isSetupComplete(progress)) {
    return (
      <>
        <p className="status" role="status">
          Setup is complete.
        </p>
        <p>Open Striker from the toolbar icon to see your sender's status in the side panel.</p>
        <button type="button" onClick={() => void openApp(ROUTES.settings)}>
          Open settings
        </button>
      </>
    );
  }
  return (
    <>
      <p>
        Your sender is ready in <strong>test mode</strong>: only your test addresses receive email, everyone else is skipped. Try Striker on addresses you
        own first.
      </p>
      <LearnMore summary="How to send for real">
        <p>In your Sheet's Settings tab, set the row DEV_MODE to FALSE. Your test addresses are in the row DEV_ALLOWLIST. Striker never turns test mode off for you.</p>
      </LearnMore>
      <button type="button" className="primary" onClick={() => void onFinish()}>
        Finish setup
      </button>
    </>
  );
}
