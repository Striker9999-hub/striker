/**
 * Small shared UI pieces for the M9 design (§7): line icons (inline SVG, no
 * icon font), status chips, progress bar, the campaign stepper and empty
 * states. Colour is never the only signal: chips always carry text.
 */
import type { ReactNode } from "react";
import { PulseLine } from "./Signal";

const PATHS = {
  home: "M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  send: "M22 2L11 13 M22 2l-7 20-4-9-9-4z",
  users: "M9 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M1 21v-1a6 6 0 0 1 12 0v1 M16 4a4 4 0 0 1 0 8 M23 21v-1a6 6 0 0 0-4-5.6",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21v-1a8 8 0 0 1 16 0v1",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12a7 7 0 0 0 .1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z",
  check: "M20 6L9 17l-5-5",
  bolt: "M13 2L3 14h8l-1 8 10-12h-8z",
  mail: "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M22 6l-10 7L2 6",
  reply: "M9 17l-5-5 5-5 M4 12h11a5 5 0 0 1 5 5v2",
  pause: "M6 4h4v16H6z M14 4h4v16h-4z",
  play: "M6 4l14 8-14 8z",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2",
  alert: "M12 3l10 18H2z M12 10v4 M12 17v.01",
  edit: "M12 20h9 M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
  skip: "M5 4l10 8-10 8z M19 5v14",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z M21 21l-4.3-4.3",
  plus: "M12 5v14 M5 12h14",
  arrow: "M5 12h14 M13 6l6 6-6 6",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18, color = "currentColor" }: { name: IconName; size?: number; color?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {PATHS[name].split(" M").map((d, i) => (
        <path key={i} d={i === 0 ? d : `M${d}`} />
      ))}
    </svg>
  );
}

export type ChipTone = "green" | "blue" | "yellow" | "red" | "gray";

export function Chip({ tone = "gray", dot, children }: { tone?: ChipTone; dot?: boolean; children: ReactNode }) {
  return (
    <span className={`chip ${tone}`}>
      {dot && <span className="dot" aria-hidden="true" />}
      {children}
    </span>
  );
}

/** A progress bar with an accessible value. */
export function ProgressBar({ value, max, label, tone }: { value: number; max: number; label: string; tone?: "yellow" | "green" }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className={`bar${tone ? ` ${tone}` : ""}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

export interface StepInfo {
  title: string;
  hint: string;
  href?: string;
  state: "done" | "current" | "todo";
}

/** The campaign stepper (M9 §4): finished steps can be opened again. */
export function Stepper({ steps }: { steps: StepInfo[] }) {
  return (
    <ol className="stepper" aria-label="Campaign steps">
      {steps.map((s, i) => {
        const inner = (
          <>
            <span className="n">{s.state === "done" ? <Icon name="check" size={14} /> : i + 1}</span>
            <span>
              <b>{s.title}</b>
              <small>{s.hint}</small>
            </span>
          </>
        );
        const cls = s.state === "done" ? "done" : undefined;
        return (
          <li key={s.title} className={cls}>
            {s.href && s.state !== "todo" ? (
              <a href={s.href} className={cls} aria-current={s.state === "current" ? "step" : undefined}>
                {inner}
              </a>
            ) : (
              <span className={`step${cls ? ` ${cls}` : ""}`} aria-current={s.state === "current" ? "step" : undefined}>
                {inner}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** What a screen is for, and one button (M9 §7). */
export function EmptyState({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="card empty">
      <PulseLine width={160} />
      <h2 style={{ justifyContent: "center" }}>{title}</h2>
      <p className="muted">{text}</p>
      {action}
    </div>
  );
}
