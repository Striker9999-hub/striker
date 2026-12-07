/**
 * The one app dialog (design system, M11 §4.1 items 6–7). Rendered into
 * document.body; while it is open everything else on the page is `inert`, so
 * Tab and screen readers stay inside it. Focus starts on the safe button
 * (`initialFocus`) and goes back where it was on close; Escape closes unless
 * busy. `useConfirm` replaces the browser's confirm() box.
 */
import { type ReactNode, type RefObject, useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

export function Dialog(props: {
  title: ReactNode;
  children?: ReactNode;
  /** The buttons, safest last. */
  actions: ReactNode;
  busy?: boolean;
  /** The element focused on open, normally the safe button. */
  initialFocus?: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const { onClose, busy, initialFocus } = props;
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const backdrop = box.current?.parentElement;
    const others = Array.from(document.body.children).filter((el) => el !== backdrop && !el.hasAttribute("inert")) as HTMLElement[];
    for (const el of others) el.setAttribute("inert", "");
    (initialFocus?.current ?? box.current)?.focus();
    return () => {
      for (const el of others) el.removeAttribute("inert");
      before?.focus?.();
    };
    // Runs once per open dialog.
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

  return createPortal(
    <div className="dialog-backdrop">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={box} tabIndex={-1}>
        <h2 id={titleId}>{props.title}</h2>
        {props.children}
        <div className="dialog-actions">{props.actions}</div>
      </div>
    </div>,
    document.body,
  );
}

/** True while any app dialog is open: page-wide keyboard shortcuts pause. */
export const dialogOpen = () => document.querySelector(".dialog-backdrop") !== null;

export interface ConfirmOptions {
  title: string;
  body?: ReactNode;
  /** Says exactly what happens, e.g. "Approve 6 emails". */
  confirmLabel: string;
  cancelLabel?: string;
  /** Red button: the action deletes, skips or can't be undone. */
  danger?: boolean;
}

/** One question with two buttons; resolves true only on the confirm button. */
export function ConfirmDialog({ options, onDone }: { options: ConfirmOptions; onDone: (ok: boolean) => void }) {
  const safe = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      title={options.title}
      initialFocus={safe}
      onClose={() => onDone(false)}
      actions={
        <>
          <button type="button" className={options.danger ? "danger solid" : "primary"} onClick={() => onDone(true)}>
            {options.confirmLabel}
          </button>
          <button type="button" ref={safe} onClick={() => onDone(false)}>
            {options.cancelLabel ?? "Cancel"}
          </button>
        </>
      }
    >
      {options.body && <div className="dialog-body">{options.body}</div>}
    </Dialog>
  );
}

/**
 * `const [ask, dialog] = useConfirm()`; render `{dialog}`, then
 * `if (!(await ask({...}))) return;`.
 */
export function useConfirm(): [(o: ConfirmOptions) => Promise<boolean>, ReactNode] {
  const [pending, setPending] = useState<{ options: ConfirmOptions; resolve: (ok: boolean) => void } | null>(null);
  const ask = useCallback((options: ConfirmOptions) => new Promise<boolean>((resolve) => setPending({ options, resolve })), []);
  const dialog = pending ? (
    <ConfirmDialog
      options={pending.options}
      onDone={(ok) => {
        pending.resolve(ok);
        setPending(null);
      }}
    />
  ) : null;
  return [ask, dialog];
}
