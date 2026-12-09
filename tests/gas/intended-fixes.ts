/**
 * Intended differences from the deployed bundle (reference/Code.js = sender
 * 1.13.0, deployed 9 Dec 2026), applied by equivalence.test.ts.
 * Each is a find/replace that must match exactly once; the patched reference
 * must equal the rebuilt bundle.
 * Entries are esbuild output, so keep them in bundle order. Every entry needs
 * a behaviour test (in equivalence.test.ts) showing what it changes against
 * the raw reference (REFERENCE_RAW).
 * Sender 1.14.0 (9 Dec 2026): warm weekend notes. A row queued with
 * window "weekend" goes only Sat/Sun 10:00–16:00 in the recipient's zone,
 * the window is in its content hash, and Send now never applies to it.
 * Behaviour tests: "1.14.0: warm weekend notes".
 * Generated from the bundle diff; replace the reference and empty this list
 * once the newest version is deployed.
 */
export const INTENDED_FIXES: readonly { name: string; from: string; to: string }[] = [
  {
    "name": "1.14.0 (weekend notes): var WEEKEND_NOTE_WINDOW = { days: [0, 6], start: \"10:00\", end: \"16:00\" };",
    "from": "  var DEFAULT_WINDOW_END = \"17:00\";\n",
    "to": "  var DEFAULT_WINDOW_END = \"17:00\";\n  var WEEKEND_NOTE_WINDOW = { days: [0, 6], start: \"10:00\", end: \"16:00\" };\n  var WEEKEND_NOTE = \"weekend\";\n"
  },
  {
    "name": "1.14.0 (weekend notes): \"sendNowAt\",",
    "from": "    \"sendNowAt\"\n",
    "to": "    \"sendNowAt\",\n"
  },
  {
    "name": "1.14.0 (weekend notes): \"window\"",
    "from": "    // 1.8.0: when the user chose Send now (\"\" = the normal schedule); applies on that day only\n",
    "to": "    // 1.8.0: when the user chose Send now (\"\" = the normal schedule); applies on that day only\n    \"window\"\n    // 1.14.0: \"weekend\" = a warm weekend note, sent only Sat/Sun 10:00–16:00 in the recipient's zone; \"\" = the normal window; in the content hash\n"
  },
  {
    "name": "1.14.0 (weekend notes): function contentHash(subject, body, digest, optOutLine = \"\", window = \"\") {",
    "from": "  function contentHash(subject, body, digest, optOutLine = \"\") {\n",
    "to": "  function contentHash(subject, body, digest, optOutLine = \"\", window = \"\") {\n    if (window !== \"\") return digest(JSON.stringify([subject, body, optOutLine, window]));\n"
  },
  {
    "name": "1.14.0 (weekend notes): return row.contentHash !== \"\" && contentHash(row.subject, row.body, digest, row.optOutLine",
    "from": "    return row.contentHash !== \"\" && contentHash(row.subject, row.body, digest, row.optOutLine ?? \"\") === row.contentHash;\n",
    "to": "    return row.contentHash !== \"\" && contentHash(row.subject, row.body, digest, row.optOutLine ?? \"\", row.window ?? \"\") === row.contentHash;\n"
  },
  {
    "name": "1.14.0 (weekend notes): const window = item.window === WEEKEND_NOTE ? WEEKEND_NOTE : \"\";",
    "from": "      const excluded = isExcluded(to, exclusions);\n",
    "to": "      const excluded = isExcluded(to, exclusions);\n      const window = item.window === WEEKEND_NOTE ? WEEKEND_NOTE : \"\";\n"
  },
  {
    "name": "1.14.0 (weekend notes): contentHash: contentHash(subject, body, digest, optOutLine, window),",
    "from": "        contentHash: contentHash(subject, body, digest, optOutLine),\n",
    "to": "        contentHash: contentHash(subject, body, digest, optOutLine, window),\n"
  },
  {
    "name": "1.14.0 (weekend notes): sendNowAt: \"\",",
    "from": "        sendNowAt: \"\"\n",
    "to": "        sendNowAt: \"\",\n        window\n"
  },
  {
    "name": "1.14.0 (weekend notes): if (item.window !== void 0 && item.window !== \"\" && item.window !== WEEKEND_NOTE) return {",
    "from": "    if (!isValidEmail(item.to)) return { code: \"invalid_recipient\" };\n",
    "to": "    if (!isValidEmail(item.to)) return { code: \"invalid_recipient\" };\n    if (item.window !== void 0 && item.window !== \"\" && item.window !== WEEKEND_NOTE) return { code: \"invalid_window\" };\n"
  },
  {
    "name": "1.14.0 (weekend notes): function isInsideWeekendWindow(now, timeZone) {",
    "from": "    return userTimeZone2;\n  }\n",
    "to": "    return userTimeZone2;\n  }\n  function isInsideWeekendWindow(now, timeZone) {\n    const { day, minutes } = localDayAndMinutes(now, timeZone);\n    const start = parseTime(WEEKEND_NOTE_WINDOW.start);\n    const end = parseTime(WEEKEND_NOTE_WINDOW.end);\n    return WEEKEND_NOTE_WINDOW.days.includes(day) && minutes >= start && minutes < end;\n  }\n"
  },
  {
    "name": "1.14.0 (weekend notes): if (!isPending(row.status) || !row.sendNowAt || row.window === WEEKEND_NOTE) return false;",
    "from": "    if (!isPending(row.status) || !row.sendNowAt) return false;\n",
    "to": "    if (!isPending(row.status) || !row.sendNowAt || row.window === WEEKEND_NOTE) return false;\n"
  },
  {
    "name": "1.14.0 (weekend notes): const plan = { mark: [], overCap: [], notPending: [], weekendOnly: [] };",
    "from": "    const plan = { mark: [], overCap: [], notPending: [] };\n",
    "to": "    const plan = { mark: [], overCap: [], notPending: [], weekendOnly: [] };\n"
  },
  {
    "name": "1.14.0 (weekend notes): else if (row.window === WEEKEND_NOTE) plan.weekendOnly.push(row.id);",
    "from": "      if (!isPending(row.status)) plan.notPending.push(row.id);\n",
    "to": "      if (!isPending(row.status)) plan.notPending.push(row.id);\n      else if (row.window === WEEKEND_NOTE) plan.weekendOnly.push(row.id);\n"
  },
  {
    "name": "1.14.0 (weekend notes): const inWindow = (row) => {",
    "from": "    const inWindow = (row) => isInsideWindow(\n      input.now,\n      sendWindow,\n      resolveTimeZone(row.recipientTimeZone, sendWindow.fallbackTimeZone, input.userTimeZone)\n    );\n",
    "to": "    const inWindow = (row) => {\n      const zone = resolveTimeZone(row.recipientTimeZone, sendWindow.fallbackTimeZone, input.userTimeZone);\n      return row.window === WEEKEND_NOTE ? isInsideWeekendWindow(input.now, zone) : isInsideWindow(input.now, sendWindow, zone);\n    };\n"
  },
  {
    "name": "1.14.0 (weekend notes): row: { ...row, subject, body, optOutLine, contentHash: contentHash(subject, body, digest, ",
    "from": "      row: { ...row, subject, body, optOutLine, contentHash: contentHash(subject, body, digest, optOutLine), approvedAt: nowIso, status: \"queued\", scheduledAt: \"\", updatedAt: nowIso },\n",
    "to": "      row: { ...row, subject, body, optOutLine, contentHash: contentHash(subject, body, digest, optOutLine, row.window), approvedAt: nowIso, status: \"queued\", scheduledAt: \"\", updatedAt: nowIso },\n"
  },
  {
    "name": "1.14.0 (weekend notes): var SENDER_VERSION = \"1.14.0\";",
    "from": "  var SENDER_VERSION = \"1.13.0\";\n",
    "to": "  var SENDER_VERSION = \"1.14.0\";\n"
  },
  {
    "name": "1.14.0 (weekend notes): return { ok: true, data: { marked: plan.mark.map((i) => rows[i].id), overCap: plan.overCap",
    "from": "    return { ok: true, data: { marked: plan.mark.map((i) => rows[i].id), overCap: plan.overCap, notPending: plan.notPending, items } };\n",
    "to": "    return { ok: true, data: { marked: plan.mark.map((i) => rows[i].id), overCap: plan.overCap, notPending: plan.notPending, weekendOnly: plan.weekendOnly, items } };\n"
  }
];
