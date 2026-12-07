import type { SenderError } from "@/utils/sender";

/**
 * A sender error: what happened and the one thing to do, with its checklist
 * if any. The sender's code stays behind "Details for support". Text only:
 * nothing from a reply is rendered as markup.
 */
export function SenderErrorMessage({ error }: { error: SenderError }) {
  return (
    <div className="error" role="alert">
      <p>{error.message}</p>
      {error.checklist && (
        <ol>
          {error.checklist.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      )}
      {error.detail && (
        <details className="learn-more">
          <summary>Details for support</summary>
          <p>
            <code>{error.detail}</code>
          </p>
        </details>
      )}
    </div>
  );
}
