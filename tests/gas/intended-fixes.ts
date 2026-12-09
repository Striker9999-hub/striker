/**
 * Intended differences from the deployed bundle (reference/Code.js = sender
 * 1.12.0, deployed 9 Dec 2026), applied by equivalence.test.ts.
 * Each is a find/replace that must match exactly once; the patched reference
 * must equal the rebuilt bundle.
 * Entries are esbuild output, so keep them in bundle order. Every entry needs
 * a behaviour test (in equivalence.test.ts) showing what it changes against
 * the raw reference (REFERENCE_RAW).
 * Sender 1.13.0 (9 Dec 2026): editQueued with optOutLine "-" (OPT_OUT_OFF)
 * saves that one email without the opt-out line. Behaviour test: "1.13.0:
 * an edited email without its opt-out line".
 * Generated from the bundle diff; replace the reference and empty this list
 * once the newest version is deployed.
 */
export const INTENDED_FIXES: readonly { name: string; from: string; to: string }[] = [
  {
    "name": "1.13.0 (apps-script/src/logic/manage.ts): editRow takes optOutLine: OPT_OUT_OFF",
    "from": "    const problem = contentProblem({ subject: payload.subject, body: payload.body, optOutLine: row.optOutLine });\n",
    "to": "    const optOutLine = payload.optOutLine === OPT_OUT_OFF ? OPT_OUT_OFF : row.optOutLine;\n    const problem = contentProblem({ subject: payload.subject, body: payload.body, optOutLine });\n"
  },
  {
    "name": "1.13.0 (apps-script/src/logic/manage.ts): the edited row keeps that line, in its hash",
    "from": "      row: { ...row, subject, body, contentHash: contentHash(subject, body, digest, row.optOutLine), approvedAt",
    "to": "      row: { ...row, subject, body, optOutLine, contentHash: contentHash(subject, body, digest, optOutLine), approvedAt"
  },
  {
    "name": "1.13.0 (apps-script/src/version.ts): var SENDER_VERSION = \"1.13.0\";",
    "from": "  var SENDER_VERSION = \"1.12.0\";\n",
    "to": "  var SENDER_VERSION = \"1.13.0\";\n"
  },
  {
    "name": "1.13.0 (apps-script/src/webapp.ts): editQueued passes optOutLine",
    "from": "editRow(row, { subject: p.subject, body: p.body }, now, sha256Hex)",
    "to": "editRow(row, { subject: p.subject, body: p.body, optOutLine: p.optOutLine }, now, sha256Hex)"
  }
];
