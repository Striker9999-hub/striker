import { BUDGET_LIMITS, effectiveBudget, forgetLearnedLimit, loadBudgetSetting, loadLearnedLimit, loadUsage, saveBudget, type LearnedLimit, type Usage } from "@/utils/geminiUsage";
import { loadNotNowDays, NOT_NOW_DAYS, saveNotNowDays } from "@/utils/notNow";
import { type FormEvent, useEffect, useId, useState } from "react";
import {
  DEFAULT_WINDOW_END,
  DEFAULT_WINDOW_START,
  GENTLE_DAILY_SENDS,
  MAX_DAILY_SENDS,
  MIN_GAP_MINUTES,
  type SendSettings,
} from "@/shared/limits";
import { SenderErrorMessage } from "@/components/SenderErrorMessage";
import { NEEDS_LATEST_SENDER } from "@/components/UpdateBanner";
import { type SenderConnection, useSenderConnection } from "@/hooks/useSenderConnection";
import { senderCall } from "@/utils/campaign";
import { describeSettings, settingsDiffer } from "@/utils/connection";
import { type KeyTestResult, testGeminiKey } from "@/utils/gemini";
import type { SenderError } from "@/utils/sender";
import { type SetupProgress, isSetupComplete, loadSetupProgress, openSetupPage } from "@/utils/setup";
import { ConnectionSection } from "./ConnectionSection";
import { useExactMatchesItem } from "@/utils/websiteFinder";
import { templateUnresearchedItem } from "@/utils/draftStore";
import {
  deleteAllLocalData,
  geminiKeyWarning,
  loadGeminiKey,
  loadSendSettings,
  saveGeminiKey,
  saveSendSettings,
} from "@/utils/settings";

const WEEKDAYS: readonly [number, string][] = [
  [1, "Mon"],
  [2, "Tue"],
  [3, "Wed"],
  [4, "Thu"],
  [5, "Fri"],
];

/** Shown but never selectable: weekends are reserved for FR29 (M8). */
const WEEKEND: readonly [number, string][] = [
  [6, "Sat"],
  [0, "Sun"],
];
export const WEEKEND_NOTE = "Weekend sending is only for warm weekend notes (FR29, coming in M8). Regular emails send Mon–Fri.";

export function OptionsApp() {
  const conn = useSenderConnection();
  const [progress, setProgress] = useState<SetupProgress | null>(null);
  useEffect(() => {
    void loadSetupProgress().then(setProgress);
  }, []);
  return (
    <main>
      <h1>Settings</h1>
      <p className="sub">Stored only in this browser. Sending settings are also saved to your own Google Sheet.</p>
      {progress && !isSetupComplete(progress) && (
        <div className="notice" role="note">
          Setup isn't finished.{" "}
          <button type="button" className="link" onClick={() => void openSetupPage()}>
            Open the setup guide
          </button>
        </div>
      )}
      <h2 className="group-h">Sender</h2>
      <ConnectionSection conn={conn} />
      <SendingSection conn={conn} />
      <PauseAlertSection conn={conn} />
      <NotNowSection />
      <h2 className="group-h">AI and drafting</h2>
      <GeminiKeySection />
      <GeminiBudgetSection />
      <FindWebsiteSection />
      <DraftingSection />
      <h2 className="group-h">Your data</h2>
      <DeleteSection />
    </main>
  );
}

/** "Not now" cooldown (sender 1.7.0): days before such a contact may get a new email. */
export function NotNowSection() {
  const id = useId();
  const [value, setValue] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => {
    void loadNotNowDays().then((d) => setValue(String(d)));
  }, []);
  if (value === null) return null;
  return (
    <section aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>Not now</h2>
      <p className="muted">
        When you mark a reply Not now, Striker sends that person no follow-up and treats them as already contacted. After this many days you can
        email them again (once, if nothing went to them since). Opted out is different: it's permanent.
      </p>
      <label htmlFor={`${id}-d`}>
        Days before contacting again ({NOT_NOW_DAYS.min}–{NOT_NOW_DAYS.max})
      </label>
      <input
        id={`${id}-d`}
        type="number"
        min={NOT_NOW_DAYS.min}
        max={NOT_NOW_DAYS.max}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setSaved(null);
        }}
      />
      <button
        type="button"
        onClick={async () => {
          const d = await saveNotNowDays(value);
          setValue(String(d));
          setSaved(`Saved: ${d} days.`);
        }}
      >
        Save
      </button>
      {saved && (
        <p role="status" className="status">
          {saved}
        </p>
      )}
    </section>
  );
}

/** Unresearched companies get the template without asking (off by default). */
export function DraftingSection() {
  const id = useId();
  const [on, setOn] = useState<boolean | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    void templateUnresearchedItem.getValue().then((v) => setOn(v === true));
  }, []);
  if (on === null) return null;
  return (
    <section aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>Drafting</h2>
      <p className="muted">
        Companies whose research failed, was thin or found nothing, and companies without a website, always get your template. Companies you haven't
        researched yet are left out of a batch until you research them or choose your template.
      </p>
      <label>
        <input
          type="checkbox"
          checked={on}
          onChange={async (e) => {
            const v = e.target.checked;
            await templateUnresearchedItem.setValue(v);
            setOn(v);
            setNote(v ? "Companies that aren't researched will get your template." : "Companies that aren't researched will be left out until you choose.");
          }}
        />{" "}
        Always use my template for companies that aren't researched
      </label>
      <p className="muted">You still review and approve every email before it's sent.</p>
      {note && (
        <p role="status" className="status">
          {note}
        </p>
      )}
    </section>
  );
}

/** M5.1 W3: use exact website matches without the found-websites list. Off by default. */
export function FindWebsiteSection() {
  const id = useId();
  const [on, setOn] = useState<boolean | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    void useExactMatchesItem.getValue().then((v) => setOn(v === true));
  }, []);
  if (on === null) return null;
  return (
    <section aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>Finding company websites</h2>
      <p className="muted">
        For contacts with a personal address and no website, research looks for the company's website from its name. Only an exact match is
        ever used: the full company name on the homepage, an address built from that name, and no other possible website. Anything else gets
        your template.
      </p>
      <label>
        <input
          type="checkbox"
          checked={on}
          onChange={async (e) => {
            const v = e.target.checked;
            await useExactMatchesItem.setValue(v);
            setOn(v);
            setNote(v ? "Exact matches will be used without asking." : "Exact matches will be listed for you to confirm.");
          }}
        />{" "}
        Use exact matches without asking
      </label>
      <p className="muted">This skips the "Found websites" list. Every email is still reviewed and approved by you before it's sent.</p>
      {note && (
        <p role="status" className="status">
          {note}
        </p>
      )}
    </section>
  );
}

/** R8: one daily request budget shared by research, drafting and resume reading. */
export function GeminiBudgetSection() {
  const id = useId();
  const [value, setValue] = useState("");
  const [usage, setUsage] = useState<Usage | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [setting, setSetting] = useState<number | null>(null);
  const [learned, setLearned] = useState<LearnedLimit | null>(null);
  useEffect(() => {
    void Promise.all([loadBudgetSetting(), loadUsage(), loadLearnedLimit()]).then(([b, u, l]) => {
      setValue(String(b));
      setSetting(b);
      setUsage(u);
      setLearned(l);
    });
  }, []);
  const stopsAt = setting === null ? null : effectiveBudget(setting, learned);
  return (
    <section aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>Daily Gemini budget</h2>
      <p className="muted">
        Gemini's free tier allows only a limited number of requests a day (Google doesn't say how many are left). Striker counts its own requests
        for research, drafting and reading your resume in one daily total, and stops research and drafting at this budget. The count resets at
        midnight Pacific time.
      </p>
      <label htmlFor={`${id}-b`}>Requests per day</label>
      <input
        id={`${id}-b`}
        type="number"
        min={BUDGET_LIMITS.min}
        max={BUDGET_LIMITS.max}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setSaved(null);
        }}
      />
      <button
        type="button"
        onClick={async () => {
          const b = await saveBudget(value);
          setValue(String(b));
          setSetting(b);
          setSaved(`Saved: ${b} requests a day.`);
        }}
      >
        Save budget
      </button>
      {usage && (
        <p className="muted">
          Used today: {usage.requests} (research {usage.byKind.research}, drafting {usage.byKind.drafting}, resume {usage.byKind.profile}).
        </p>
      )}
      {learned && setting !== null && stopsAt !== null && stopsAt < setting && (
        <p className="warning">
          On {learned.day} Gemini refused after {learned.accepted} requests, fewer than your budget, so Striker stops at {stopsAt} a day to keep a
          margin.{" "}
          <button
            type="button"
            className="link"
            onClick={async () => {
              await forgetLearnedLimit();
              setLearned(null);
            }}
          >
            Forget this limit
          </button>
        </p>
      )}
      {saved && (
        <p role="status" className="status">
          {saved}
        </p>
      )}
    </section>
  );
}

export function GeminiKeySection() {
  const id = useId();
  const [key, setKey] = useState("");
  const [show, setShow] = useState(false);
  const [status, setStatus] = useState("");
  const [test, setTest] = useState<KeyTestResult | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    void loadGeminiKey().then(setKey);
  }, []);

  async function onTest() {
    setTesting(true);
    setTest(null);
    try {
      setTest(await testGeminiKey(key));
    } finally {
      setTesting(false);
    }
  }

  const warning = geminiKeyWarning(key);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    await saveGeminiKey(key);
    setStatus(key.trim() === "" ? "Key removed." : "Key saved.");
  }

  return (
    <section aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>Gemini API key</h2>
      <p className="muted">
        Striker drafts emails with your own Gemini key. Version 1 supports the free tier only. Create a key in Google AI
        Studio. It is stored only in this browser and is never sent to the Striker developer.
      </p>
      <div className="notice" role="note">
        <strong>Free-tier privacy notice.</strong> On Gemini's free tier, Google may use what Striker sends (your
        resume details, contact names and roles, company research and drafts) to improve its products, and human
        reviewers may read it. Don't add anything you wouldn't want reviewed. Free-tier rate limits also apply, and
        drafting pauses when you hit them.
      </div>
      <form onSubmit={onSubmit}>
        <label htmlFor={`${id}-key`}>API key</label>
        <input
          id={`${id}-key`}
          type={show ? "text" : "password"}
          autoComplete="off"
          spellCheck={false}
          value={key}
          onChange={(e) => {
            setKey(e.target.value);
            setStatus("");
            setTest(null);
          }}
          aria-describedby={warning ? `${id}-warn` : undefined}
        />
        {warning && (
          <p id={`${id}-warn`} className="warning" role="status">
            {warning}
          </p>
        )}
        <button type="submit" className="primary">
          Save key
        </button>
        <button type="button" onClick={() => setShow((s) => !s)} aria-pressed={show}>
          {show ? "Hide key" : "Show key"}
        </button>
        <button type="button" onClick={() => void onTest()} disabled={testing || key.trim() === ""}>
          {testing ? "Testing…" : "Test key"}
        </button>
        {test && (
          <p className={test.ok ? "status" : "warning"} role="status">
            {test.message}
          </p>
        )}
        {status && (
          <p className="status" role="status">
            {status}
          </p>
        )}
      </form>
    </section>
  );
}

/** Shown when the daily maximum is above GENTLE_DAILY_SENDS. */
export const DELIVERABILITY_NOTE = "Higher volumes from a personal Gmail can hurt deliverability. Increase gradually.";

interface SendForm {
  dailyMin: string;
  dailySends: string;
  gapMin: string;
  gapMax: string;
  days: number[];
  start: string;
  end: string;
  fallbackTimeZone: string;
}

function toForm(s: SendSettings): SendForm {
  return {
    dailyMin: String(s.dailySendsMin),
    dailySends: String(s.dailySends),
    gapMin: String(s.gapRangeMinutes[0]),
    gapMax: String(s.gapRangeMinutes[1]),
    days: [...s.sendWindow.days],
    start: s.sendWindow.start,
    end: s.sendWindow.end,
    fallbackTimeZone: s.sendWindow.fallbackTimeZone ?? "",
  };
}

function numberOrUndefined(v: string): number | undefined {
  if (v.trim() === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

/** Describes every value the limits changed, so nothing is adjusted silently. */
function adjustments(form: SendForm, saved: SendSettings): string[] {
  const out: string[] = [];
  if (form.dailySends !== String(saved.dailySends)) out.push(`Most emails per day set to ${saved.dailySends} (1–${MAX_DAILY_SENDS}).`);
  if (form.dailyMin !== String(saved.dailySendsMin)) out.push(`Fewest emails per day set to ${saved.dailySendsMin} (1 up to the most per day).`);
  if (form.gapMin !== String(saved.gapRangeMinutes[0]) || form.gapMax !== String(saved.gapRangeMinutes[1])) {
    out.push(
      `Gap set to ${saved.gapRangeMinutes[0]}–${saved.gapRangeMinutes[1]} minutes (never under ${MIN_GAP_MINUTES}).`,
    );
  }
  if (form.days.length !== saved.sendWindow.days.length) out.push("At least one weekday is required; Mon–Fri restored.");
  if (form.start !== saved.sendWindow.start || form.end !== saved.sendWindow.end) {
    out.push(
      `Window set to ${saved.sendWindow.start}–${saved.sendWindow.end} (within ${DEFAULT_WINDOW_START}–${DEFAULT_WINDOW_END}, start before end).`,
    );
  }
  if (form.fallbackTimeZone.trim() !== (saved.sendWindow.fallbackTimeZone ?? "")) {
    out.push(`"${form.fallbackTimeZone.trim()}" isn't a recognised time zone; the Sheet's time zone will be used.`);
  }
  return out;
}

/**
 * M3 §2.2: the Sheet is the source of truth. Saving pushes to the sender
 * when connected; when the Sheet was edited by hand, both are shown and the
 * user picks. Nothing is overwritten silently.
 */
function SendingSection({ conn }: { conn: SenderConnection }) {
  const id = useId();
  const [form, setForm] = useState<SendForm | null>(null);
  const [stored, setStored] = useState<SendSettings | null>(null);
  const [status, setStatus] = useState("");
  const [notes, setNotes] = useState<string[]>([]);
  const [pushError, setPushError] = useState<SenderError | null>(null);

  useEffect(() => {
    void loadSendSettings().then((s) => {
      setStored(s);
      setForm(toForm(s));
    });
  }, []);

  if (!form || !stored) return <section aria-busy="true">Loading…</section>;

  const connected = Boolean(conn.sender);
  const sheet = connected ? conn.status?.settings : undefined;
  const differs = sheet !== undefined && settingsDiffer(stored, sheet);

  const set = (patch: Partial<SendForm>) => {
    setForm({ ...form, ...patch });
    setStatus("");
    setNotes([]);
    setPushError(null);
  };

  /** Saves locally, then (when connected) pushes and keeps what the Sheet stored. */
  async function saveAndPush(input: unknown, formForNotes: SendForm): Promise<void> {
    let saved = await saveSendSettings(input);
    setPushError(null);
    if (!connected) {
      setStatus("Saved in this browser. Not yet sent to your sender: connect it above.");
    } else {
      const r = await conn.pushSettings(saved);
      if (r.ok) {
        saved = await saveSendSettings(r.data.settings);
        setStatus("Saved and sent to your sender.");
      } else {
        setStatus("Saved in this browser, but not sent to your sender.");
        setPushError(r.error);
      }
    }
    setStored(saved);
    setNotes(adjustments(formForNotes, saved));
    setForm(toForm(saved));
  }

  async function applySheetValues() {
    if (!sheet) return;
    const saved = await saveSendSettings(sheet);
    setStored(saved);
    setForm(toForm(saved));
    setNotes([]);
    setPushError(null);
    setStatus("Using your Sheet's values.");
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    await saveAndPush({
      dailySends: numberOrUndefined(form.dailySends),
      dailySendsMin: numberOrUndefined(form.dailyMin) ?? numberOrUndefined(form.dailySends),
      gapRangeMinutes: [numberOrUndefined(form.gapMin), numberOrUndefined(form.gapMax)],
      sendWindow: {
        days: form.days,
        start: form.start,
        end: form.end,
        fallbackTimeZone: form.fallbackTimeZone.trim() || null,
      },
    }, form);
  }

  const toggleDay = (day: number) =>
    set({ days: form.days.includes(day) ? form.days.filter((d) => d !== day) : [...form.days, day].sort((a, b) => a - b) });

  return (
    <section aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>Sending limits</h2>
      <p className="muted">
        These protect your Gmail account and can only be made stricter: at most {MAX_DAILY_SENDS} emails a day, a
        random gap of at least {MIN_GAP_MINUTES} minutes, weekdays between {DEFAULT_WINDOW_START} and{" "}
        {DEFAULT_WINDOW_END} in the recipient's time zone. If your Gmail account is new or rarely used, start lower.
      </p>
      {differs && sheet && (
        <div className="notice" role="group" aria-label="Settings differ">
          <p>
            <strong>Your Sheet's settings differ from this browser's.</strong> Your sender uses the Sheet's.
          </p>
          <ul>
            <li>Sheet: {describeSettings(sheet)}</li>
            <li>This browser: {describeSettings(stored)}</li>
          </ul>
          <button type="button" onClick={() => void applySheetValues()}>
            Use the Sheet's values
          </button>
          <button type="button" onClick={() => void saveAndPush(stored, toForm(stored))}>
            Overwrite with these
          </button>
        </div>
      )}
      <form onSubmit={onSubmit} noValidate>
        <p className="muted">
          Each day your sender picks a total between min and max, fixed for that day (your Sheet's time zone). The same number for both
          sends that many every day.
        </p>
        <div className="row">
          <fieldset className="daily-range">
            <legend>Emails per day</legend>
            <label htmlFor={`${id}-dmin`}>min</label>
            <input
              id={`${id}-dmin`}
              aria-label="Emails per day (min)"
              type="number"
              min={1}
              max={MAX_DAILY_SENDS}
              step={1}
              value={form.dailyMin}
              onChange={(e) => set({ dailyMin: e.target.value })}
            />
            <span aria-hidden="true">/</span>
            <label htmlFor={`${id}-daily`}>max</label>
            <input
              id={`${id}-daily`}
              aria-label="Emails per day (max)"
              type="number"
              min={1}
              max={MAX_DAILY_SENDS}
              step={1}
              value={form.dailySends}
              // A fixed number (min = max) stays fixed while you type a new max.
              onChange={(e) => set(form.dailyMin === form.dailySends ? { dailySends: e.target.value, dailyMin: e.target.value } : { dailySends: e.target.value })}
            />
          </fieldset>
          <div>
            <label htmlFor={`${id}-gmin`}>Gap from (minutes)</label>
            <input
              id={`${id}-gmin`}
              type="number"
              min={MIN_GAP_MINUTES}
              step={0.5}
              value={form.gapMin}
              onChange={(e) => set({ gapMin: e.target.value })}
            />
          </div>
          <div>
            <label htmlFor={`${id}-gmax`}>Gap to (minutes)</label>
            <input
              id={`${id}-gmax`}
              type="number"
              min={MIN_GAP_MINUTES}
              step={0.5}
              value={form.gapMax}
              onChange={(e) => set({ gapMax: e.target.value })}
            />
          </div>
        </div>
        {Number(form.dailySends) > GENTLE_DAILY_SENDS && (
          <p className="notice" role="note">
            {DELIVERABILITY_NOTE}
          </p>
        )}
        <fieldset>
          <legend>Sending days</legend>
          {WEEKDAYS.map(([day, name]) => (
            <label key={day}>
              <input type="checkbox" checked={form.days.includes(day)} onChange={() => toggleDay(day)} />
              {name}
            </label>
          ))}
          {WEEKEND.map(([day, name]) => (
            <label key={day} className="muted">
              <input type="checkbox" checked={false} disabled aria-describedby={`${id}-weekend`} readOnly />
              {name}
            </label>
          ))}
          <p id={`${id}-weekend`} className="muted">
            {WEEKEND_NOTE}
          </p>
        </fieldset>
        <div className="row">
          <div>
            <label htmlFor={`${id}-start`}>Start</label>
            <input
              id={`${id}-start`}
              type="time"
              min={DEFAULT_WINDOW_START}
              max={DEFAULT_WINDOW_END}
              value={form.start}
              onChange={(e) => set({ start: e.target.value })}
            />
          </div>
          <div>
            <label htmlFor={`${id}-end`}>Stop</label>
            <input
              id={`${id}-end`}
              type="time"
              min={DEFAULT_WINDOW_START}
              max={DEFAULT_WINDOW_END}
              value={form.end}
              onChange={(e) => set({ end: e.target.value })}
            />
          </div>
          <div>
            <label htmlFor={`${id}-tz`}>Fallback time zone</label>
            <input
              id={`${id}-tz`}
              type="text"
              placeholder="e.g. Europe/London"
              value={form.fallbackTimeZone}
              onChange={(e) => set({ fallbackTimeZone: e.target.value })}
              aria-describedby={`${id}-tzhelp`}
            />
          </div>
        </div>
        <p id={`${id}-tzhelp`} className="muted">
          Used when a contact's time zone is unknown. Leave blank to use your Google Sheet's time zone.
        </p>
        <button type="submit" className="primary" disabled={differs} aria-describedby={differs ? `${id}-choose` : undefined}>
          Save sending settings
        </button>
        {differs && (
          <p id={`${id}-choose`} className="muted">
            Choose which settings to keep above first, so your Sheet is never overwritten by mistake.
          </p>
        )}
        {pushError && <SenderErrorMessage error={pushError} />}
        {status && (
          <div role="status">
            <p className="status">{status}</p>
            {notes.length > 0 && (
              <ul className="warning">
                {notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </form>
    </section>
  );
}

/** M7 C12: the sender's optional email to you when it pauses itself (ALERT_EMAIL in the Sheet). */
function PauseAlertSection({ conn }: { conn: SenderConnection }) {
  const id = useId();
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const status = conn.status;
  if (!conn.sender || !status) return null;
  const supported = typeof status.alertEmail === "boolean";
  return (
    <section aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>Pause alerts</h2>
      <p className="muted">
        When your sender pauses itself (Gmail's limit, lost permission, or bounces), it can email you, and only you, once per pause. The email counts
        toward your daily limit. The extension also shows a "!" on its icon.
      </p>
      {supported ? (
        <label>
          <input
            type="checkbox"
            checked={status.alertEmail === true}
            disabled={saving}
            onChange={async (e) => {
              const on = e.target.checked;
              setSaving(true);
              setNote(null);
              try {
                const r = await senderCall("pushSettings", { alertEmail: on });
                if (r.ok) {
                  conn.update({ ...status, alertEmail: r.data.alertEmail ?? on });
                  setNote({ ok: true, text: on ? "Pause alerts are on." : "Pause alerts are off." });
                } else setNote({ ok: false, text: r.error.message });
              } finally {
                setSaving(false);
              }
            }}
          />{" "}
          Email me when the sender pauses itself
        </label>
      ) : (
        <p className="muted">Pause alerts: {NEEDS_LATEST_SENDER.toLowerCase()}</p>
      )}
      {note && (
        <p role="status" className={note.ok ? "status" : "warning"}>
          {note.text}
        </p>
      )}
    </section>
  );
}

function DeleteSection() {
  const id = useId();
  const [confirming, setConfirming] = useState(false);
  const [status, setStatus] = useState("");

  async function onDelete() {
    await deleteAllLocalData();
    setConfirming(false);
    setStatus("All Striker data in this browser was deleted. Reload the page to start fresh.");
  }

  return (
    <section aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>Delete all data</h2>
      <p className="muted">
        Removes your Gemini key, settings, contact lists and anything else Striker stored in this browser. Your queue and send history
        live in your own Google Sheet: to remove them, delete that Sheet in Google Drive. Keep the Exclusions tab if you
        want opt-outs to stay honoured.
      </p>
      {!confirming ? (
        <button type="button" className="danger" onClick={() => setConfirming(true)}>
          Delete all data…
        </button>
      ) : (
        <div role="group" aria-label="Confirm deletion">
          <p>This can't be undone.</p>
          <button type="button" className="danger" onClick={() => void onDelete()}>
            Yes, delete everything
          </button>
          <button type="button" onClick={() => setConfirming(false)}>
            Cancel
          </button>
        </div>
      )}
      {status && (
        <p className="status" role="status">
          {status}
        </p>
      )}
    </section>
  );
}
