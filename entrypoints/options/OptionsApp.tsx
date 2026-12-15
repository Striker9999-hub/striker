import { localWindowText, zoneChoices, zoneCity } from "@/utils/timeZones";
import { useUnsaved } from "@/hooks/useUnsaved";
import { BUDGET_LIMITS, effectiveBudget, forgetLearnedLimit, loadBudgetSetting, loadLearnedLimit, loadUsage, saveBudget, type LearnedLimit, type Usage } from "@/utils/geminiUsage";
import { Section, SectionScope, useSectionSaved } from "@/components/Section";
import { loadNotNowDays, NOT_NOW_DAYS, saveNotNowDays } from "@/utils/notNow";
import { FOLLOW_UP_DAYS, loadFollowUpDays, saveFollowUpDays } from "@/utils/followUps";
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
import { useConfirm } from "@/components/Dialog";
import { InfoTip, LearnMore, PageHeader } from "@/components/ui";
import { type SenderConnection, useSenderConnection } from "@/hooks/useSenderConnection";
import { senderCall } from "@/utils/campaign";
import { describeSettings, settingsDiffer } from "@/utils/connection";
import { type KeyTestResult, testGeminiKey } from "@/utils/gemini";
import type { SenderError } from "@/utils/sender";
import { type SetupProgress, isSetupComplete, loadSetupProgress, openSetupPage } from "@/utils/setup";
import { AiProvidersSection } from "./AiProvidersSection";
import { YourEmailSections } from "@/entrypoints/profile/ProfileApp";
import { loadTheme, saveTheme, THEME_LABELS, THEMES, type Theme } from "@/utils/theme";
import { ConnectionSection } from "./ConnectionSection";
import { useExactMatchesItem } from "@/utils/websiteFinder";
import { fullAiDraftsItem, templateUnresearchedItem } from "@/utils/draftStore";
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
export const WEEKEND_NOTE = "Weekends are kept for warm weekend notes (coming soon). Emails send Mon–Fri.";

/** Where a Gemini API key is created (M11 §4.1 item 5). */
export const GEMINI_KEY_URL = "https://aistudio.google.com/apikey";

export function OptionsApp() {
  const conn = useSenderConnection();
  const [progress, setProgress] = useState<SetupProgress | null>(null);
  useEffect(() => {
    void loadSetupProgress().then(setProgress);
  }, []);
  return (
    <main>
      <PageHeader title="Settings" hint="Kept in this browser. Sending settings also go to your Sheet." />
      {progress && !isSetupComplete(progress) && (
        <div className="notice" role="note">
          Setup isn't finished.{" "}
          <button type="button" className="link" onClick={() => void openSetupPage()}>
            Open the setup guide
          </button>
        </div>
      )}
      <h2 className="group-h" id="your-email">Your email</h2>
      <YourEmailSections />
      <h2 className="group-h">Sender</h2>
      <SectionScope>
        <ConnectionSection conn={conn} />
      </SectionScope>
      <SectionScope>
        <SendingSection conn={conn} />
      </SectionScope>
      <h2 className="group-h">AI</h2>
      <SectionScope>
        <GeminiKeySection />
      </SectionScope>
      <h2 className="group-h">Appearance</h2>
      <SectionScope>
        <AppearanceSection />
      </SectionScope>
      <h2 className="group-h">Your data</h2>
      <SectionScope>
        <DeleteSection />
      </SectionScope>
      <details className="advanced" id="advanced">
        <summary>
          <h2 className="group-h">Advanced</h2>
        </summary>
        <p className="muted">Safe defaults are already set. Change these only if you need to.</p>
        <SectionScope>
          <PauseAlertSection conn={conn} />
        </SectionScope>
        <SectionScope>
          <NotNowSection />
        </SectionScope>
        <SectionScope>
          <FollowUpSection />
        </SectionScope>
        <SectionScope>
          <GeminiBudgetSection />
        </SectionScope>
        <SectionScope>
          <AiProvidersSection />
        </SectionScope>
        <SectionScope>
          <FindWebsiteSection />
        </SectionScope>
        <SectionScope>
          <DraftingSection />
        </SectionScope>
      </details>
    </main>
  );
}

/** Dark (default), Light or Follow system; applies at once, on every Striker page. */
export function AppearanceSection() {
  const [theme, setTheme] = useState<Theme>(loadTheme);
  return (
    <Section title="Theme" done summary={THEME_LABELS[theme]}>
      <fieldset>
        <legend className="sr-only">Theme</legend>
        {THEMES.map((t) => (
          <label key={t} className="inline">
            <input
              type="radio"
              name="theme"
              value={t}
              checked={theme === t}
              onChange={() => {
                saveTheme(t);
                setTheme(t);
              }}
            />
            {THEME_LABELS[t]}
          </label>
        ))}
      </fieldset>
    </Section>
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
    <Section title="Not now">
      <p className="muted">Days before you can email someone you marked Not now.</p>
      <LearnMore>
        <p>They get no follow-up and count as contacted. After this many days you can email them once more, if nothing went to them since. Opted out is permanent.</p>
      </LearnMore>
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
    </Section>
  );
}

/** Follow-up campaigns: business days to wait after the first email (default 2, 2–14). */
export function FollowUpSection() {
  const id = useId();
  const [value, setValue] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => {
    void loadFollowUpDays().then((d) => setValue(String(d)));
  }, []);
  if (value === null) return null;
  return (
    <Section title="Follow-ups">
      <p className="muted">Business days to wait after someone's first email before their follow-up.</p>
      <LearnMore>
        <p>Only Monday to Friday count: with 2, a Friday email's follow-up is due Tuesday. People who replied, opted out, bounced or are Not now never get one.</p>
      </LearnMore>
      <label htmlFor={`${id}-d`}>
        Business days before a follow-up ({FOLLOW_UP_DAYS.min}–{FOLLOW_UP_DAYS.max})
      </label>
      <input
        id={`${id}-d`}
        type="number"
        min={FOLLOW_UP_DAYS.min}
        max={FOLLOW_UP_DAYS.max}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setSaved(null);
        }}
      />
      <button
        type="button"
        onClick={async () => {
          const d = await saveFollowUpDays(value);
          setValue(String(d));
          setSaved(`Saved: ${d} business days.`);
        }}
      >
        Save
      </button>
      {saved && (
        <p role="status" className="status">
          {saved}
        </p>
      )}
    </Section>
  );
}

/** Unresearched companies get the template without asking (off by default). */
export function DraftingSection() {
  const [on, setOn] = useState<boolean | null>(null);
  const [fullAi, setFullAi] = useState<boolean | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    void templateUnresearchedItem.getValue().then((v) => setOn(v === true));
    void fullAiDraftsItem.getValue().then((v) => setFullAi(v === true));
  }, []);
  if (on === null || fullAi === null) return null;
  return (
    <Section title="Drafting">
      <label>
        <input
          type="checkbox"
          checked={fullAi}
          onChange={async (e) => {
            const v = e.target.checked;
            await fullAiDraftsItem.setValue(v);
            setFullAi(v);
            setNote(v ? "New campaigns: the AI writes the whole email for researched companies." : "New campaigns: your template plus one checked personal line.");
          }}
        />{" "}
        Let the AI write the whole email (instead of my template plus one personal line)
      </label>
      <p className="muted">Unresearched companies wait until you research them or pick your template.</p>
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
      <LearnMore>
        <p>Companies whose research failed, was thin or found nothing, and companies without a website, always get your template. You still approve every email.</p>
      </LearnMore>
      {note && (
        <p role="status" className="status">
          {note}
        </p>
      )}
    </Section>
  );
}

/** M5.1 W3: use exact website matches without the found-websites list. Off by default. */
export function FindWebsiteSection() {
  const [on, setOn] = useState<boolean | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    void useExactMatchesItem.getValue().then((v) => setOn(v === true));
  }, []);
  if (on === null) return null;
  return (
    <Section title="Finding company websites">
      <p className="muted">For contacts without a work address, research looks up the company's website by name.</p>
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
      <LearnMore>
        <p>
          Only an exact match is used: the full company name on the homepage, an address built from that name, and no other possible website. Anything
          else gets your template. Turning this on skips the "Found websites" list; you still approve every email.
        </p>
      </LearnMore>
      {note && (
        <p role="status" className="status">
          {note}
        </p>
      )}
    </Section>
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
    <Section title="Daily Gemini budget">
      <p className="muted">Research and drafting stop at this many Gemini requests a day.</p>
      <LearnMore>
        <p>
          Gemini's free tier allows a limited number of requests a day, and Google doesn't say how many are left. Research, drafting and reading your
          resume share one count, which resets at midnight Pacific time.
        </p>
      </LearnMore>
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
    </Section>
  );
}

export function GeminiKeySection() {
  const id = useId();
  const [key, setKey] = useState("");
  const [show, setShow] = useState(false);
  const [status, setStatus] = useState("");
  const [test, setTest] = useState<KeyTestResult | null>(null);
  const [testing, setTesting] = useState(false);

  const [savedKey, setSavedKey] = useState<string | null>(null);
  useEffect(() => {
    void loadGeminiKey().then((k) => {
      setKey(k);
      setSavedKey(k);
    });
  }, []);
  useUnsaved(savedKey !== null && key !== savedKey);
  const sectionSaved = useSectionSaved();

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
    setSavedKey(await loadGeminiKey());
    setKey(await loadGeminiKey());
    sectionSaved();
  }

  if (savedKey === null) return null;
  return (
    <Section title="Gemini API key" done={savedKey.trim() !== ""} summary="saved">
      <p className="muted">
        Your own free key drafts the emails. It stays in this browser.{" "}
        <a href={GEMINI_KEY_URL} target="_blank" rel="noreferrer">
          Get a key in Google AI Studio
        </a>
      </p>
      <div className="notice" role="note">
        <strong>Free-tier privacy notice.</strong> Google may use what Striker sends (resume details, contacts, research and drafts) to improve its
        products, and people may review it. Don't add anything you wouldn't want reviewed. Drafting pauses at the free tier's rate limits.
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
    </Section>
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
    out.push(`"${form.fallbackTimeZone.trim()}" isn't a recognised time zone; your Sheet's own time zone will be used.`);
  }
  return out;
}

/**
 * M3 §2.2: the Sheet is the source of truth. Saving pushes to the sender
 * when connected; when the Sheet was edited by hand, both are shown and the
 * user picks. Nothing is overwritten silently.
 */
/** "Up to 20 a day, Mon–Fri 09:00–17:00 recipient time": the pace in one line. */
export function paceSummary(s: SendSettings): string {
  const n = s.dailySendsMin === s.dailySends ? `${s.dailySends}` : `${s.dailySendsMin}–${s.dailySends}`;
  return `up to ${n} a day, ${localWindowText(s.sendWindow, "").trim()} recipient time`;
}

/**
 * 1.18.0: where contacts with no known location (or "Remote") get their
 * 09:00–17:00. Blank means the Sheet's own zone, which may be night for them.
 */
export function UnknownZoneField(props: {
  id: string;
  value: string;
  sheetZone: string | null;
  window: { days: readonly number[]; start: string; end: string };
  onChange(zone: string): void;
}) {
  const { id, value, sheetZone, window, onChange } = props;
  const choices = zoneChoices();
  const listed = value === "" || choices.some((c) => c.zone === value);
  return (
    <div>
      <label htmlFor={id}>Time zone for unknown locations</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={`${id}-help`}>
        <option value="">Your Sheet's time zone{sheetZone ? ` (${zoneCity(sheetZone)})` : ""}</option>
        {!listed && <option value={value}>{value}</option>}
        {choices.map((c) => (
          <option key={c.zone} value={c.zone}>
            {c.label}
          </option>
        ))}
      </select>
      <p id={`${id}-help`} className="muted">
        Contacts whose location is unknown or “Remote” get emails {localWindowText(window, value || sheetZone || "")}.
      </p>
      {value === "" && (
        <p className="warning" role="note">
          Your Sheet's time zone{sheetZone ? ` (${zoneCity(sheetZone)})` : ""} may be night where your contacts are. Pick the zone most of them are in.
        </p>
      )}
    </div>
  );
}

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
  useUnsaved(!!form && !!stored && JSON.stringify(form) !== JSON.stringify(toForm(stored)));
  const sectionSaved = useSectionSaved();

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
    let ok = true;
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
        ok = false;
      }
    }
    setStored(saved);
    const changed = adjustments(formForNotes, saved);
    setNotes(changed);
    setForm(toForm(saved));
    // Fully saved and nothing adjusted: back to the one-line summary. Otherwise it stays open to show why.
    if (ok && changed.length === 0) sectionSaved();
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
    <Section title="Sending limits" id="limits" done={!differs} summary={paceSummary(stored)}>
      <p className="muted">
        Can only be stricter than {MAX_DAILY_SENDS} a day, a {MIN_GAP_MINUTES}-minute gap, weekdays {DEFAULT_WINDOW_START}–{DEFAULT_WINDOW_END}{" "}
        recipient time. New Gmail account? Start lower.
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
        <div className="row">
          <fieldset className="daily-range">
            <legend>
              Emails per day{" "}
              <InfoTip label="Emails per day">Each day your sender picks one total between min and max. Set both the same for a fixed number.</InfoTip>
            </legend>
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
        </div>
        <UnknownZoneField
          id={`${id}-tz`}
          value={form.fallbackTimeZone}
          sheetZone={conn.status?.sheetTimeZone ?? null}
          window={stored.sendWindow}
          onChange={(fallbackTimeZone) => set({ fallbackTimeZone })}
        />
        <button type="submit" className="primary" disabled={differs} aria-describedby={differs ? `${id}-choose` : undefined}>
          Save sending settings
        </button>
        {differs && (
          <p id={`${id}-choose`} className="muted">
            First choose which settings to keep, above.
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
    </Section>
  );
}

/** M7 C12: the sender's optional email to you when it pauses itself (ALERT_EMAIL in the Sheet). */
function PauseAlertSection({ conn }: { conn: SenderConnection }) {
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const status = conn.status;
  if (!conn.sender || !status) return null;
  const supported = typeof status.alertEmail === "boolean";
  return (
    <Section title="Pause alerts">
      <p className="muted">
        One email to you when sending pauses by itself. It counts toward today's limit.{" "}
        <InfoTip label="Pause alerts">Sending pauses itself at Gmail's limit, after bounces, or when a permission is lost. The toolbar icon also shows "!".</InfoTip>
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
    </Section>
  );
}

function DeleteSection() {
  const [status, setStatus] = useState("");
  const [ask, confirmDialog] = useConfirm();

  async function onDelete() {
    const ok = await ask({
      title: "Delete all Striker data in this browser?",
      body: "Your Gemini key, settings, contact lists and drafts are removed. This can't be undone.",
      confirmLabel: "Delete everything",
      danger: true,
    });
    if (!ok) return;
    await deleteAllLocalData();
    setStatus("All Striker data in this browser was deleted. Reload the page to start fresh.");
  }

  return (
    <Section title="Delete all data">
      <p className="muted">Removes everything Striker stored in this browser.</p>
      <LearnMore>
        <p>Your queue and send history live in your own Google Sheet: delete that Sheet in Google Drive to remove them. Keep its Exclusions tab if you want opt-outs to stay honoured.</p>
      </LearnMore>
      <button type="button" className="danger" onClick={() => void onDelete()}>
        Delete all data…
      </button>
      {confirmDialog}
      {status && (
        <p className="status" role="status">
          {status}
        </p>
      )}
    </Section>
  );
}
