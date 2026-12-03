/**
 * Google's granular consent lets a script run with only some of its scopes
 * granted; a call needing a missing one throws. These helpers make that
 * visible instead of failing as a generic error (M3 §2.3).
 */

/** True when the owner hasn't granted every scope in appsscript.json. */
export function needsAuthorization(): boolean {
  try {
    const info = ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.FULL);
    return info.getAuthorizationStatus() === ScriptApp.AuthorizationStatus.REQUIRED;
  } catch {
    return true;
  }
}

/** Menu/editor only: stops the run and shows Google's consent prompt when any scope is missing. */
export function requireAllScopes(): void {
  ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
}
