/**
 * Intended differences from the deployed bundle (reference/Code.js = sender
 * 1.1.1, M3 step 3, deployed 3 Dec 2026), applied by equivalence.test.ts.
 * Current entries: sender 1.2.0 (lastTestEmailAt), not yet deployed.
 * Each is a find/replace that must match exactly once; the patched reference
 * must equal the rebuilt bundle.
 * Entries are esbuild output, so keep them in bundle order. Every entry needs
 * a behaviour test (in equivalence.test.ts) showing what it changes.
 */
export const INTENDED_FIXES: readonly { name: string; from: string; to: string }[] = [
  {
    name: "1.2.0: lastTestEmailAt helper",
    from: "    }\n    return ids.size;\n  }\n  function buildTestEmail() {\n    return {\n      subject: \"Striker test email\",\n",
    to: "    }\n    return ids.size;\n  }\n  function lastTestEmailAt(log2) {\n    let best = null;\n    for (const e of log2) {\n      if (e.code !== TEST_EMAIL_CODE || e.status !== \"sent\") continue;\n      const at = new Date(e.timestamp).getTime();\n      if (!Number.isNaN(at) && (best === null || at > best)) best = at;\n    }\n    return best === null ? null : new Date(best).toISOString();\n  }\n  function buildTestEmail() {\n    return {\n      subject: \"Striker test email\",\n",
  },
  {
    name: "1.2.0: SENDER_VERSION",
    from: "  }\n\n  // apps-script/src/version.ts\n  var SENDER_VERSION = \"1.1.1\";\n\n  // apps-script/src/webapp.ts\n  var ACTIONS = [\n",
    to: "  }\n\n  // apps-script/src/version.ts\n  var SENDER_VERSION = \"1.2.0\";\n\n  // apps-script/src/webapp.ts\n  var ACTIONS = [\n",
  },
  {
    name: "1.2.0: getStatus reports lastTestEmailAt",
    from: "      sheetTimeZone: timeZone,\n      settings: settings.send,\n      allowlistCount: settings.allowlist.size,\n      needsAuthorization: needsAuthorization()\n    };\n  }\n\n",
    to: "      sheetTimeZone: timeZone,\n      settings: settings.send,\n      allowlistCount: settings.allowlist.size,\n      needsAuthorization: needsAuthorization(),\n      lastTestEmailAt: lastTestEmailAt(log2)\n    };\n  }\n\n",
  },
];
