import { type FormEvent, useId, useState } from "react";
import type { ConnectInput, ConnectOutcome } from "@/utils/connection";
import type { SenderError, SenderResult } from "@/utils/sender";
import { SenderErrorMessage } from "./SenderErrorMessage";

export const LOST_CODE_HELP =
  "Lost the code? In the Sheet, use Striker → Generate new secret. That shows a new code; the old one stops working.";

interface Props {
  busy: boolean;
  connect(input: ConnectInput): Promise<SenderResult<ConnectOutcome>>;
  onConnected?(outcome: ConnectOutcome): void;
  onCancel?(): void;
}

/** Paste a connection code (or, as a fallback, URL and secret) and confirm it with getStatus. */
export function ConnectForm({ busy, connect, onConnected, onCancel }: Props) {
  const id = useId();
  const [separate, setSeparate] = useState(false);
  const [code, setCode] = useState("");
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState("");
  const [error, setError] = useState<SenderError | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const r = await connect(separate ? { url, secret } : { code });
    if (r.ok) {
      setCode("");
      setSecret("");
      onConnected?.(r.data);
    } else {
      setError(r.error);
    }
  }

  return (
    <form onSubmit={onSubmit} aria-busy={busy}>
      {!separate ? (
        <>
          <label htmlFor={`${id}-code`}>Connection code</label>
          <input
            id={`${id}-code`}
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder="striker1.…"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            aria-describedby={`${id}-help`}
          />
        </>
      ) : (
        <>
          <label htmlFor={`${id}-url`}>Web app URL</label>
          <input
            id={`${id}-url`}
            type="text"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://script.google.com/macros/s/…/exec"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <label htmlFor={`${id}-secret`}>Secret</label>
          <input
            id={`${id}-secret`}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            aria-describedby={`${id}-help`}
          />
        </>
      )}
      <p id={`${id}-help`} className="muted">
        {LOST_CODE_HELP}
      </p>
      <button type="submit" className="primary" disabled={busy}>
        {busy ? "Connecting…" : "Connect"}
      </button>
      <button type="button" className="link" onClick={() => setSeparate((s) => !s)}>
        {separate ? "Paste a connection code instead" : "Enter URL and secret separately"}
      </button>
      {onCancel && (
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      )}
      {error && <SenderErrorMessage error={error} />}
    </form>
  );
}
