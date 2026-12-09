import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Section, SectionScope, useSectionSaved } from "@/components/Section";
import { formatDateTime, formatFullDate } from "@/utils/dates";
import { DEFAULT_OPT_OUT_LINE, optOutLineWarning } from "@/shared/optout";
import { openApp, ROUTES } from "@/utils/appNav";
import { Chip, Icon, ProgressBar, PageHeader } from "@/components/ui";
import { loadGeminiKey } from "@/utils/settings";
import { ABOUT_LIMITS, aboutFromProfile, checkAbout, type AboutYou } from "@/utils/aboutYou";
import { useDirty } from "@/hooks/useUnsaved";
import { DropZone } from "@/components/DropZone";
import { readPastedResume, readResumeFile, RESUME_LIMITS, type ResumeSource } from "@/utils/resumeText";
import { REMOVED_LABELS, removeContactDetails, type Removed } from "@/utils/redact";
import {
  asOwn,
  CHECK_MESSAGES,
  extractProfile,
  flaggedCount,
  type Achievement,
  type Education,
  type Highlight,
  type Job,
  type Profile,
  type Project,
  type QuoteCheck,
  type Skill,
} from "@/utils/profile";
import {
  confirmProfile,
  discardDraft,
  loadConsent,
  loadPreferences,
  loadAboutYou,
  loadProfileState,
  loadSample,
  loadTemplate,
  saveAboutYou,
  saveConsent,
  saveDraft,
  savePreferences,
  saveSample,
  saveTemplate,
  updateConfirmed,
  updateDraft,
  type ProfileState, loadFirstEmailLinks, saveFirstEmailLinks } from "@/utils/profileStore";
import { analyzeSample, checkSample, EXAMPLE_SUBJECT_CHARS, SAMPLE_LIMITS, SAMPLE_WARNINGS, sampleWarnings, TONES, type Tone } from "@/utils/sampleEmail";
import {
  checkTemplate,
  EXAMPLE_CONTACT,
  TEMPLATE_FIELD_LABELS,
  fillTemplate,
  LIST_FIELDS,
  placeholdersIn,
  TEMPLATE_FIELDS,
  TEMPLATE_LIMITS,
  type Fallback,
  type ListField,
} from "@/utils/template";
import {
  OPPORTUNITY_TYPES,
  REMOTE_OPTIONS,
  SENIORITIES,
  OPT_OUT_OFF_NOTE,
  toForm,
  validatePreferences,
  type PreferencesForm,
} from "@/utils/preferences";

/** The old Profile page: now the same "Your email" sections as Settings (UX redesign §10.1). */
export function ProfileApp() {
  return (
    <main className="wide">
      <PageHeader title="Your email" hint="What your emails are written from. Stays in this browser." />
      <YourEmailSections />
    </main>
  );
}

/**
 * Settings → "Your email" (UX redesign §10.1): About you first (the only
 * facts about you the Writer uses), then your template, your name and
 * signature, and the optional extras for better personal lines.
 */
export function YourEmailSections() {
  const [state, setState] = useState<ProfileState | null>(null);
  const [hasSample, setHasSample] = useState(false);
  const [hasPrefs, setHasPrefs] = useState(false);
  const [hasTemplate, setHasTemplate] = useState(false);
  const [about, setAbout] = useState<AboutYou | null | undefined>(undefined);
  useEffect(() => {
    void Promise.all([loadProfileState(), loadSample(), loadPreferences(), loadTemplate(), loadAboutYou()]).then(([profile, sample, prefs, template, saved]) => {
      setHasSample(!!sample);
      setHasPrefs(!!prefs);
      setHasTemplate(!!template);
      setAbout(saved);
      setState(profile);
    });
  }, []);
  useEffect(() => {
    if (state === null) return;
    // "#/profile/template" (old links) or "#/settings/about".
    const id = location.hash.slice(1).split("/").pop() ?? "";
    if (id) document.getElementById(id)?.scrollIntoView();
  }, [state === null]);
  if (state === null || about === undefined) return <p aria-busy="true">Loading…</p>;
  return (
    <>
      <SectionScope>
        <AboutYouSection saved={about} resume={state.confirmed} onSaved={setAbout} />
      </SectionScope>
      <SectionScope>
        <TemplateSection done={hasTemplate} knownTerms={(state.confirmed?.skills ?? []).map((k) => k.name)} onSaved={() => setHasTemplate(true)} />
      </SectionScope>
      <SectionScope>
        <PreferencesSection done={hasPrefs} defaultName={state.confirmed?.name ?? state.draft?.name ?? ""} onSaved={() => setHasPrefs(true)} />
      </SectionScope>
      <SectionScope>
        <FirstEmailLinks />
      </SectionScope>
      <h3 className="group-sub">Better personal lines (optional)</h3>
      <SectionScope>
        <ResumeSection state={state} onState={setState} />
      </SectionScope>
      <SectionScope>
        <SampleSection done={hasSample} onSaved={() => setHasSample(true)} />
      </SectionScope>
    </>
  );
}

/** Role, years, 2–3 real achievements: filled from the resume when there is one, always editable. */
function AboutYouSection({ saved, resume, onSaved }: { saved: AboutYou | null; resume: Profile | null | undefined; onSaved: (a: AboutYou) => void }) {
  const id = useId();
  const fromResume = useMemo(() => (resume ? aboutFromProfile(resume) : null), [resume]);
  const start = saved ?? fromResume;
  const [role, setRole] = useState(start?.role ?? "");
  const [years, setYears] = useState(start?.years === null || start?.years === undefined ? "" : String(start.years));
  const [achievements, setAchievements] = useState<string[]>(() => [0, 1, 2].map((i) => start?.achievements[i] ?? ""));
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [, aboutSaved] = useDirty({ role, years, achievements });
  // A resume confirmed later fills an empty, unsaved box.
  useEffect(() => {
    if (saved || !fromResume || role || achievements.some(Boolean)) return;
    aboutSaved();
    setRole(fromResume.role);
    setYears(fromResume.years === null ? "" : String(fromResume.years));
    setAchievements([0, 1, 2].map((i) => fromResume.achievements[i] ?? ""));
  }, [fromResume]);
  const prefilled = !saved && !!fromResume;
  return (
    <Section id="about" title="About you" done={!!saved} summary={saved ? [saved.role, saved.years !== null && saved.years !== undefined ? `${saved.years} years` : ""].filter(Boolean).join(", ") : undefined}>
      <p className="muted">The only facts about you that go into your emails. Keep them true and specific.</p>
      {prefilled && (
        <p className="notice info" role="note">
          Filled from your resume. Check it, then save.
        </p>
      )}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const c = checkAbout({ role, years, achievements, fromResume: prefilled || saved?.fromResume === true });
          if (!c.ok) {
            setError(c.message);
            setStatus(null);
            return;
          }
          setError(null);
          onSaved(await saveAboutYou(c.about));
          aboutSaved();
          setStatus("Saved. Your emails use only these facts about you.");
        }}
      >
        <label htmlFor={`${id}-role`}>Your role</label>
        <input id={`${id}-role`} type="text" placeholder="Backend engineer" value={role} maxLength={ABOUT_LIMITS.role} onChange={(e) => setRole(e.target.value)} />
        <label htmlFor={`${id}-years`}>Years of experience</label>
        <input id={`${id}-years`} type="number" min={0} max={ABOUT_LIMITS.years} style={{ maxWidth: 120 }} value={years} onChange={(e) => setYears(e.target.value)} />
        {achievements.map((a, i) => (
          <div key={i}>
            <label htmlFor={`${id}-a${i}`}>Achievement {i + 1}{i === 0 ? "" : " (optional)"}</label>
            <input
              id={`${id}-a${i}`}
              type="text"
              placeholder={i === 0 ? "Cut checkout errors by 30% by rebuilding the payment service" : ""}
              value={a}
              maxLength={ABOUT_LIMITS.achievement}
              onChange={(e) => setAchievements((xs) => xs.map((x, k) => (k === i ? e.target.value : x)))}
            />
          </div>
        ))}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="primary">
          Save About you
        </button>
        {status && (
          <span role="status" className="status">
            {" "}
            {status}
          </span>
        )}
      </form>
    </Section>
  );
}


// ---------------------------------------------------------------------------
// Resume

type ResumeStage =
  | { kind: "start" }
  | { kind: "reading" }
  | { kind: "review"; text: string; removed: Removed[]; source: ResumeSource; fileName?: string }
  | { kind: "sending"; text: string; removed: Removed[]; source: ResumeSource; fileName?: string };

function ResumeSection({ state, onState }: { state: ProfileState; onState: (s: ProfileState) => void }) {
  const [stage, setStage] = useState<ResumeStage>({ kind: "start" });
  const [error, setError] = useState<string | null>(null);
  const [pasted, setPasted] = useState("");
  const [consentAt, setConsentAt] = useState<string | null | undefined>(undefined);
  const [agree, setAgree] = useState(false);
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [dropped, setDropped] = useState<string[]>([]);
  const [showNew, setShowNew] = useState(false);
  const id = useId();

  useEffect(() => {
    void loadConsent().then(setConsentAt);
    void loadGeminiKey().then((k) => setHasKey(k !== ""));
  }, []);

  const toReview = (r: Awaited<ReturnType<typeof readResumeFile>>) => {
    if (!r.ok) {
      setError(r.message);
      setStage({ kind: "start" });
      return;
    }
    setError(null);
    const { text, removed } = removeContactDetails(r.text);
    setStage({ kind: "review", text, removed, source: r.source, ...(r.fileName ? { fileName: r.fileName } : {}) });
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setStage({ kind: "reading" });
    toReview(await readResumeFile(file));
  };

  const send = async () => {
    if (stage.kind !== "review") return;
    if (!consentAt) {
      await saveConsent();
      setConsentAt(new Date().toISOString());
    }
    setStage({ ...stage, kind: "sending" });
    setError(null);
    const r = await extractProfile(await loadGeminiKey(), stage.text);
    if (!r.ok) {
      setError(r.message);
      setStage({ ...stage, kind: "review" });
      return;
    }
    const draft = await saveDraft(r.profile, { source: stage.source, ...(stage.fileName ? { fileName: stage.fileName } : {}), flagged: flaggedCount(r.profile) });
    setDropped(r.dropped);
    onState({ ...state, draft });
    setStage({ kind: "start" });
    setShowNew(false);
  };

  const reading = stage.kind === "start" || stage.kind === "reading";
  const offerNew = !state.draft && (!state.confirmed || showNew);

  return (
    <Section id="resume" title="Resume" done={!!state.confirmed && !state.draft} summary={state.confirmed ? `confirmed ${formatFullDate(state.confirmed.confirmedAt)}` : undefined}>
      {state.confirmed && !state.draft && (
        <p className="status">
          Profile confirmed {formatFullDate(state.confirmed.confirmedAt)}. Edits below are saved straight away.
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      {offerNew && reading && (
        <>
          <p>Your resume is read in this browser and never stored.</p>
          <DropZone
            label="Resume file"
            kind="resume"
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            hint={`PDF or Word (.docx), up to ${RESUME_LIMITS.maxBytes / 1024 / 1024} MB and ${RESUME_LIMITS.maxPdfPages} pages`}
            busy={stage.kind === "reading"}
            disabled={stage.kind === "reading"}
            onFile={(f) => void onFile(f)}
          />
          <label htmlFor={`${id}-paste`}>Or paste your resume text</label>
          <textarea id={`${id}-paste`} rows={6} value={pasted} onChange={(e) => setPasted(e.target.value)} />
          <button type="button" disabled={!pasted.trim()} onClick={() => toReview(readPastedResume(pasted))}>
            Use pasted text
          </button>
          {state.confirmed && (
            <button type="button" className="link" onClick={() => setShowNew(false)}>
              Cancel
            </button>
          )}
        </>
      )}

      {(stage.kind === "review" || stage.kind === "sending") && (
        <>
          <h3>Before sending to Gemini</h3>
          {stage.removed.length ? (
            <>
              <p>Removed before sending ({stage.removed.length}):</p>
              <ul aria-label="Removed before sending">
                {stage.removed.map((r, i) => (
                  <li key={i}>
                    {REMOVED_LABELS[r.kind]}: <code>{r.value}</code>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>No email addresses, phone numbers, street addresses or dates of birth were found.</p>
          )}
          <p className="muted">Removal catches the obvious cases, not everything. Check the text below and edit anything you'd rather not send.</p>
          <label htmlFor={`${id}-send`}>Text that will be sent</label>
          <textarea
            id={`${id}-send`}
            rows={12}
            value={stage.text}
            disabled={stage.kind === "sending"}
            onChange={(e) => stage.kind === "review" && setStage({ ...stage, text: e.target.value })}
          />
          {consentAt ? (
            <p className="muted">You agreed on {formatFullDate(consentAt)} that resume text is sent to Google Gemini with your own key.</p>
          ) : (
            <div className="notice">
              <p>
                Your resume text is sent to Google Gemini with your own key. On the free tier, Google may use it to improve its products. Nothing is sent to
                Striker's developer.
              </p>
              <label className="inline">
                <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I agree
              </label>
            </div>
          )}
          {hasKey === false && (
            <p className="error">
              Add your Gemini API key in{" "}
              <button type="button" className="link" onClick={() => void openApp(ROUTES.settings)}>
                Settings
              </button>{" "}
              first.
            </p>
          )}
          <button type="button" className="primary" disabled={stage.kind === "sending" || (!consentAt && !agree) || !hasKey || !stage.text.trim()} onClick={() => void send()}>
            {stage.kind === "sending" ? "Reading your profile…" : "Send to Gemini"}
          </button>
          <button type="button" disabled={stage.kind === "sending"} onClick={() => setStage({ kind: "start" })}>
            Cancel
          </button>
        </>
      )}

      {state.draft && (
        <DraftEditor
          key={state.draft.extractedAt}
          state={state}
          dropped={dropped}
          onState={onState}
        />
      )}

      {state.confirmed && !state.draft && (
        <>
          {!showNew && reading && (
            <button type="button" onClick={() => setShowNew(true)}>
              Read a new resume
            </button>
          )}
          <ConfirmedEditor key={state.confirmed.confirmedAt} state={state} onState={onState} />
        </>
      )}
    </Section>
  );
}

function DraftEditor({ state, dropped, onState }: { state: ProfileState; dropped: string[]; onState: (s: ProfileState) => void }) {
  const resumeSaved = useSectionSaved();
  const draft = state.draft!;
  const [profile, setProfile] = useState<Profile>(draft);
  const flagged = flaggedCount(profile);
  const change = (p: Profile) => {
    setProfile(p);
    void updateDraft(p);
  };
  return (
    <>
      <h3>Check your profile</h3>
      <p>
        Read from {draft.fileName ?? "pasted text"} on {formatDateTime(draft.extractedAt)}. Correct anything that's wrong; drafts use only what you confirm.
        {state.confirmed && " Your current confirmed profile stays in use until you confirm this one."}
      </p>
      {dropped.length > 0 && <p className="warning">Not kept: {dropped.join("; ")}.</p>}
      {flagged > 0 && (
        <p className="notice" role="status">
          {flagged} {flagged === 1 ? "item isn't" : "items aren't"} supported by your resume text. Edit, keep or remove {flagged === 1 ? "it" : "each one"} before
          confirming.
        </p>
      )}
      <ProfileEditor profile={profile} onChange={change} />
      <button
        type="button"
        className="primary"
        disabled={flagged > 0 || !profile.name.trim()}
        onClick={async () => {
          const confirmed = await confirmProfile(profile);
          onState({ confirmed, draft: null });
          resumeSaved();
        }}
      >
        Confirm profile
      </button>
      {!profile.name.trim() && <span className="error">Add your name first.</span>}
      <button
        type="button"
        className="danger"
        onClick={async () => {
          await discardDraft();
          onState({ ...state, draft: null });
        }}
      >
        Discard this draft
      </button>
    </>
  );
}

function ConfirmedEditor({ state, onState }: { state: ProfileState; onState: (s: ProfileState) => void }) {
  const [profile, setProfile] = useState<Profile>(state.confirmed!);
  const [saved, setSaved] = useState(false);
  return (
    <>
      <ProfileEditor
        profile={profile}
        onChange={async (p) => {
          setProfile(p);
          const confirmed = await updateConfirmed(p);
          if (confirmed) {
            setSaved(true);
            onState({ ...state, confirmed });
          }
        }}
      />
      {saved && (
        <p className="status" role="status">
          Saved.
        </p>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Profile editor

type Checkable = { origin: "resume" | "own"; check?: QuoteCheck };

function Flag({ item, onKeep }: { item: Checkable; onKeep: () => void }) {
  if (item.origin === "own") return <span className="muted tag">your own</span>;
  if (!item.check || item.check === "found") return <span className="muted tag">from your resume</span>;
  return (
    <span className="warning">
      {CHECK_MESSAGES[item.check]}{" "}
      <button type="button" className="link" onClick={onKeep}>
        Keep as is
      </button>
    </span>
  );
}

function move<T>(list: T[], i: number, by: number): T[] {
  const j = i + by;
  if (j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}

function ItemControls({ label, index, count, onMove, onRemove }: { label: string; index: number; count: number; onMove: (by: number) => void; onRemove: () => void }) {
  return (
    <span className="item-controls">
      <button type="button" aria-label={`Move ${label} up`} disabled={index === 0} onClick={() => onMove(-1)}>
        ↑
      </button>
      <button type="button" aria-label={`Move ${label} down`} disabled={index === count - 1} onClick={() => onMove(1)}>
        ↓
      </button>
      <button type="button" aria-label={`Remove ${label}`} onClick={onRemove}>
        Remove
      </button>
    </span>
  );
}

function TextField({ label, value, onChange, multiline, hint }: { label: string; value: string; onChange: (v: string) => void; multiline?: boolean; hint?: string }) {
  const id = useId();
  const described = hint ? `${id}-hint` : undefined;
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      {multiline ? (
        <textarea id={id} rows={2} value={value} aria-describedby={described} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input id={id} type="text" value={value} aria-describedby={described} onChange={(e) => onChange(e.target.value)} />
      )}
      {hint && (
        <p id={described} className="muted">
          {hint}
        </p>
      )}
    </div>
  );
}

/** A list editor: each item with flag, move and remove; edits make an item the user's own. */
function ListEditor<T extends Checkable>({
  title,
  items,
  onChange,
  itemLabel,
  render,
  blank,
}: {
  title: string;
  items: T[];
  onChange: (items: T[]) => void;
  itemLabel: (item: T, i: number) => string;
  /** `set` makes the item the user's own; `setKeep` keeps its origin (for nested lists). */
  render: (item: T, set: (patch: Partial<T>) => void, setKeep: (patch: Partial<T>) => void) => ReactNode;
  blank: () => T;
}) {
  return (
    <fieldset className="list-editor">
      <legend>
        {title} ({items.length})
      </legend>
      {items.length === 0 && <p className="muted">None yet.</p>}
      <ol>
        {items.map((item, i) => {
          const label = itemLabel(item, i);
          const replace = (next: T) => onChange(items.map((x, j) => (j === i ? next : x)));
          return (
            <li key={i} className={item.origin === "resume" && item.check && item.check !== "found" ? "flagged" : undefined}>
              {render(
                item,
                (patch) => replace(asOwn({ ...item, ...patch })),
                (patch) => replace({ ...item, ...patch }),
              )}
              <div className="item-foot">
                <Flag item={item} onKeep={() => replace(asOwn(item))} />
                <ItemControls label={label} index={i} count={items.length} onMove={(by) => onChange(move(items, i, by))} onRemove={() => onChange(items.filter((_, j) => j !== i))} />
              </div>
            </li>
          );
        })}
      </ol>
      <button type="button" onClick={() => onChange([...items, blank()])}>
        Add {title.toLowerCase().replace(/s$/, "")}
      </button>
    </fieldset>
  );
}

export function ProfileEditor({ profile, onChange }: { profile: Profile; onChange: (p: Profile) => void }) {
  const set = (patch: Partial<Profile>) => onChange({ ...profile, ...patch });
  return (
    <div className="profile-editor">
      <div className="row">
        <TextField label="Name" value={profile.name} onChange={(name) => set({ name })} />
        <TextField label="Headline" value={profile.headline} onChange={(headline) => set({ headline })} />
      </div>
      <ListEditor<Skill>
        title="Skills"
        items={profile.skills}
        onChange={(skills) => set({ skills })}
        itemLabel={(s, i) => s.name || `skill ${i + 1}`}
        blank={() => ({ name: "", origin: "own" })}
        render={(s, upd) => <TextField label="Skill" value={s.name} onChange={(name) => upd({ name })} />}
      />
      <ListEditor<Job>
        title="Jobs"
        items={profile.experience}
        onChange={(experience) => set({ experience })}
        itemLabel={(j, i) => [j.title, j.company].filter(Boolean).join(" at ") || `job ${i + 1}`}
        blank={() => ({ title: "", company: "", highlights: [], origin: "own" })}
        render={(j, upd, keep) => (
          <>
            <div className="row">
              <TextField label="Job title" value={j.title} onChange={(title) => upd({ title })} />
              <TextField label="Company" value={j.company} onChange={(company) => upd({ company })} />
            </div>
            <div className="row">
              <TextField label="From" value={j.start ?? ""} onChange={(start) => upd({ start })} />
              <TextField label="To" value={j.end ?? ""} onChange={(end) => upd({ end })} />
              <TextField label="Location" value={j.location ?? ""} onChange={(location) => upd({ location })} />
            </div>
            <JobHighlights job={j} onChange={(highlights) => keep({ highlights })} />
          </>
        )}
      />
      <ListEditor<Project>
        title="Projects"
        items={profile.projects}
        onChange={(projects) => set({ projects })}
        itemLabel={(p, i) => p.name || `project ${i + 1}`}
        blank={() => ({ name: "", description: "", origin: "own" })}
        render={(p, upd) => (
          <>
            <div className="row">
              <TextField label="Project" value={p.name} onChange={(name) => upd({ name })} />
              <TextField label="Link" value={p.link ?? ""} onChange={(link) => upd({ link })} />
            </div>
            <TextField label="Description" multiline value={p.description} onChange={(description) => upd({ description })} />
          </>
        )}
      />
      <ListEditor<Achievement>
        title="Achievements"
        items={profile.achievements}
        onChange={(achievements) => set({ achievements })}
        itemLabel={(a, i) => a.text.slice(0, 40) || `achievement ${i + 1}`}
        blank={() => ({ text: "", origin: "own" })}
        render={(a, upd) => <TextField label="Achievement" multiline value={a.text} onChange={(text) => upd({ text })} />}
      />
      <ListEditor<Education>
        title="Education"
        items={profile.education}
        onChange={(education) => set({ education })}
        itemLabel={(e, i) => e.institution || e.degree || `education ${i + 1}`}
        blank={() => ({ degree: "", institution: "", origin: "own" })}
        render={(e, upd) => (
          <div className="row">
            <TextField label="Degree" value={e.degree} onChange={(degree) => upd({ degree })} />
            <TextField label="Institution" value={e.institution} onChange={(institution) => upd({ institution })} />
            <TextField label="Year" value={e.year ?? ""} onChange={(year) => upd({ year })} />
          </div>
        )}
      />
    </div>
  );
}

/** Highlights keep their own origin; editing the list doesn't make the job "own". */
function JobHighlights({ job, onChange }: { job: Job; onChange: (h: Highlight[]) => void }) {
  return (
    <ListEditor<Highlight>
      title="Highlights"
      items={job.highlights}
      onChange={onChange}
      itemLabel={(h, i) => h.text.slice(0, 40) || `highlight ${i + 1}`}
      blank={() => ({ text: "", origin: "own" })}
      render={(h, upd) => <TextField label="Highlight" multiline value={h.text} onChange={(text) => upd({ text })} />}
    />
  );
}

// ---------------------------------------------------------------------------
// Sample email

export const GREETING_HINT = "{first_name} is filled in per contact. The sample's name is replaced automatically.";

function SampleSection({ done, onSaved }: { done: boolean; onSaved: () => void }) {
  const id = useId();
  const [text, setText] = useState("");
  const [fields, setFields] = useState({ greeting: "", closing: "", callToAction: "" });
  const [touched, setTouched] = useState(false);
  const [tone, setTone] = useState<Tone | "">("");
  const [exampleSubject, setExampleSubject] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [, sampleSaved] = useDirty({ text, fields, tone, exampleSubject }, loaded);

  useEffect(() => {
    void loadSample().then((s) => {
      setLoaded(true);
      if (!s) return;
      setText(s.text);
      setFields({ greeting: s.greeting, closing: s.closing, callToAction: s.callToAction });
      setTouched(true);
      setTone(s.tone);
      setExampleSubject(s.exampleSubject ?? "");
    });
  }, []);

  const structure = useMemo(() => analyzeSample(text), [text]);
  const warnings = useMemo(() => (text.trim() ? sampleWarnings(text, structure) : []), [text, structure]);

  const onText = (v: string) => {
    setText(v);
    setMessage(null);
    // Until the user edits the detected lines, they follow the text.
    if (!touched) {
      const s = analyzeSample(v);
      setFields({ greeting: s.greeting, closing: s.closing, callToAction: s.callToAction });
    }
  };
  const setField = (k: keyof typeof fields, v: string) => {
    setTouched(true);
    setFields({ ...fields, [k]: v });
  };

  return (
    <Section id="sample" title="Sample email" done={done} summary="saved">
      <p className="muted">One email you've written or like. Drafts follow its structure and tone, never its facts, names or companies.</p>
      <label htmlFor={`${id}-text`}>Your sample email</label>
      <textarea id={`${id}-text`} rows={10} maxLength={SAMPLE_LIMITS.maxChars + 500} value={text} onChange={(e) => onText(e.target.value)} />
      {text.trim() && (
        <>
          <p className="muted">
            {structure.words} words in {structure.paragraphs} {structure.paragraphs === 1 ? "paragraph" : "paragraphs"}, about {structure.avgSentenceWords} words per
            sentence, {structure.links} {structure.links === 1 ? "link" : "links"}.
          </p>
          <ul className="warnings" aria-label="Sample warnings">
            {warnings.map((w) => (
              <li key={w} className="warning">
                {SAMPLE_WARNINGS[w]}
              </li>
            ))}
          </ul>
          <div className="row">
            <TextField label="Greeting" value={fields.greeting} onChange={(v) => setField("greeting", v)} hint={GREETING_HINT} />
            <TextField label="Closing" value={fields.closing} onChange={(v) => setField("closing", v)} />
          </div>
          <TextField label="Call to action" value={fields.callToAction} onChange={(v) => setField("callToAction", v)} />
        </>
      )}
      <div>
        <label htmlFor={`${id}-subject`}>Example subject (optional)</label>
        <input
          id={`${id}-subject`}
          type="text"
          maxLength={EXAMPLE_SUBJECT_CHARS}
          value={exampleSubject}
          aria-describedby={`${id}-subject-hint`}
          onChange={(e) => {
            setExampleSubject(e.target.value);
            setMessage(null);
          }}
        />
        <p id={`${id}-subject-hint`} className="muted">
          A subject line you like. Drafted subjects follow its length and tone, never its words.
        </p>
      </div>
      <fieldset>
        <legend>Tone</legend>
        {TONES.map((t) => (
          <label key={t.value} title={t.hint}>
            <input type="radio" name={`${id}-tone`} value={t.value} checked={tone === t.value} onChange={() => setTone(t.value)} />
            {t.label}
          </label>
        ))}
      </fieldset>
      <button
        type="button"
        className="primary"
        onClick={async () => {
          const r = checkSample({ text, ...fields, tone, exampleSubject });
          if (!r.ok) {
            setMessage({ ok: false, text: r.message });
            return;
          }
          await saveSample(r.sample);
          // Show what was stored: a name typed into the greeting becomes {first_name}.
          setFields({ greeting: r.sample.greeting, closing: r.sample.closing, callToAction: r.sample.callToAction });
          setMessage({ ok: true, text: "Sample email saved." });
          sampleSaved();
          onSaved();
        }}
      >
        Save sample email
      </button>
      {message && (
        <p role={message.ok ? "status" : "alert"} className={message.ok ? "status" : "error"}>
          {message.text}
        </p>
      )}
    </Section>
  );
}

// ---------------------------------------------------------------------------
// Template (FR30)

type FallbackForm = Record<ListField, { mode: "skip" | "text"; text: string }>;
const emptyFallbacks = (): FallbackForm => ({
  first_name: { mode: "skip", text: "" },
  last_name: { mode: "skip", text: "" },
  company: { mode: "skip", text: "" },
  job_title: { mode: "skip", text: "" },
});
const toFallbacks = (f: FallbackForm): Partial<Record<ListField, Fallback>> =>
  Object.fromEntries(LIST_FIELDS.map((k) => [k, f[k].mode === "text" ? { mode: "text", text: f[k].text } : { mode: "skip" }])) as Partial<Record<ListField, Fallback>>;

function TemplateSection({ done, knownTerms, onSaved }: { done: boolean; knownTerms: string[]; onSaved: () => void }) {
  const id = useId();
  const [subject, setSubject] = useState("");
  const [others, setOthers] = useState("");
  const [body, setBody] = useState("");
  const [fallbacks, setFallbacks] = useState<FallbackForm>(emptyFallbacks);
  const [result, setResult] = useState<{ ok: boolean; messages: string[] } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [, templateSaved] = useDirty({ subject, others, body, fallbacks }, loaded);

  useEffect(() => {
    void loadTemplate().then((t) => {
      setLoaded(true);
      if (!t) return;
      setSubject(t.subject);
      setOthers((t.subjects ?? []).join("\n"));
      setBody(t.body);
      const f = emptyFallbacks();
      for (const k of LIST_FIELDS) {
        const fb = t.fallbacks[k];
        if (fb?.mode === "text") f[k] = { mode: "text", text: fb.text };
      }
      setFallbacks(f);
    });
  }, []);

  const used = useMemo(() => placeholdersIn(`${subject}\n${body}`).fields, [subject, body]);
  const check = useMemo(() => (subject.trim() || body.trim() ? checkTemplate({ subject, body, fallbacks: toFallbacks(fallbacks) }, knownTerms) : null), [subject, body, fallbacks, knownTerms]);
  const preview = useMemo(() => (body.trim() ? fillTemplate({ subject, body, fallbacks: toFallbacks(fallbacks) }, EXAMPLE_CONTACT) : null), [subject, body, fallbacks]);
  const edit = (f: () => void) => {
    f();
    setResult(null);
  };

  return (
    <Section id="template" title="Email template" done={done} summary="saved">
      <p className="muted">
        Your own email, used instead of an AI draft when a company's research is thin, failed or missing, when Gemini's daily limit is used up, or when you
        choose it. Write it from the greeting to your closing: Striker adds your signature and the opt-out line. Placeholders:{" "}
        {TEMPLATE_FIELDS.map((f, i) => (
          <span key={f}>
            {i > 0 && ", "}
            <code>{`{${f}}`}</code>
          </span>
        ))}
        . <code>{"{personal_line}"}</code> is optional and left out when empty.
      </p>
      <label htmlFor={`${id}-subject`}>Subject template</label>
      <input id={`${id}-subject`} type="text" maxLength={TEMPLATE_LIMITS.subjectChars} value={subject} onChange={(e) => edit(() => setSubject(e.target.value))} />
      <label htmlFor={`${id}-subjects`}>Other subjects (optional, one per line, up to {TEMPLATE_LIMITS.subjects})</label>
      <textarea id={`${id}-subjects`} rows={3} value={others} onChange={(e) => edit(() => setOthers(e.target.value))} aria-describedby={`${id}-subjects-hint`} />
      <p id={`${id}-subjects-hint`} className="muted">
        Each email gets its own AI subject when one passes the checks. Otherwise these are used in turn, so no two emails share a subject. Use {"{company}"}.
      </p>
      <label htmlFor={`${id}-body`}>Template text (greeting to closing)</label>
      <textarea id={`${id}-body`} rows={12} maxLength={TEMPLATE_LIMITS.bodyChars + 500} value={body} onChange={(e) => edit(() => setBody(e.target.value))} />
      {used.some((f) => f !== "personal_line") && (
        <fieldset>
          <legend>When a contact has no…</legend>
          {LIST_FIELDS.filter((f) => used.includes(f)).map((f) => (
            <div key={f} className="row">
              <label>
                <input
                  type="radio"
                  name={`${id}-fb-${f}`}
                  checked={fallbacks[f].mode === "skip"}
                  onChange={() => edit(() => setFallbacks({ ...fallbacks, [f]: { ...fallbacks[f], mode: "skip" } }))}
                />
                {TEMPLATE_FIELD_LABELS[f]}: skip the contact
              </label>
              <label>
                <input
                  type="radio"
                  name={`${id}-fb-${f}`}
                  checked={fallbacks[f].mode === "text"}
                  onChange={() => edit(() => setFallbacks({ ...fallbacks, [f]: { ...fallbacks[f], mode: "text" } }))}
                />
                use instead
              </label>
              <input
                type="text"
                aria-label={`Text to use without a ${TEMPLATE_FIELD_LABELS[f]}`}
                maxLength={TEMPLATE_LIMITS.fallbackChars}
                value={fallbacks[f].text}
                disabled={fallbacks[f].mode !== "text"}
                onChange={(e) => edit(() => setFallbacks({ ...fallbacks, [f]: { mode: "text", text: e.target.value } }))}
              />
            </div>
          ))}
        </fieldset>
      )}
      {check && (check.ok ? check.warnings : [...check.errors, ...check.warnings]).length > 0 && (
        <ul className="warnings" aria-label="Template checks">
          {!check.ok &&
            check.errors.map((m) => (
              <li key={m} className="error">
                {m}
              </li>
            ))}
          {check.warnings.map((m) => (
            <li key={m} className="warning">
              {m}
            </li>
          ))}
        </ul>
      )}
      {preview?.ok && (
        <details>
          <summary>Preview for an example contact ({EXAMPLE_CONTACT.firstName} {EXAMPLE_CONTACT.lastName}, {EXAMPLE_CONTACT.title} at {EXAMPLE_CONTACT.company})</summary>
          <pre className="preview" aria-label="Template preview">
            {`Subject: ${preview.subject}\n\n${preview.body}\n\n[your signature]\n\n[opt-out line]`}
          </pre>
        </details>
      )}
      <button
        type="button"
        className="primary"
        onClick={async () => {
          const r = checkTemplate({ subject, subjects: others.split("\n"), body, fallbacks: toFallbacks(fallbacks) }, knownTerms);
          if (!r.ok) {
            setResult({ ok: false, messages: r.errors });
            return;
          }
          await saveTemplate(r.template);
          setSubject(r.template.subject);
          setOthers((r.template.subjects ?? []).join("\n"));
          setBody(r.template.body);
          setResult({ ok: true, messages: ["Template saved."] });
          templateSaved();
          onSaved();
        }}
      >
        Save template
      </button>
      {result && (
        <div role={result.ok ? "status" : "alert"} className={result.ok ? "status" : "error"}>
          {result.messages.map((m) => (
            <p key={m}>{m}</p>
          ))}
        </div>
      )}
    </Section>
  );
}

// ---------------------------------------------------------------------------
// Preferences

/** "Include links in first emails" (on by default): off sends first emails without the signature's links; follow-ups keep them. */
function FirstEmailLinks() {
  const [on, setOn] = useState<boolean | null>(null);
  const [note, setNote] = useState("");
  useEffect(() => {
    void loadFirstEmailLinks().then(setOn);
  }, []);
  if (on === null) return null;
  return (
    <Section id="links" title="Links in first emails" done summary={on ? "included" : "left out"}>
      <label className="inline">
        <input
          type="checkbox"
          checked={on}
          onChange={async (e) => {
            const v = e.target.checked;
            await saveFirstEmailLinks(v);
            setOn(v);
            setNote(v ? "First emails include the links in your signature." : "First emails go out without the links in your signature. Follow-ups and replies keep your signature as it is.");
          }}
        />{" "}
        Include links in first emails
      </label>
      {note && (
        <p role="status" className="status">
          {note}
        </p>
      )}
    </Section>
  );
}

/** The job-search fields, under "What you're looking for (optional)" (UX redesign §10.1). */
const LOOKING_FOR = ["targetRoles", "seniority", "opportunityType", "locations", "remote", "availabilityKind", "availableFrom", "noticeWeeks"] as const;

function PreferencesSection({ done, defaultName, onSaved }: { done: boolean; defaultName: string; onSaved: () => void }) {
  const id = useId();
  const [form, setForm] = useState<PreferencesForm | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof PreferencesForm, string>>>({});
  const [notes, setNotes] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [, prefsSaved] = useDirty(form, form !== null);

  useEffect(() => {
    void loadPreferences().then((p) => setForm(toForm(p, { yourName: defaultName })));
  }, []);

  if (!form) return null;
  const set = (patch: Partial<PreferencesForm>) => {
    setForm({ ...form, ...patch });
    setSaved(false);
  };
  const err = (k: keyof PreferencesForm) =>
    errors[k] ? (
      <p className="error" id={`${id}-${k}-err`}>
        {errors[k]}
      </p>
    ) : null;
  const describedBy = (k: keyof PreferencesForm) => (errors[k] ? `${id}-${k}-err` : undefined);
  const radios = <T extends string>(name: keyof PreferencesForm, legend: string, options: readonly (readonly [T, string])[]) => (
    <fieldset aria-describedby={describedBy(name)}>
      <legend>{legend}</legend>
      {options.map(([value, label]) => (
        <label key={value}>
          <input type="radio" name={`${id}-${name}`} value={value} checked={form[name] === value} onChange={() => set({ [name]: value } as Partial<PreferencesForm>)} />
          {label}
        </label>
      ))}
      {err(name)}
    </fieldset>
  );

  return (
    <Section id="preferences" title="Name, signature and preferences" done={done} summary="saved">
      <label htmlFor={`${id}-name`}>Your name</label>
      <input id={`${id}-name`} type="text" value={form.yourName} aria-describedby={describedBy("yourName")} onChange={(e) => set({ yourName: e.target.value })} />
      {err("yourName")}
      <details className="more" open={LOOKING_FOR.some((k) => errors[k])}>
      <summary>What you're looking for (optional)</summary>
      <p className="muted">Leave these empty if you like: emails then don't mention them.</p>
      <label htmlFor={`${id}-roles`}>Target roles (one per line, up to 5)</label>
      <textarea id={`${id}-roles`} rows={3} value={form.targetRoles} aria-describedby={describedBy("targetRoles")} onChange={(e) => set({ targetRoles: e.target.value })} />
      {err("targetRoles")}
      <label htmlFor={`${id}-seniority`}>Seniority</label>
      <select id={`${id}-seniority`} value={form.seniority} aria-describedby={describedBy("seniority")} onChange={(e) => set({ seniority: e.target.value })}>
        <option value="">Not given</option>
        {SENIORITIES.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      {err("seniority")}
      {radios("opportunityType", "Opportunity type", OPPORTUNITY_TYPES)}
      <p className="muted">Speculative emails never claim a company is hiring.</p>
      <label htmlFor={`${id}-locations`}>Where you can work (countries or regions, one per line)</label>
      <textarea id={`${id}-locations`} rows={2} value={form.locations} aria-describedby={describedBy("locations")} onChange={(e) => set({ locations: e.target.value })} />
      {err("locations")}
      <label className="inline">
        <input type="checkbox" checked={form.openToRelocation} onChange={(e) => set({ openToRelocation: e.target.checked })} /> Open to relocation
      </label>
      {radios("remote", "Remote preference", REMOTE_OPTIONS)}
      {radios("availabilityKind", "Availability", [
        ["now", "Available now"],
        ["from", "From a date"],
        ["notice", "Notice period"],
      ] as const)}
      {form.availabilityKind === "from" && (
        <>
          <label htmlFor={`${id}-from`}>Available from</label>
          <input id={`${id}-from`} type="date" value={form.availableFrom} aria-describedby={describedBy("availableFrom")} onChange={(e) => set({ availableFrom: e.target.value })} />
          {err("availableFrom")}
        </>
      )}
      {form.availabilityKind === "notice" && (
        <>
          <label htmlFor={`${id}-weeks`}>Notice period (weeks)</label>
          <input id={`${id}-weeks`} type="number" min={1} max={26} value={form.noticeWeeks} aria-describedby={describedBy("noticeWeeks")} onChange={(e) => set({ noticeWeeks: e.target.value })} />
          {err("noticeWeeks")}
        </>
      )}
      </details>
      <div className="row">
        <div>
          <label htmlFor={`${id}-portfolio`}>Portfolio link (optional)</label>
          <input id={`${id}-portfolio`} type="text" inputMode="url" value={form.portfolioUrl} aria-describedby={describedBy("portfolioUrl")} onChange={(e) => set({ portfolioUrl: e.target.value })} />
          {err("portfolioUrl")}
        </div>
        <div>
          <label htmlFor={`${id}-resume`}>Resume link (optional)</label>
          <input id={`${id}-resume`} type="text" inputMode="url" value={form.resumeUrl} aria-describedby={describedBy("resumeUrl")} onChange={(e) => set({ resumeUrl: e.target.value })} />
          {err("resumeUrl")}
        </div>
      </div>
      <p className="muted">Each email has at most 2 links, so drafts use at most one of these. Resumes are never attached.</p>
      <label htmlFor={`${id}-signature`}>Signature (plain text, up to 6 lines, at most 1 link)</label>
      <textarea id={`${id}-signature`} rows={4} value={form.signature} aria-describedby={describedBy("signature")} onChange={(e) => set({ signature: e.target.value })} />
      {err("signature")}
      <label>
        <input type="checkbox" checked={form.optOutOn} onChange={(e) => set({ optOutOn: e.target.checked })} /> Add an opt-out line to every email
      </label>
      {!form.optOutOn && (
        <p className="warning" role="note">
          {OPT_OUT_OFF_NOTE}
        </p>
      )}
      {form.optOutOn && (
        <>
      <label htmlFor={`${id}-optout`}>Opt-out line (on its own line after your signature)</label>
      <input
        id={`${id}-optout`}
        type="text"
        value={form.optOutLine}
        aria-describedby={[describedBy("optOutLine"), `${id}-optout-help`].filter(Boolean).join(" ")}
        onChange={(e) => {
          set({ optOutLine: e.target.value });
          // A stale "Write an opt-out line" would hide the live warning below.
          setErrors(({ optOutLine: _gone, ...rest }) => rest);
        }}
      />
      <p className="muted" id={`${id}-optout-help`}>
        It should tell the reader that a reply stops further emails.{" "}
        {form.optOutLine.trim() !== DEFAULT_OPT_OUT_LINE && (
          <button type="button" className="link" onClick={() => set({ optOutLine: DEFAULT_OPT_OUT_LINE })}>
            Use the default
          </button>
        )}
      </p>
      {err("optOutLine")}
      {!errors.optOutLine && optOutLineWarning(form.optOutLine) && (
        <p className="warning" role="note">
          {optOutLineWarning(form.optOutLine)}
        </p>
      )}
        </>
      )}
      <button
        type="button"
        className="primary"
        onClick={async () => {
          const r = validatePreferences(form);
          if (!r.ok) {
            setErrors(r.errors);
            setNotes([]);
            return;
          }
          setErrors({});
          const p = await savePreferences(r.preferences);
          setForm(toForm(p));
          setNotes(r.notes);
          setSaved(true);
          prefsSaved();
          onSaved();
        }}
      >
        Save preferences
      </button>
      {Object.keys(errors).length > 0 && (
        <p role="alert" className="error">
          Fix the highlighted fields.
        </p>
      )}
      {saved && (
        <p role="status" className="status">
          Preferences saved.
        </p>
      )}
      {notes.map((n) => (
        <p key={n} className="muted">
          {n}
        </p>
      ))}
    </Section>
  );
}
