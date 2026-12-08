/**
 * Settings → AI providers (docs/ai-providers-design.md §11, §16, §17).
 * Free providers first (the default; "Use recommended" uses only these),
 * paid ones in a separate, collapsed list with a spending-limit reminder.
 * Each card: what it costs, the free limit, whether a card is needed, the
 * privacy line, quality and speed from the test set, where to get a key,
 * the sources with their "checked on" dates, and its health. Keys stay in
 * chrome.storage.local. "Check for new AI options" reads the curated list.
 */
import { type FormEvent, useEffect, useState } from "react";
import { Section } from "@/components/Section";
import { Chip, type ChipTone, LearnMore } from "@/components/ui";
import { useConfirm } from "@/components/Dialog";
import { FREE_PRESETS, PAID_PRESETS, cleanAccountId, presetIsStale, type PresetId, type ProviderPreset } from "@/shared/aiProviders";
import { testProvider, type TestResult } from "@/utils/ai/adapters";
import { FIX_BUTTONS } from "@/utils/ai/errors";
import { availability, healthDot, type ProviderHealth } from "@/utils/ai/health";
import { addOfferedModels, aiExtraModelsItem, checkForNewOptions, type CheckResult } from "@/utils/ai/remoteList";
import { RECOMMENDED } from "@/utils/ai/router";
import { loadHealth, loadProviders, markModelChangeSeen, recordReenabled, removeProvider, saveProvider, type ProviderSetup } from "@/utils/ai/store";
import { formatDate, formatDateTime } from "@/utils/dates";
import { requestSiteAccess } from "@/utils/siteAccess";

type Health = Partial<Record<PresetId, ProviderHealth>>;
type Extra = Partial<Record<PresetId, string[]>>;

export function AiProvidersSection() {
  const [setups, setSetups] = useState<ProviderSetup[] | null>(null);
  const [health, setHealth] = useState<Health>({});
  const [extra, setExtra] = useState<Extra>({});
  const reload = async () => {
    const [s, h, e] = await Promise.all([loadProviders(), loadHealth(), aiExtraModelsItem.getValue()]);
    setSetups(s);
    setHealth(h);
    setExtra(e);
  };
  useEffect(() => {
    void reload();
  }, []);
  if (!setups) return null;
  const setupOf = (id: PresetId) => setups.find((s) => s.id === id);
  const paidOn = PAID_PRESETS.some((p) => setupOf(p.id));
  const order = RECOMMENDED.writer;
  const free = [...FREE_PRESETS].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

  return (
    <Section title="AI providers">
      <p className="muted">
        Striker uses your AI providers in this order and switches automatically when one fails or runs out for the day. If none can help, it uses your
        template; sending is never affected. Keys stay in this browser.
      </p>
      <h3>Free (recommended)</h3>
      {free.map((p) => (
        <ProviderCard key={p.id} preset={p} setup={setupOf(p.id)} health={health[p.id]} extraModels={extra[p.id] ?? []} onChange={reload} />
      ))}
      <details className="learn-more" open={paidOn}>
        <summary>Paid providers (opt-in)</summary>
        <p className="muted">
          Used only when you turn one on, and only after every free provider failed. Set a monthly spending limit at the provider first; Striker never
          spends money without showing it.
        </p>
        {PAID_PRESETS.map((p) => (
          <ProviderCard key={p.id} preset={p} setup={setupOf(p.id)} health={health[p.id]} extraModels={extra[p.id] ?? []} onChange={reload} />
        ))}
      </details>
      <NewOptions onAdded={reload} />
    </Section>
  );
}

function status(setup: ProviderSetup | undefined, h: ProviderHealth | undefined, now: number): { tone: ChipTone; text: string } {
  if (!setup) return { tone: "gray", text: "Not set up" };
  if (!setup.enabled) return { tone: "gray", text: "Off" };
  const av = availability(h, now);
  if (!av.ok && av.why === "disabled") return { tone: "red", text: h?.disabled?.cls === "payment" ? "Off: needs payment" : "Off: check the key" };
  if (!av.ok && av.why === "held") return { tone: "yellow", text: `Back ${formatDateTime(av.until!)}` };
  if (!av.ok) return { tone: "yellow", text: "Having problems; retrying later" };
  return healthDot(h, now) === "amber" ? { tone: "yellow", text: "Working (model changed)" } : { tone: "green", text: "Working" };
}

function ProviderCard({ preset: p, setup, health: h, extraModels, onChange }: { preset: ProviderPreset; setup: ProviderSetup | undefined; health: ProviderHealth | undefined; extraModels: string[]; onChange: () => Promise<void> }) {
  const [key, setKey] = useState(setup?.key ?? "");
  const [show, setShow] = useState(false);
  const [accountId, setAccountId] = useState(setup?.accountId ?? "");
  const models = [...new Set([...p.models, ...extraModels, ...(setup?.model ? [setup.model] : [])])];
  const [model, setModel] = useState(setup?.model ?? p.defaultModel);
  const [enabled, setEnabled] = useState(setup?.enabled ?? true);
  const [optOut, setOptOut] = useState(!!setup?.trainingOptOutConfirmed);
  const [limitSet, setLimitSet] = useState(!!setup?.spendingLimitAcknowledged);
  const [test, setTest] = useState<TestResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirm, dialog] = useConfirm();
  const st = status(setup, h, Date.now());
  const paid = p.tier === "paid";
  const id = `ai-${p.id}`;
  const fix = h?.disabled ? FIX_BUTTONS[h.disabled.cls] : null;
  /** The free Gemini key is edited in its own section (with its format checks and budget); this card sets the model and on/off. */
  const sharedGeminiKey = p.id === "gemini";

  const cfg = () => ({ id: p.id, key, model, ...(p.needsAccountId ? { accountId } : {}) });

  async function onTest() {
    setBusy(true);
    setTest(null);
    try {
      setTest(await testProvider(cfg()));
    } finally {
      setBusy(false);
    }
  }

  function onSave(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    if (key.trim() === "") return setMessage({ ok: false, text: sharedGeminiKey ? "Add your key in “Gemini API key” above first." : "Paste a key first." });
    if (p.needsAccountId && !cleanAccountId(accountId)) return setMessage({ ok: false, text: "The account ID is 32 characters, letters a–f and digits only." });
    if (paid && !limitSet) return setMessage({ ok: false, text: `Tick that you set a spending limit at ${p.label} first.` });
    // Site access is asked inside the click (Chrome needs the gesture), before anything else is awaited.
    const access = p.siteAccessHost ? requestSiteAccess([p.siteAccessHost]) : Promise.resolve({ ok: true as const });
    void access.then(async (a) => {
      if (!a.ok) return setMessage({ ok: false, text: `${p.label} needs access to ${p.siteAccessHost} to answer Striker. ${a.message}` });
      setBusy(true);
      try {
        const t = await testProvider(cfg());
        setTest(t);
        await saveProvider({ ...cfg(), enabled, ...(optOut ? { trainingOptOutConfirmed: true as const } : {}), ...(limitSet ? { spendingLimitAcknowledged: true as const } : {}) });
        if (t.ok && h?.disabled) await recordReenabled(p.id);
        setMessage(t.ok ? { ok: true, text: "Saved. The connection works." } : { ok: false, text: `Saved, but the test failed: ${t.message}` });
        await onChange();
      } catch (err) {
        setMessage({ ok: false, text: err instanceof Error ? err.message : "Couldn't save." });
      } finally {
        setBusy(false);
      }
    });
  }

  async function onRemove() {
    const ok = await confirm({ title: `Remove ${p.label}?`, body: "Its key is deleted from this browser. You can add it again later.", confirmLabel: "Remove" });
    if (!ok) return;
    await removeProvider(p.id);
    setKey("");
    setMessage({ ok: true, text: "Removed." });
    await onChange();
  }

  return (
    <article className="card provider-card" aria-labelledby={`${id}-title`}>
      <div className="card-head">
        <h4 id={`${id}-title`}>{p.label}</h4>
        <Chip tone={st.tone} dot>
          {st.text}
        </Chip>
      </div>
      <ul className="provider-facts">
        <li>{p.freeLimit}</li>
        <li>{p.cardNeeded ? "Card or payment method needed." : "No card needed."}</li>
        <li>Privacy: {p.privacy}</li>
        <li>
          Quality: {p.quality.factPassRate === null ? "not measured yet" : `${Math.round(p.quality.factPassRate * 100)}% of facts pass the quote check`}
          {" · "}Speed: {p.speed.secondsPerCompany === null ? "not measured yet" : `about ${p.speed.secondsPerCompany} s a company`}
        </li>
      </ul>
      {h?.disabled && (
        <p className="warning" role="status">
          {h.disabled.cls === "payment" ? `${p.label} needs payment or credit (its free plan may have ended).` : `${p.label} didn't accept the key.`} It's off until you fix it and save.
          {fix?.kind === "open_billing" && p.billingUrl && (
            <>
              {" "}
              <a href={p.billingUrl} target="_blank" rel="noreferrer">
                {fix.label}
              </a>
            </>
          )}
        </p>
      )}
      {h?.modelChange && !h.modelChange.seen && (
        <p className="notice" role="status">
          {p.label} retired {h.modelChange.from}; Striker switched to {h.modelChange.to} on {formatDate(h.modelChange.at)}.{" "}
          <button type="button" className="link" onClick={() => void markModelChangeSeen(p.id).then(onChange)}>
            OK
          </button>
        </p>
      )}
      {paid && (
        <div className="notice" role="note">
          <strong>Set a monthly spending limit at {p.label} first.</strong>{" "}
          {p.billingUrl && (
            <a href={p.billingUrl} target="_blank" rel="noreferrer">
              Open {p.label} limits
            </a>
          )}
          <label className="check">
            <input type="checkbox" checked={limitSet} onChange={(e) => setLimitSet(e.target.checked)} /> I set a spending limit at {p.label}
          </label>
        </div>
      )}
      {p.trainingOptOutSteps && (
        <div className="notice" role="note">
          <strong>Turn off training first</strong> if you want {p.label} to write lines that use your profile:
          <ol>
            {p.trainingOptOutSteps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <label className="check">
            <input type="checkbox" checked={optOut} onChange={(e) => setOptOut(e.target.checked)} /> I turned off training at {p.label}
          </label>
          {!optOut && <p className="muted">Until then {p.label} only reads company pages; it never gets your profile.</p>}
        </div>
      )}
      <LearnMore summary="How to get a key">
        <ol>
          {p.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <a href={p.keyUrl} target="_blank" rel="noreferrer">
          Open {p.label}
        </a>
      </LearnMore>
      <form onSubmit={onSave}>
        {sharedGeminiKey ? (
          <p className="muted">{key.trim() ? "Uses the key in “Gemini API key” above." : "Add your key in “Gemini API key” above first."}</p>
        ) : (
          <>
            <label htmlFor={`${id}-key`}>
              {p.label} {p.needsAccountId ? "API token" : "API key"}
            </label>
            <input id={`${id}-key`} type={show ? "text" : "password"} autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} />
          </>
        )}
        {p.needsAccountId && (
          <>
            <label htmlFor={`${id}-acct`}>{p.label} account ID</label>
            <input id={`${id}-acct`} autoComplete="off" spellCheck={false} value={accountId} onChange={(e) => setAccountId(e.target.value)} placeholder="32 characters, a–f and 0–9" />
          </>
        )}
        <label htmlFor={`${id}-model`}>{p.label} model</label>
        <select id={`${id}-model`} value={model} onChange={(e) => setModel(e.target.value)}>
          {models.map((m) => (
            <option key={m} value={m}>
              {m === "auto" ? "Automatic (newest Flash)" : m}
            </option>
          ))}
        </select>
        <label className="check">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> {paid ? "Use when free providers can't" : "Use this provider"}
        </label>
        <div className="actions">
          <button type="submit" className="primary" disabled={busy}>
                {setup ? `Save ${p.label}` : `Add ${p.label}`}
          </button>
          {!sharedGeminiKey && (
            <button type="button" onClick={() => setShow((s) => !s)} aria-pressed={show} aria-label={`${show ? "Hide" : "Show"} ${p.label} key`}>
              {show ? "Hide key" : "Show key"}
            </button>
          )}
          <button type="button" onClick={() => void onTest()} disabled={busy || key.trim() === ""} aria-label={`Test ${p.label} connection`}>
            {busy ? "Testing…" : "Test connection"}
          </button>
          {setup && (
            <button type="button" onClick={() => void onRemove()} aria-label={`Remove ${p.label}`}>
              Remove
            </button>
          )}
        </div>
        {test && !message && (
          <p className={test.ok ? "status" : "warning"} role="status">
            {test.message}
          </p>
        )}
        {message && (
          <p className={message.ok ? "status" : "warning"} role="status">
            {message.text}
          </p>
        )}
      </form>
      <p className="muted small">
        Checked on {formatDate(`${p.checkedOn}T12:00:00Z`)}
        {presetIsStale(p) && <strong> (over 90 days ago: details may have changed)</strong>}. Sources:{" "}
        {p.sources.map((s, i) => (
          <span key={s.url + s.claim}>
            {i > 0 && " · "}
            <a href={s.url} target="_blank" rel="noreferrer" title={s.claim}>
              {s.claim.length > 40 ? `${s.claim.slice(0, 40)}…` : s.claim}
            </a>
          </span>
        ))}
      </p>
      {dialog}
    </article>
  );
}

function NewOptions({ onAdded }: { onAdded: () => Promise<void> }) {
  const [result, setResult] = useState<CheckResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<string[]>([]);
  async function onCheck() {
    setBusy(true);
    try {
      setResult(await checkForNewOptions());
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="new-options">
      <button type="button" onClick={() => void onCheck()} disabled={busy}>
        {busy ? "Checking…" : "Check for new AI options"}
      </button>
      {result && !result.ok && (
        <p className="warning" role="status">
          {result.message}
        </p>
      )}
      {result?.ok && result.offers.length === 0 && (
        <p className="status" role="status">
          Nothing new: Striker's list is up to date.
        </p>
      )}
      {result?.ok && result.offers.length > 0 && (
        <ul className="offers" role="status">
          {result.offers.map((o) =>
            o.kind === "models" ? (
              <li key={`m-${o.id}`}>
                New for {o.label}: {o.models.join(", ")}{" "}
                {added.includes(o.id) ? (
                  <span className="status">Added to its model list.</span>
                ) : (
                  <button type="button" className="link" onClick={() => void addOfferedModels(o.id, o.models).then(() => (setAdded((a) => [...a, o.id]), onAdded()))}>
                    Add to model list
                  </button>
                )}
              </li>
            ) : o.kind === "provider" ? (
              <li key={`p-${o.label}`}>
                {o.label} ({o.tier}) is verified and comes with the next Striker update.
              </li>
            ) : (
              <li key={`d-${o.id}`}>
                {o.label}'s details were re-checked on {formatDate(`${o.checkedOn}T12:00:00Z`)}; the next Striker update brings them.
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}
