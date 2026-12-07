/**
 * "Delete this campaign?" (sender 1.6.0). The fixed question, what happens,
 * and for a campaign with emails already sent the optional "Also forget
 * these contacts", off by default, with a warning. Uses the shared Dialog.
 */
import { type ReactNode, useRef, useState } from "react";
import { Dialog } from "./Dialog";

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
  const keep = useRef<HTMLButtonElement>(null);
  const { busy } = props;

  return (
    <Dialog
      title={DELETE_QUESTION}
      busy={busy}
      initialFocus={keep}
      onClose={props.onClose}
      actions={
        <>
          <button type="button" className="danger solid" disabled={busy} onClick={() => props.onConfirm(forget)}>
            {busy ? "Deleting…" : "Delete campaign"}
          </button>
          <button type="button" ref={keep} disabled={busy} onClick={props.onClose}>
            Keep it
          </button>
        </>
      }
    >
      <div className="dialog-body">{props.details}</div>
      {props.offerForget && (
        <>
          <label className="inline dialog-check">
            <input type="checkbox" checked={forget} disabled={busy} onChange={(e) => setForget(e.target.checked)} /> Also forget these contacts (allow emailing them again)
          </label>
          {forget && (
            <p className="notice" role="note">
              You'll then be able to email these people again. Opt-outs and bounces stay on your do-not-contact list.
            </p>
          )}
        </>
      )}
    </Dialog>
  );
}
