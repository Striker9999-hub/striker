/**
 * Intended differences from the deployed bundle (reference/Code.js = sender
 * 1.4.0, deployed 7 Dec 2026), applied by equivalence.test.ts.
 * Each is a find/replace that must match exactly once; the patched reference
 * must equal the rebuilt bundle.
 * Entries are esbuild output, so keep them in bundle order. Every entry needs
 * a behaviour test (in equivalence.test.ts) showing what it changes.
 */
export const INTENDED_FIXES: readonly { name: string; from: string; to: string }[] = [
  {
    name: "1.5.0 opt-out line: new softer line, the old one still accepted",
    from: "  // shared/optout.ts\n  var OPT_OUT_LINE = \"If you'd prefer not to hear from me again, just reply 'no thanks' and I won't contact you further.\";\n  function normalize(text) {\n    return text.replace(/\\s+/g, \" \").trim();\n  }\n  function hasOptOutLine(body) {\n    if (typeof body !== \"string\") return false;\n    const wanted = normalize(OPT_OUT_LINE);\n    return body.split(/\\r?\\n/).some((line) => normalize(line) === wanted);\n  }",
    to: "  // shared/optout.ts\n  var OPT_OUT_LINE = \"If this isn't relevant, just let me know and I won't follow up.\";\n  var LEGACY_OPT_OUT_LINES = [\n    \"If you'd prefer not to hear from me again, just reply 'no thanks' and I won't contact you further.\"\n  ];\n  function normalize(text) {\n    return text.replace(/\\s+/g, \" \").trim();\n  }\n  var ACCEPTED = [OPT_OUT_LINE, ...LEGACY_OPT_OUT_LINES].map(normalize);\n  function isOptOutLine(line) {\n    return ACCEPTED.includes(normalize(line));\n  }\n  function hasOptOutLine(body) {\n    if (typeof body !== \"string\") return false;\n    return body.split(/\\r?\\n/).some(isOptOutLine);\n  }",
  },
  {
    name: "1.5.0 multipart: plain text plus HTML, with the From name",
    from: "\n  // apps-script/src/sender.ts\n  function sendPlainText(to, subject, body) {\n    GmailApp.sendEmail(to, subject, body);\n  }",
    to: "\n  // apps-script/src/logic/html.ts\n  function escapeHtml(text) {\n    return text.replace(/&/g, \"&amp;\").replace(/</g, \"&lt;\").replace(/>/g, \"&gt;\").replace(/\"/g, \"&quot;\").replace(/'/g, \"&#39;\");\n  }\n  function plainToHtml(body) {\n    return body.replace(/\\r\\n?/g, \"\\n\").split(/\\n[ \\t]*\\n+/).map((p) => p.replace(/^\\n+|\\n+$/g, \"\")).filter((p) => p.trim() !== \"\").map((p) => `<p>${p.split(\"\\n\").map(escapeHtml).join(\"<br>\")}</p>`).join(\"\\n\");\n  }\n\n  // shared/fromName.ts\n  var MAX_FROM_NAME_LENGTH = 60;\n  function cleanFromName(raw) {\n    if (typeof raw !== \"string\") return \"\";\n    const name = raw.replace(/[\\u0000-\\u001f\\u007f]/g, \" \").replace(/\\s+/g, \" \").trim();\n    if (name === \"\" || name.length > MAX_FROM_NAME_LENGTH) return \"\";\n    if (/[<>\"@\\\\]|https?:|www\\./i.test(name)) return \"\";\n    if (!/\\p{L}/u.test(name)) return \"\";\n    return name;\n  }\n\n  // apps-script/src/sender.ts\n  function sendEmail(to, subject, body, fromName = \"\") {\n    const name = cleanFromName(fromName);\n    GmailApp.sendEmail(to, subject, body, name ? { htmlBody: plainToHtml(body), name } : { htmlBody: plainToHtml(body) });\n  }",
  },
  {
    name: "1.5.0 From name: Queue column",
    from: "    \"updatedAt\",\n    \"contentHash\"\n    // FR19: hash of the approved subject + body\n  ];",
    to: "    \"updatedAt\",\n    \"contentHash\",\n    // FR19: hash of the approved subject + body\n    \"fromName\"\n    // 1.5.0: From display name (the signature's first line); \"\" = the account's name\n  ];",
  },
  {
    name: "1.5.0 multipart: pause alert",
    from: "    try {\n      sendPlainText(to, email.subject, email.body);\n      appendLog({ ...entry, status: \"sent\" });",
    to: "    try {\n      sendEmail(to, email.subject, email.body);\n      appendLog({ ...entry, status: \"sent\" });",
  },
  {
    name: "1.5.0 From name: kept on each queued row",
    from: "        updatedAt: nowIso,\n        contentHash: contentHash(subject, body, digest)\n      });",
    to: "        updatedAt: nowIso,\n        contentHash: contentHash(subject, body, digest),\n        fromName: cleanFromName(item.fromName)\n      });",
  },
  {
    name: "1.5.0 multipart and From name: queued emails",
    from: "    try {\n      sendPlainText(row.to, row.subject, row.body);\n      row = update(rows, index, { status: \"sent\", statusReason: \"\", sentAt: now.toISOString() }, now);",
    to: "    try {\n      sendEmail(row.to, row.subject, row.body, row.fromName);\n      row = update(rows, index, { status: \"sent\", statusReason: \"\", sentAt: now.toISOString() }, now);",
  },
  {
    name: "1.5.0 version",
    from: "  // apps-script/src/version.ts\n  var SENDER_VERSION = \"1.4.0\";\n",
    to: "  // apps-script/src/version.ts\n  var SENDER_VERSION = \"1.5.0\";\n",
  },
  {
    name: "1.5.0 multipart: test email",
    from: "    try {\n      sendPlainText(to, email.subject, email.body);\n    } catch {",
    to: "    try {\n      sendEmail(to, email.subject, email.body);\n    } catch {",
  },
  {
    name: "1.5.0 account id in getStatus",
    from: "      lastTestEmailAt: lastTestEmailAt(log2),\n      alertEmail: settings.alertEmail\n    };\n  }",
    to: "      lastTestEmailAt: lastTestEmailAt(log2),\n      alertEmail: settings.alertEmail,\n      ...accountIdField()\n    };\n  }\n  function accountIdField() {\n    const email = ownerEmail();\n    return email ? { accountId: sha256Hex(email.trim().toLowerCase()).slice(0, 16) } : {};\n  }",
  },
];
