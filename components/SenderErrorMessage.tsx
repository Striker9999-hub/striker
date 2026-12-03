import type { SenderError } from "@/utils/sender";

/** A sender error with its checklist, if any. Text only: nothing from a reply is rendered as markup. */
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
    </div>
  );
}
