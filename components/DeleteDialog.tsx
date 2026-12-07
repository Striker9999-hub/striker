/**
 * "Delete this campaign?" (sender 1.6.0). A modal with the fixed question,
 * what happens, and for a campaign with emails already sent the optional
 * "Also forget these contacts", off by default, with a warning. Focus starts
 * on the safe button; Escape closes.
 */
import { type ReactNode, useEffect, useId, useRef, useState } from "react";

export const DELETE_QUESTION = "Delete this campaign? This can't be undone.";

export function DeleteDialog(props: {
  /** What deleting does, in a sentence or two. */
  details: ReactNode;
  /** Show "Also forget these contacts" (only when emails went out). */
  offerForget?: boolean;
  busy?: boolean;
  onConfirm: (forget: boolean) => void;
  onClose: () => void;
}) {
  const [forget, setForget] = useState(false);
  const titleId = useId();
  const keep = useRef<HTMLButtonElement>(null);
  const { onClose, busy } = props;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    keep.current?.focus();
    return () => before?.focus?.();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  return (
    <div className="dialog-backdrop">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <h2 id={titleId}>{DELETE_QUESTION}</h2>
        <div>{props.details}</div>
        {props.offerForget && (
          <>
            <label className="inline dialog-check">
              <input type="checkbox" checked={forget} disabled={busy} onChange={(e) => setForget(e.target.checked)} /> Also forget these contacts (allow emailing them again)
            </label>
            {forget && (
              <p className="notice" role="note">
                Striker will then let you email people who already got an email from you. Opt-outs and bounces are never forgotten: they stay on your
                do-not-contact list.
              </p>
            )}
          </>
        )}
        <div className="hstack">
          <button type="button" className="danger" disabled={busy} onClick={() => props.onConfirm(forget)}>
            {busy ? "Deleting…" : "Delete campaign"}
          </button>
          <button type="button" ref={keep} disabled={busy} onClick={onClose}>
            Keep it
          </button>
        </div>
      </div>
    </div>
  );
}
