/**
 * The setup tasks that can wait (moved out of the wizard): an AI key, your
 * name and signature, a test email to yourself. Home lists them under
 * "Finish setup" until they're done.
 */
import { useEffect, useId, useState } from "react";
import { SenderErrorMessage } from "@/components/SenderErrorMessage";
import { SendForRealOffer } from "@/components/TestModeSwitch";
import { Card, Field, PageHeader } from "@/components/ui";
import { GEMINI_KEY_URL, GeminiKeySection } from "@/entrypoints/options/OptionsApp";
import { type SenderConnection, useSenderConnection } from "@/hooks/useSenderConnection";
import { DEFAULT_OPT_OUT_LINE } from "@/shared/optout";
import { formatClock, isSameDayIn } from "@/shared/statusText";
import type { TestEmailResult } from "@/shared/types";
import { loadSender } from "@/utils/connection";
import { testEmailConfirmedItem } from "@/utils/finishSetup";
import { type PreferencesForm, toForm, validatePreferences } from "@/utils/preferences";
import { loadPreferences, savePreferences } from "@/utils/profileStore";
import { type SenderError, callSender } from "@/utils/sender";

export function FinishSetupScreen() {
  const conn = useSenderConnection();
  return (
    <main className="wizard">
      <PageHeader title="Finish setup" hint="Each part is optional and can be done in any order." />
      <Card title="AI key (optional)">
        <p>
          Striker uses Google's Gemini to research companies and draft emails. A free key takes a minute:{" "}
          <a href={GEMINI_KEY_URL} target="_blank" rel="noreferrer">
            open Google AI Studio
          </a>
          , click <strong>Create API key</strong>, copy it and paste it below.
        </p>
        <GeminiKeySection />
      </Card>
      <Card title="Your name and signature">
        <YouAndSignature />
      </Card>
      <Card title="Send yourself a test email">
        {conn.sender ? <TestEmail conn={conn} /> : <p className="muted">Connect your sender first: open Set up.</p>}
      </Card>
    </main>
  );
}

function YouAndSignature() {
  const id = useId();
  const [form, setForm] = useState<PreferencesForm | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof PreferencesForm, string>>>({});
  const [other, setOther] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    void loadPreferences().then((p) => setForm(toForm(p)));
  }, []);
  if (!form) return <p aria-busy="true">Loading…</p>;

  const set = (k: "yourName" | "signature" | "optOutLine") => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  async function save() {
    if (!form) return;
    setSaved(false);
    const r = validatePreferences(form);
    // Only the three fields on this screen can be wrong here; the rest keep their saved values or defaults.
    const mine = r.ok ? {} : Object.fromEntries(Object.entries(r.errors).filter(([k]) => k === "yourName" || k === "signature" || k === "optOutLine"));
    setErrors(mine);
    setOther(!r.ok && Object.keys(mine).length === 0);
    if (!r.ok) return;
    setBusy(true);
    try {
      await savePreferences(r.preferences);
      setSaved(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p>How your emails end. Your resume and job preferences are in Your email.</p>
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
      <button type="button" className="primary" onClick={() => void save()} disabled={busy}>
        {busy ? "Saving…" : "Save"}
      </button>
      {saved && (
        <span className="status" role="status">
          {" "}
          Saved.
        </span>
      )}
    </>
  );
}

const UNSURE: ReadonlySet<SenderError["kind"]> = new Set(["offline", "unreadable", "timeout", "send_failed", "internal_error", "other"]);
/** Refusals after which a test email from earlier today may be what the user needs (status is re-read). */
const REFUSED_TODAY: ReadonlySet<SenderError["kind"]> = new Set(["test_limit_reached", "cap_reached", "google_limit"]);

function TestEmail({ conn }: { conn: SenderConnection }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TestEmailResult | null>(null);
  const [error, setError] = useState<SenderError | null>(null);
  const [unsure, setUnsure] = useState(false);
  const [arrived, setArrivedState] = useState<boolean | null>(null);
  const setArrived = (v: boolean | null) => {
    setArrivedState(v);
    if (v === true) void testEmailConfirmedItem.setValue(true);
  };

  /** Never retried (§1.3): after an unclear failure, re-read status and ask the user to check their inbox. */
  async function send() {
    setBusy(true);
    setError(null);
    setUnsure(false);
    setArrived(null);
    try {
      const sender = await loadSender();
      if (!sender) {
        setError({ kind: "invalid_connection", message: "Not connected to your sender. Run setup first." });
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
      {arrived === true && (
        <>
          <p className="status" role="status">
            Good: sending works.
          </p>
          <SendForRealOffer conn={conn} />
        </>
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
    </>
  );
}

