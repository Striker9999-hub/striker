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
    name: "1.3.0: CHECK_CONTACTS_MAX; email rules live in shared/email.ts (no behaviour change)",
    from: "    // subject/body is a Sheets error such as #ERROR!\n  };\n\n  // apps-script/src/logic/email.ts\n  function normalizeEmail(value) {\n",
    to: "    // subject/body is a Sheets error such as #ERROR!\n  };\n  var CHECK_CONTACTS_MAX = 500;\n\n  // shared/email.ts\n  function normalizeEmail(value) {\n",
  },
  {
    name: "1.3.0: checkContacts logic",
    from: "        log(update(rows, index, { status: \"uncertain\", statusReason: reason }, now), \"uncertain\", \"stuck_sending\", now);\n      }\n    }\n  }\n\n  // apps-script/src/logic/testEmail.ts\n",
    to: "        log(update(rows, index, { status: \"uncertain\", statusReason: reason }, now), \"uncertain\", \"stuck_sending\", now);\n      }\n    }\n  }\n\n  // apps-script/src/logic/contactCheck.ts\n  var RANK = { queued: 1, uncertain: 2, sent: 3 };\n  function priorOf(status) {\n    if (status === \"sent\") return \"sent\";\n    if (status === \"uncertain\") return \"uncertain\";\n    if (status === \"queued\" || status === \"scheduled\" || status === \"sending\") return \"queued\";\n    return null;\n  }\n  function checkContacts(payload, rows, exclusions) {\n    const emails = typeof payload === \"object\" && payload !== null ? payload.emails : void 0;\n    if (!Array.isArray(emails) || emails.length > CHECK_CONTACTS_MAX || !emails.every((e) => typeof e === \"string\")) {\n      return { error: \"invalid_emails\" };\n    }\n    const wanted = /* @__PURE__ */ new Set();\n    for (const e of emails) if (isValidEmail(e)) wanted.add(normalizeEmail(e));\n    const prior = /* @__PURE__ */ new Map();\n    for (const row of rows) {\n      const to = normalizeEmail(row.to);\n      if (!wanted.has(to)) continue;\n      const p = priorOf(row.status);\n      if (p === null) continue;\n      const at = p === \"sent\" && row.sentAt ? row.sentAt : row.updatedAt;\n      const best = prior.get(to);\n      if (!best || RANK[p] > RANK[best.prior] || RANK[p] === RANK[best.prior] && at > best.at) prior.set(to, { prior: p, at });\n    }\n    const matches = [];\n    for (const email of wanted) {\n      const m = { email };\n      if (isExcluded(email, exclusions)) m.excluded = true;\n      const p = prior.get(email);\n      if (p) {\n        m.prior = p.prior;\n        if (p.at) m.at = p.at;\n      }\n      if (m.excluded || m.prior) matches.push(m);\n    }\n    return { result: { matches } };\n  }\n\n  // apps-script/src/logic/testEmail.ts\n",
  },
  {
    name: "1.3.0: SENDER_VERSION and the checkContacts action",
    from: "  // apps-script/src/version.ts\n  var SENDER_VERSION = \"1.2.0\";\n\n  // apps-script/src/webapp.ts\n  var ACTIONS = [\n    \"addToQueue\",\n    \"pause\",\n    \"resume\",\n    \"cancel\",\n    \"getStatus\",\n    \"addExclusion\",\n    \"pushSettings\",\n    \"sendTestEmail\"\n  ];\n  function isRecord3(v) {\n",
    to: "  // apps-script/src/version.ts\n  var SENDER_VERSION = \"1.3.0\";\n\n  // apps-script/src/webapp.ts\n  var ACTIONS = [\n    \"addToQueue\",\n    \"pause\",\n    \"resume\",\n    \"cancel\",\n    \"getStatus\",\n    \"addExclusion\",\n    \"pushSettings\",\n    \"sendTestEmail\",\n    \"checkContacts\"\n  ];\n  function isRecord3(v) {\n",
  },
  {
    name: "1.3.0: checkContacts is answered without the lock (read-only)",
    from: "        console.log(\"request failed: getStatus\");\n        return { ok: false, error: \"internal_error\" };\n      }\n    }\n    const lock",
    to: "        console.log(\"request failed: getStatus\");\n        return { ok: false, error: \"internal_error\" };\n      }\n    }\n    if (action === \"checkContacts\") {\n      try {\n        const checked = checkContacts(request.payload, readQueue(), readExclusions());\n        if (\"error\" in checked) return { ok: false, error: checked.error };\n        console.log(`checked contacts: ${checked.result.matches.length} matches`);\n        return { ok: true, data: checked.result };\n      } catch {\n        console.log(\"request failed: checkContacts\");\n        return { ok: false, error: \"internal_error\" };\n      }\n    }\n    const lock",
  },
];
