/**
 * Intended differences from the deployed bundle (reference/Code.js = sender
 * 1.1.1, M3 step 3, deployed 3 Dec 2026), applied by equivalence.test.ts.
 * Each is a find/replace that must match exactly once; the patched reference
 * must equal the rebuilt bundle.
 * Entries are esbuild output, so keep them in bundle order. Every entry needs
 * a behaviour test (in equivalence.test.ts) showing what it changes.
 */
export const INTENDED_FIXES: readonly { name: string; from: string; to: string }[] = [];
