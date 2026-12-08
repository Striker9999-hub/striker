/**
 * The one file upload in Striker (design system §3): a dashed card with an
 * upload icon, "Drop your file here or browse", a small hint line, and a
 * highlight while a file is dragged over. After choosing: name, size and an
 * optional detail (row count) with Replace and Remove. The hidden input keeps
 * its label, so screen readers and tests find it by name; Enter or Space on
 * the card opens the picker.
 */
import { useId, useRef, useState, type ReactNode } from "react";

export interface ChosenFile {
  name: string;
  size: number;
  /** "48 rows", shown after the size. */
  detail?: string;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function DropZone(props: {
  /** The input's accessible name ("CSV file"). */
  label: string;
  accept: string;
  /** "CSV" in "Drop your CSV here". */
  kind: string;
  /** The small line under it ("CSV, up to 5 MB"). */
  hint: ReactNode;
  chosen?: ChosenFile | null;
  disabled?: boolean;
  busy?: boolean;
  onFile: (file: File) => void;
  onRemove?: () => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const open = () => !props.disabled && input.current?.click();
  const take = (f: File | undefined) => {
    if (f && !props.disabled) props.onFile(f);
  };
  return (
    <div className={`dropzone${over ? " over" : ""}${props.chosen ? " chosen" : ""}`}>
      <label htmlFor={`${id}-input`} className="sr-only">
        {props.label}
      </label>
      <input
        ref={input}
        id={`${id}-input`}
        type="file"
        className="sr-only"
        accept={props.accept}
        disabled={props.disabled}
        tabIndex={-1}
        onChange={(e) => {
          take(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {props.chosen ? (
        <div className="dropzone-file">
          <UploadIcon />
          <span className="dropzone-name">
            <strong>{props.chosen.name}</strong>
            <span className="muted">
              {formatBytes(props.chosen.size)}
              {props.chosen.detail && ` · ${props.chosen.detail}`}
            </span>
          </span>
          <button type="button" className="sm" disabled={props.disabled} onClick={open}>
            Replace
          </button>
          {props.onRemove && (
            <button type="button" className="sm ghost" disabled={props.disabled} onClick={props.onRemove}>
              Remove
            </button>
          )}
        </div>
      ) : (
        <div
          role="button"
          tabIndex={props.disabled ? -1 : 0}
          aria-label={`${props.label}: drop a file or browse`}
          aria-busy={props.busy || undefined}
          className="dropzone-target"
          onClick={open}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              open();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            take(e.dataTransfer.files?.[0]);
          }}
        >
          <UploadIcon />
          <span>
            {props.busy ? (
              "Reading the file…"
            ) : (
              <>
                Drop your {props.kind} here or <span className="dropzone-browse">browse</span>
              </>
            )}
          </span>
          <span className="muted small dropzone-hint" onClick={(e) => e.stopPropagation()}>
            {props.hint}
          </span>
        </div>
      )}
    </div>
  );
}

function UploadIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="dropzone-icon">
      <path d="M12 16V4M7 9l5-5 5 5" />
      <path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
    </svg>
  );
}
