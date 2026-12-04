/**
 * Intended differences from the deployed bundle (reference/Code.js = sender
 * 1.2.0, deployed 3 Dec 2026), applied by equivalence.test.ts.
 * Current entries: sender 1.3.0 (M4, checkContacts), not yet deployed.
 * Each is a find/replace that must match exactly once; the patched reference
 * must equal the rebuilt bundle.
 * Entries are esbuild output, so keep them in bundle order. Every entry needs
 * a behaviour test (in equivalence.test.ts) showing what it changes.
 */
export const INTENDED_FIXES: readonly { name: string; from: string; to: string }[] = [
  {
    // No behaviour change: the email format rules moved to shared/ so the
    // extension's CSV import applies exactly the sender's check (M4 §4.1).
    name: "1.3.0: email rules live in shared/email.ts",
    from: "  // apps-script/src/logic/email.ts\n  function normalizeEmail(value) {\n",
    to: "  // shared/email.ts\n  function normalizeEmail(value) {\n",
  },
];
