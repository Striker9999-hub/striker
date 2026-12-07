/**
 * "Send 6 emails now?" (sender 1.8.0). Says when they go, how many stay
 * scheduled because of today's limit, and lists recipients for whom it
 * would be outside 08:00–20:00 or a weekend, with "Keep these scheduled
 * instead". Focus starts on the safe button; Escape closes.
 */
import { useEffect, useId, useRef } from "react";
import { MIN_GAP_MINUTES } from "@/shared/limits";
import { type SendNowEstimate, overCapText, sendNowQuestion, sendNowTiming } from "@/utils/sendNow";

export function SendNowDialog(props: {
  estimate: SendNowEstimate;
  now: Date;
  busy?: boolean;
  /** Ids to mark Send now. */
  onConfirm: (ids: string[]) => void;
  onClose: () => void;
}) {
  const { estimate: e, now, busy, onClose } = props;
  const titleId = useId();
  const safe = useRef<HTMLButtonElement>(null);
  const n = e.send.length;
  const odd = new Set(e.offHours.map((o) => o.item.id));
  const keepOdd = e.send.filter((i) => !odd.has(i.id)).map((i) => i.id);
  const capText = overCapText(e.overCap, n);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    safe.current?.focus();
    return () => before?.focus?.();
  }, []);
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && !busy) {
        ev.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  return (
    <div className="dialog-backdrop">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <h2 id={titleId}>{n === 0 ? "No room left today" : sendNowQuestion(n)}</h2>
        {n > 0 && <p>{sendNowTiming(e, now)}</p>}
        {capText && <p>{capText}</p>}
        {e.offHours.length > 0 && (
          <div className="notice" role="note">
            <p style={{ marginTop: 0 }}>
              It would be outside 08:00–20:00 or a weekend for {e.offHours.length === 1 ? "this recipient" : `these ${e.offHours.length} recipients`}:
            </p>
            <ul aria-label="Recipients outside 08:00–20:00 or on a weekend">
              {e.offHours.map((o) => (
                <li key={o.item.id}>
                  {o.item.to}: {o.local} their time ({o.timeZone})
                </li>
              ))}
            </ul>
          </div>
        )}
        {n > 0 && (
          <p className="muted">
            Send now skips the recipient's sending hours and the random wait. Today's limit, the {MIN_GAP_MINUTES}-minute gap between emails and every check
            still apply. Emails you didn't pick keep their normal schedule and go after these.
          </p>
        )}
        <div className="hstack">
          {n > 0 && (
            <button type="button" className="accent" disabled={busy} onClick={() => props.onConfirm(e.send.map((i) => i.id))}>
              {busy ? "Working…" : n === 1 ? "Send it now" : `Send ${n} now`}
            </button>
          )}
          {e.offHours.length > 0 && keepOdd.length > 0 && (
            <button type="button" disabled={busy} onClick={() => props.onConfirm(keepOdd)}>
              Keep these scheduled instead
            </button>
          )}
          <button type="button" ref={safe} disabled={busy} onClick={onClose}>
            {n === 0 ? "Close" : "Cancel"}
          </button>
        </div>
      </div>
    </div>
  );
}
