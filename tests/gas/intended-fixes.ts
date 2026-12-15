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
 * Sender 1.15.1 (M11; 1.15.0 was published with class fields Apps Script
 * can't parse): Set up deploys the web app itself through the Apps
 * Script API (path A) or walks through deploying by hand (path B) in a
 * dialog that hands the code to the extension; updateSender and
 * undoSenderUpdate. Behaviour tests: "1.15.0: easy setup and updates".
 * Sender 1.16.0: getStatus reports the Sheet's name and link; renameSheet
 * renames a Sheet still called "Copy of Striker" (the wizard), or any Sheet
 * with always: true (Settings → Rename). Behaviour tests:
 * "1.16.0: naming the Sheet".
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
  },
  {
    "name": "1.15.1 (apps-script/src/main.ts): strikerSaveWebAppUrl: () => strikerSaveWebAppUrl,",
    "from": "    strikerNewSecret: () => strikerNewSecret,\n    strikerPause: () => strikerPause,\n    strikerResume: () => strikerResume,\n    strikerSetup: () => strikerSetup,\n    strikerShowStatus: () => strikerShowStatus,\n    strikerTick: () => strikerTick\n",
    "to": "    strikerNewSecret: () => strikerNewSecret,\n    strikerPause: () => strikerPause,\n    strikerResume: () => strikerResume,\n    strikerSaveWebAppUrl: () => strikerSaveWebAppUrl,\n    strikerSetup: () => strikerSetup,\n    strikerShowStatus: () => strikerShowStatus,\n    strikerTick: () => strikerTick\n"
  },
  {
    "name": "1.15.1 (apps-script/src/state.ts): archivedOn: \"ARCHIVED_ON\",",
    "from": "    nextRunAt: \"NEXT_RUN_AT\",\n    lastRunAt: \"LAST_RUN_AT\",\n    googleLimitUntil: \"GOOGLE_LIMIT_UNTIL\",\n    archivedOn: \"ARCHIVED_ON\"\n  };\n  var PAUSE_REASONS = [\"user\", \"quota\", \"auth\", \"bounces\"];\n  function props() {\n",
    "to": "    nextRunAt: \"NEXT_RUN_AT\",\n    lastRunAt: \"LAST_RUN_AT\",\n    googleLimitUntil: \"GOOGLE_LIMIT_UNTIL\",\n    archivedOn: \"ARCHIVED_ON\",\n    deploymentId: \"DEPLOYMENT_ID\",\n    undoVersionNumber: \"UNDO_VERSION_NUMBER\",\n    undoSenderVersion: \"UNDO_SENDER_VERSION\"\n  };\n  var PAUSE_REASONS = [\"user\", \"quota\", \"auth\", \"bounces\"];\n  function props() {\n"
  },
  {
    "name": "1.15.1 (apps-script/src/state.ts): }",
    "from": "  }\n  function setArchivedOn(day) {\n    props().setProperty(KEY.archivedOn, day);\n  }\n\n  // apps-script/src/dailyCap.ts\n",
    "to": "  }\n  function setArchivedOn(day) {\n    props().setProperty(KEY.archivedOn, day);\n  }\n  function getDeploymentId() {\n    return props().getProperty(KEY.deploymentId);\n  }\n  function setDeploymentId(id) {\n    props().setProperty(KEY.deploymentId, id);\n  }\n  function getUndo() {\n    const n = readMs(KEY.undoVersionNumber);\n    const v = props().getProperty(KEY.undoSenderVersion);\n    return n !== null && v ? { versionNumber: n, senderVersion: v } : null;\n  }\n  function setUndo(undo) {\n    if (undo === null) {\n      props().deleteProperty(KEY.undoVersionNumber);\n      props().deleteProperty(KEY.undoSenderVersion);\n      return;\n    }\n    props().setProperties({ [KEY.undoVersionNumber]: String(undo.versionNumber), [KEY.undoSenderVersion]: undo.senderVersion });\n  }\n\n  // apps-script/src/dailyCap.ts\n"
  },
  {
    "name": "1.15.1 (apps-script/src/logic/manage.ts): // shared/setupHandoff.ts",
    "from": "    }\n  }\n\n  // apps-script/src/logic/manage.ts\n  var RESTORABLE = [STATUS_REASONS.cancelled, STATUS_REASONS.removedByUser];\n  function removeRow(row, now) {\n",
    "to": "    }\n  }\n\n  // shared/setupHandoff.ts\n  var EXTENSION_IDS = [\"iecakieblnmcemfmpaklblnbmgmpnaij\"];\n  var HANDOFF_TYPE = \"striker-connect\";\n  function bundleDigestInput(code, manifest) {\n    return `${code}\n\\0\n${manifest}`;\n  }\n  function compareVersions(a, b) {\n    const parse = (v) => /^\\d+\\.\\d+\\.\\d+$/.test(v) ? v.split(\".\").map(Number) : null;\n    const x = parse(a);\n    const y = parse(b);\n    if (!x || !y) return null;\n    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];\n    return 0;\n  }\n\n  // apps-script/src/logic/deploy.ts\n  function classifyApiError(status, text) {\n    if (status === 403 && /Apps Script API|usersettings/i.test(text)) return \"not_enabled\";\n    if (status === 403 || status === 401) return \"blocked\";\n    return \"failed\";\n  }\n  var DEPLOY_HELP = {\n    not_enabled: \"The Google Apps Script API setting is off. Turn it on at script.google.com/home/usersettings, then run Striker → Set up again. Or deploy by hand below.\",\n    blocked: \"Google didn't allow Striker to deploy itself. Your organisation's Google admin may block this; use a personal Gmail account, or deploy by hand below.\",\n    failed: \"Striker couldn't deploy itself just now. Run Striker → Set up again in a minute, or deploy by hand below.\"\n  };\n  function webAppUrlOf(d) {\n    const url = d?.entryPoints?.find((e) => e.entryPointType === \"WEB_APP\")?.webApp?.url;\n    return typeof url === \"string\" ? url : null;\n  }\n  function pickDeployment(list, rememberedId, currentUrl) {\n    if (rememberedId) {\n      const d = list.find((x) => x.deploymentId === rememberedId);\n      if (d) return d;\n    }\n    if (currentUrl) return list.find((x) => webAppUrlOf(x) === currentUrl) ?? null;\n    return null;\n  }\n  function replaceSenderFiles(files, code, manifest) {\n    if (!files.some((f) => f.name === \"Code\" && f.type === \"SERVER_JS\")) return null;\n    const out = files.filter((f) => f.type !== \"JSON\" || f.name === \"appsscript\").map(({ name, type, source }) => {\n      if (name === \"Code\" && type === \"SERVER_JS\") return { name, type, source: code };\n      if (name === \"appsscript\" && type === \"JSON\") return { name, type, source: manifest };\n      return { name, type, source };\n    });\n    if (!out.some((f) => f.name === \"appsscript\")) out.push({ name: \"appsscript\", type: \"JSON\", source: manifest });\n    return out;\n  }\n  function bundleVersion(code) {\n    return /var SENDER_VERSION = \"(\\d+\\.\\d+\\.\\d+)\";/.exec(code)?.[1] ?? null;\n  }\n\n  // apps-script/src/deploy.ts\n  var ApiFailure = class extends Error {\n    get problem() {\n      return this.message;\n    }\n  };\n  function call(method, path, body) {\n    const response = UrlFetchApp.fetch(`https://script.googleapis.com/v1/projects/${ScriptApp.getScriptId()}${path}`, {\n      method,\n      contentType: \"application/json\",\n      headers: { Authorization: `Bearer ${ScriptApp.getOAuthToken()}` },\n      muteHttpExceptions: true,\n      ...body === void 0 ? {} : { payload: JSON.stringify(body) }\n    });\n    const status = response.getResponseCode();\n    const text = response.getContentText();\n    if (status < 200 || status >= 300) {\n      console.log(`apps script api: ${method} ${path.split(\"?\")[0]} -> ${status}`);\n      throw new ApiFailure(classifyApiError(status, text));\n    }\n    return text ? JSON.parse(text) : {};\n  }\n  function attempt(fn) {\n    try {\n      return { ok: true, data: fn() };\n    } catch (e) {\n      if (e instanceof ApiFailure) return { ok: false, problem: e.problem };\n      console.log(\"apps script api: unexpected failure\");\n      return { ok: false, problem: \"failed\" };\n    }\n  }\n  function listDeployments() {\n    return call(\"get\", \"/deployments\").deployments ?? [];\n  }\n  function currentDeployment() {\n    return pickDeployment(listDeployments(), getDeploymentId(), (readSettings().WEBAPP_URL ?? \"\").trim());\n  }\n  function newVersion(description) {\n    const v = call(\"post\", \"/versions\", { description });\n    if (typeof v.versionNumber !== \"number\") throw new ApiFailure(\"failed\");\n    return v.versionNumber;\n  }\n  function pointDeployment(id, versionNumber, description) {\n    return call(\"put\", `/deployments/${encodeURIComponent(id)}`, {\n      deploymentConfig: { scriptId: ScriptApp.getScriptId(), versionNumber, manifestFileName: \"appsscript\", description }\n    });\n  }\n  function deployWebApp(description) {\n    return attempt(() => {\n      const existing = currentDeployment();\n      const versionNumber = newVersion(description);\n      const d = existing?.deploymentId ? pointDeployment(existing.deploymentId, versionNumber, description) : call(\"post\", \"/deployments\", { versionNumber, manifestFileName: \"appsscript\", description });\n      const url = webAppUrlOf(d) ?? webAppUrlOf(existing);\n      if (!d.deploymentId || !isValidWebAppUrl(url)) throw new ApiFailure(\"failed\");\n      setDeploymentId(d.deploymentId);\n      return { url };\n    });\n  }\n  function installBundle(code, manifest, description) {\n    let restore = null;\n    try {\n      const deployment = currentDeployment();\n      const previous = deployment?.deploymentConfig?.versionNumber;\n      if (!deployment?.deploymentId || typeof previous !== \"number\") return { ok: false, error: \"no_deployment\" };\n      const head = call(\"get\", \"/content\").files ?? [];\n      const files = replaceSenderFiles(head, code, manifest);\n      if (!files) return { ok: false, error: \"not_a_sender\" };\n      call(\"put\", \"/content\", { files });\n      restore = head.map(({ name, type, source }) => ({ name, type, source }));\n      const versionNumber = newVersion(description);\n      pointDeployment(deployment.deploymentId, versionNumber, description);\n      setDeploymentId(deployment.deploymentId);\n      return { ok: true, previous };\n    } catch (e) {\n      if (restore) attempt(() => call(\"put\", \"/content\", { files: restore }));\n      return { ok: false, error: e instanceof ApiFailure ? e.problem : \"failed\" };\n    }\n  }\n  function restoreVersion(versionNumber, description) {\n    try {\n      const deployment = currentDeployment();\n      if (!deployment?.deploymentId) return { ok: false, error: \"no_deployment\" };\n      const files = call(\"get\", `/content?versionNumber=${versionNumber}`).files ?? [];\n      if (!files.some((f) => f.name === \"Code\")) return { ok: false, error: \"not_a_sender\" };\n      call(\"put\", \"/content\", { files: files.map(({ name, type, source }) => ({ name, type, source })) });\n      pointDeployment(deployment.deploymentId, versionNumber, description);\n      return { ok: true };\n    } catch (e) {\n      return { ok: false, error: e instanceof ApiFailure ? e.problem : \"failed\" };\n    }\n  }\n\n  // apps-script/src/logic/manage.ts\n  var RESTORABLE = [STATUS_REASONS.cancelled, STATUS_REASONS.removedByUser];\n  function removeRow(row, now) {\n"
  },
  {
    "name": "1.15.1 (apps-script/src/logic/testEmail.ts): function testEmailId(now, attempt2) {",
    "from": "  // apps-script/src/logic/testEmail.ts\n  var TEST_EMAIL_CODE = \"test_email\";\n  var MAX_TEST_EMAILS_PER_DAY = 3;\n  function testEmailId(now, attempt) {\n    return `test-${now.toISOString()}-${attempt}`;\n  }\n  function countTestEmailsToday(log2, now, timeZone) {\n    const today = dayKey(now, timeZone);\n",
    "to": "  // apps-script/src/logic/testEmail.ts\n  var TEST_EMAIL_CODE = \"test_email\";\n  var MAX_TEST_EMAILS_PER_DAY = 3;\n  function testEmailId(now, attempt2) {\n    return `test-${now.toISOString()}-${attempt2}`;\n  }\n  function countTestEmailsToday(log2, now, timeZone) {\n    const today = dayKey(now, timeZone);\n"
  },
  {
    "name": "1.15.1 (apps-script/src/version.ts): var SENDER_VERSION = \"1.15.1\";",
    "from": "  }\n\n  // apps-script/src/version.ts\n  var SENDER_VERSION = \"1.14.0\";\n\n  // apps-script/src/webapp.ts\n  var ACTIONS = [\n",
    "to": "  }\n\n  // apps-script/src/version.ts\n  var SENDER_VERSION = \"1.15.1\";\n\n  // apps-script/src/webapp.ts\n  var ACTIONS = [\n"
  },
  {
    "name": "1.15.1 (apps-script/src/webapp.ts): \"undoSendNow\",",
    "from": "    \"syncBounces\",\n    \"deleteCampaign\",\n    \"sendNow\",\n    \"undoSendNow\"\n  ];\n  var SEND_KEYS = [\"dailySends\", \"dailySendsMin\", \"gapRangeMinutes\", \"sendWindow\"];\n  var READ_ONLY = {\n",
    "to": "    \"syncBounces\",\n    \"deleteCampaign\",\n    \"sendNow\",\n    \"undoSendNow\",\n    \"updateSender\",\n    \"undoSenderUpdate\"\n  ];\n  var SEND_KEYS = [\"dailySends\", \"dailySendsMin\", \"gapRangeMinutes\", \"sendWindow\"];\n  var READ_ONLY = {\n"
  },
  {
    "name": "1.15.1 (apps-script/src/webapp.ts): case \"updateSender\":",
    "from": "          return sendNow(request.payload, now);\n        case \"undoSendNow\":\n          return undoSendNow(request.payload, now);\n        default:\n          return { ok: false, error: \"unknown_action\" };\n      }\n",
    "to": "          return sendNow(request.payload, now);\n        case \"undoSendNow\":\n          return undoSendNow(request.payload, now);\n        case \"updateSender\":\n          return updateSender(request.payload);\n        case \"undoSenderUpdate\":\n          return undoSenderUpdate();\n        default:\n          return { ok: false, error: \"unknown_action\" };\n      }\n"
  },
  {
    "name": "1.15.1 (apps-script/src/webapp.ts): lastRunAt: lastRun === null ? null : new Date(lastRun).toISOString(),",
    "from": "      ...accountIdField(),\n      capFreesAt: capFrees === null ? null : new Date(capFrees).toISOString(),\n      googleLimitUntil: googleLimitUntil === null ? null : new Date(googleLimitUntil).toISOString(),\n      lastRunAt: lastRun === null ? null : new Date(lastRun).toISOString()\n    };\n  }\n  function accountIdField() {\n",
    "to": "      ...accountIdField(),\n      capFreesAt: capFrees === null ? null : new Date(capFrees).toISOString(),\n      googleLimitUntil: googleLimitUntil === null ? null : new Date(googleLimitUntil).toISOString(),\n      lastRunAt: lastRun === null ? null : new Date(lastRun).toISOString(),\n      undoVersion: getUndo()?.senderVersion ?? null\n    };\n  }\n  function accountIdField() {\n"
  },
  {
    "name": "1.15.1 (apps-script/src/webapp.ts): }",
    "from": "      lastRunAt: lastRun === null ? null : new Date(lastRun).toISOString(),\n      undoVersion: getUndo()?.senderVersion ?? null\n    };\n  }\n  function accountIdField() {\n    const email = ownerEmail();\n",
    "to": "      lastRunAt: lastRun === null ? null : new Date(lastRun).toISOString(),\n      undoVersion: getUndo()?.senderVersion ?? null\n    };\n  }\n  function updateSender(payload) {\n    if (!isRecord3(payload)) return { ok: false, error: \"invalid_bundle\" };\n    const { code, manifest, sha256, version } = payload;\n    if (typeof code !== \"string\" || typeof manifest !== \"string\" || typeof sha256 !== \"string\" || typeof version !== \"string\") {\n      return { ok: false, error: \"invalid_bundle\" };\n    }\n    if (code.length > 2e6 || manifest.length > 2e4 || bundleVersion(code) !== version) return { ok: false, error: \"invalid_bundle\" };\n    try {\n      JSON.parse(manifest);\n    } catch {\n      return { ok: false, error: \"invalid_bundle\" };\n    }\n    const order = compareVersions(version, SENDER_VERSION);\n    if (order === null) return { ok: false, error: \"invalid_bundle\" };\n    if (order < 0) return { ok: false, error: \"downgrade\" };\n    if (order === 0) return { ok: false, error: \"same_version\" };\n    if (sha256Hex(bundleDigestInput(code, manifest)) !== sha256.toLowerCase()) return { ok: false, error: \"hash_mismatch\" };\n    const installed = installBundle(code, manifest, `Striker sender ${version}`);\n    if (!installed.ok) return { ok: false, error: installed.error };\n    setUndo({ versionNumber: installed.previous, senderVersion: SENDER_VERSION });\n    console.log(`sender updated: ${SENDER_VERSION} -> ${version}`);\n    return { ok: true, data: { from: SENDER_VERSION, to: version } };\n  }\n  function undoSenderUpdate() {\n    const undo = getUndo();\n    if (!undo) return { ok: false, error: \"nothing_to_undo\" };\n    const restored = restoreVersion(undo.versionNumber, `Striker sender ${undo.senderVersion} (undo)`);\n    if (!restored.ok) return { ok: false, error: restored.error };\n    setUndo(null);\n    console.log(`sender update undone: back to ${undo.senderVersion}`);\n    return { ok: true, data: { restored: undo.senderVersion } };\n  }\n  function accountIdField() {\n    const email = ownerEmail();\n"
  },
  {
    "name": "1.15.1 (apps-script/src/webapp.ts): }",
    "from": "  function accountIdField() {\n    const email = ownerEmail();\n    return email ? { accountId: sha256Hex(email.trim().toLowerCase()).slice(0, 16) } : {};\n  }\n\n  // apps-script/src/main.ts\n",
    "to": "  function accountIdField() {\n    const email = ownerEmail();\n    return email ? { accountId: sha256Hex(email.trim().toLowerCase()).slice(0, 16) } : {};\n  }\n\n  // apps-script/src/logic/setupDialog.ts\n  function scriptJson(value) {\n    return JSON.stringify(value).replace(/</g, \"\\\\u003c\").replace(/>/g, \"\\\\u003e\").replace(/&/g, \"\\\\u0026\");\n  }\n  var STYLE = `\nbody{font:14px/1.45 Arial,sans-serif;color:#202124;margin:0;padding:4px 2px}\nh2{font-size:16px;margin:0 0 8px}\np{margin:0 0 10px}\nol{margin:0 0 10px;padding-left:20px}\nli{margin-bottom:3px}\n.ok{color:#137333}.err{color:#b3261e}\nbutton{font:inherit;padding:7px 14px;border-radius:6px;border:1px solid #dadce0;background:#fff;cursor:pointer}\nbutton.primary{background:#1a73e8;border-color:#1a73e8;color:#fff}\ninput,textarea{font:12px monospace;width:100%;box-sizing:border-box;padding:6px;border:1px solid #dadce0;border-radius:6px}\ntextarea{height:64px;resize:none}\n.row{display:flex;gap:8px;margin:8px 0}\n.hidden{display:none}\nsmall{color:#5f6368}\n`;\n  var SCRIPT = `\nvar $ = function (id) { return document.getElementById(id); };\nfunction show(id, on) { $(id).classList.toggle(\"hidden\", !on); }\nfunction codeView(code, deployed) {\n  DATA.code = code;\n  $(\"code\").value = code;\n  $(\"deployed\").textContent = deployed ? \"Your sender is deployed and ready.\" : \"Your sender is ready.\";\n  show(\"url-view\", false);\n  show(\"code-view\", true);\n}\nfunction fallback(text) {\n  $(\"connect-status\").className = \"err\";\n  $(\"connect-status\").textContent = text;\n  show(\"copy-box\", true);\n}\nfunction connect() {\n  var ids = DATA.ids, left = ids.length, done = false;\n  var rt = window.chrome && window.chrome.runtime;\n  if (!rt || !rt.sendMessage) return fallback(\"Couldn't reach the Striker extension from here. Copy the code below and paste it into Striker.\");\n  $(\"connect-status\").className = \"\";\n  $(\"connect-status\").textContent = \"Connecting…\";\n  var miss = function () { if (--left === 0 && !done) fallback(\"The Striker extension didn't answer. Copy the code below and paste it into Striker.\"); };\n  ids.forEach(function (id) {\n    try {\n      rt.sendMessage(id, { type: DATA.type, code: DATA.code, sheetName: DATA.sheet }, function (reply) {\n        void (rt.lastError);\n        if (!done && reply && reply.ok) {\n          done = true;\n          $(\"connect-status\").className = \"ok\";\n          $(\"connect-status\").textContent = \"Sent. Go back to Striker and confirm. You can close this window.\";\n        } else miss();\n      });\n    } catch (e) { miss(); }\n  });\n}\nfunction copyCode() {\n  var box = $(\"code\");\n  box.select();\n  var ok = false;\n  try { ok = document.execCommand(\"copy\"); } catch (e) {}\n  $(\"copy-status\").textContent = ok ? \"Copied.\" : \"Select the code and press Ctrl+C (⌘C on a Mac).\";\n}\nfunction saveUrl() {\n  var url = $(\"url\").value.trim();\n  $(\"url-status\").className = \"\";\n  $(\"url-status\").textContent = \"Checking…\";\n  google.script.run\n    .withSuccessHandler(function (r) {\n      if (r && r.code) codeView(r.code, false);\n      else { $(\"url-status\").className = \"err\"; $(\"url-status\").textContent = (r && r.error) || \"That didn't work. Try again.\"; }\n    })\n    .withFailureHandler(function () { $(\"url-status\").className = \"err\"; $(\"url-status\").textContent = \"That didn't work. Try again.\"; })\n    .strikerSaveWebAppUrl(url);\n}\nif (DATA.code) codeView(DATA.code, DATA.deployed);\n`;\n  function setupDialogHtml(view2) {\n    const data = {\n      ids: EXTENSION_IDS,\n      type: HANDOFF_TYPE,\n      sheet: view2.sheetName,\n      code: view2.kind === \"code\" ? view2.code : \"\",\n      deployed: view2.kind === \"code\" && view2.deployed\n    };\n    const problem = view2.kind === \"url\" && view2.problem ? DEPLOY_HELP[view2.problem] : \"\";\n    return `<!DOCTYPE html><html><head><base target=\"_top\"><style>${STYLE}</style></head><body>\n<div id=\"code-view\" class=\"hidden\">\n<h2 id=\"deployed\" class=\"ok\"></h2>\n<p>Connect it to the Striker extension. Striker asks you to confirm before it saves anything.</p>\n<div class=\"row\"><button class=\"primary\" onclick=\"connect()\">Connect Striker</button></div>\n<p id=\"connect-status\" role=\"status\"></p>\n<div id=\"copy-box\"><small>Or copy this connection code and paste it into Striker. It works like a password: don't share it.</small>\n<textarea id=\"code\" readonly aria-label=\"Connection code\"></textarea>\n<div class=\"row\"><button onclick=\"copyCode()\">Copy the code</button><span id=\"copy-status\" role=\"status\"></span></div></div>\n</div>\n<div id=\"url-view\"${view2.kind === \"code\" ? ' class=\"hidden\"' : \"\"}>\n<h2>Deploy the sender by hand</h2>\n${problem ? `<p class=\"err\" id=\"problem\"></p>` : \"\"}\n<ol>\n<li>Extensions → Apps Script.</li>\n<li>Deploy → New deployment. Click the gear ⚙ next to \"Select type\" and choose <b>Web app</b>.</li>\n<li>Execute as: <b>Me</b>. Who has access: <b>Anyone</b>.</li>\n<li>Deploy. Allow access if Google asks, then copy the <b>Web app URL</b> (it ends in /exec).</li>\n</ol>\n<input id=\"url\" placeholder=\"https://script.google.com/macros/s/…/exec\" aria-label=\"Web app URL\">\n<div class=\"row\"><button class=\"primary\" onclick=\"saveUrl()\">Save and connect</button></div>\n<p id=\"url-status\" role=\"status\"></p>\n</div>\n<script>var DATA = ${scriptJson(data)};\nvar PROBLEM = ${scriptJson(problem)};\nif (PROBLEM && document.getElementById(\"problem\")) document.getElementById(\"problem\").textContent = PROBLEM;\n${SCRIPT}</script>\n</body></html>`;\n  }\n\n  // apps-script/src/main.ts\n"
  },
  {
    "name": "1.15.1 (apps-script/src/main.ts): if ((readSettings().WEBAPP_URL ?? \"\").trim() === \"\") {",
    "from": "      );\n      return;\n    }\n    const url = webAppUrlOrExplain();\n    if (url !== null) showCode(url, generateSecret());\n  }\n",
    "to": "      );\n      return;\n    }\n    if ((readSettings().WEBAPP_URL ?? \"\").trim() === \"\") {\n      const deployed = deployWebApp(`Striker sender ${SENDER_VERSION}`);\n      if (!deployed.ok) {\n        showDialog({ kind: \"url\", sheetName: sheetName(), problem: deployed.problem });\n        return;\n      }\n      writeSettings({ WEBAPP_URL: deployed.data.url });\n      showCode(deployed.data.url, generateSecret(), true);\n      return;\n    }\n    const url = webAppUrlOrExplain();\n    if (url !== null) showCode(url, generateSecret());\n  }\n"
  },
  {
    "name": "1.15.1 (apps-script/src/main.ts): }",
    "from": "    }\n    const url = webAppUrlOrExplain();\n    if (url !== null) showCode(url, generateSecret());\n  }\n  function strikerNewSecret() {\n    const url = webAppUrlOrExplain();\n",
    "to": "    }\n    const url = webAppUrlOrExplain();\n    if (url !== null) showCode(url, generateSecret());\n  }\n  var PASTED_URL_HELP = {\n    empty: \"Paste the web app URL first.\",\n    dev: \"That's the /dev test URL. Copy the Web app URL instead: Deploy → Manage deployments; it ends in /exec.\",\n    invalid: \"That isn't a web app URL. It looks like https://script.google.com/macros/s/…/exec.\"\n  };\n  function strikerSaveWebAppUrl(raw) {\n    const url = typeof raw === \"string\" ? raw.trim() : \"\";\n    const problem = webAppUrlProblem(url);\n    if (problem !== null) return { error: PASTED_URL_HELP[problem] };\n    const lock = LockService.getScriptLock();\n    lock.waitLock(3e4);\n    try {\n      if (getSecret()) return { error: \"Striker is already connected. To connect again, use Striker → Generate new secret.\" };\n      writeSettings({ WEBAPP_URL: url });\n      wakeNow();\n      return { code: formatConnectionCode(url, generateSecret()) };\n    } finally {\n      lock.releaseLock();\n    }\n  }\n  function strikerNewSecret() {\n    const url = webAppUrlOrExplain();\n"
  },
  {
    "name": "1.15.1 (apps-script/src/main.ts): function sheetName() {",
    "from": "    );\n    if (answer === ui.Button.OK) showCode(url, generateSecret());\n  }\n  function showCode(url, secret) {\n    SpreadsheetApp.getUi().alert(\n      \"Striker connection code\",\n      `${formatConnectionCode(url, secret)}\n\nPaste this into the Striker extension. It will not be shown again.`,\n      SpreadsheetApp.getUi().ButtonSet.OK\n    );\n  }\n  function strikerPause() {\n    const ui = SpreadsheetApp.getUi();\n",
    "to": "    );\n    if (answer === ui.Button.OK) showCode(url, generateSecret());\n  }\n  function sheetName() {\n    return SpreadsheetApp.getActiveSpreadsheet().getName();\n  }\n  function showDialog(view2) {\n    const page = HtmlService.createHtmlOutput(setupDialogHtml(view2)).setWidth(480).setHeight(460);\n    SpreadsheetApp.getUi().showModalDialog(page, view2.kind === \"code\" ? \"Striker connection code\" : \"Striker: deploy the sender\");\n  }\n  function showCode(url, secret, deployed = false) {\n    showDialog({ kind: \"code\", code: formatConnectionCode(url, secret), sheetName: sheetName(), deployed });\n  }\n  function strikerPause() {\n    const ui = SpreadsheetApp.getUi();\n"
  },
  {
    "name": "1.15.1 (apps-script/src/main.ts): function strikerSaveWebAppUrl(e) { return Striker.strikerSaveWebAppUrl(e); }",
    "from": "function strikerNewSecret(e) { return Striker.strikerNewSecret(e); }\nfunction strikerPause(e) { return Striker.strikerPause(e); }\nfunction strikerResume(e) { return Striker.strikerResume(e); }\n",
    "to": "function strikerNewSecret(e) { return Striker.strikerNewSecret(e); }\nfunction strikerPause(e) { return Striker.strikerPause(e); }\nfunction strikerResume(e) { return Striker.strikerResume(e); }\nfunction strikerSaveWebAppUrl(e) { return Striker.strikerSaveWebAppUrl(e); }\n"
  },
  {
    "name": "1.16.0 (shared/setupHandoff.ts): // apps-script/src/logic/sheetName.ts",
    "from": "    }\n  }\n\n  // shared/setupHandoff.ts\n  var EXTENSION_IDS = [\"iecakieblnmcemfmpaklblnbmgmpnaij\"];\n  var HANDOFF_TYPE = \"striker-connect\";\n",
    "to": "    }\n  }\n\n  // apps-script/src/logic/sheetName.ts\n  var TEMPLATE_SHEET_NAME = \"Striker\";\n  var UNRENAMED_COPY_NAME = `Copy of ${TEMPLATE_SHEET_NAME}`;\n  var MAX_SHEET_NAME = 100;\n  function cleanSheetName(raw) {\n    if (typeof raw !== \"string\") return null;\n    if (/[\\u0000-\\u001f\\u007f]/.test(raw.replace(/[\\t\\n\\r]/g, \" \"))) return null;\n    const name = raw.replace(/\\s+/g, \" \").trim();\n    return name && name.length <= MAX_SHEET_NAME ? name : null;\n  }\n  function isUnrenamedCopy(current) {\n    return current.trim() === UNRENAMED_COPY_NAME;\n  }\n\n  // shared/setupHandoff.ts\n  var EXTENSION_IDS = [\"iecakieblnmcemfmpaklblnbmgmpnaij\"];\n  var HANDOFF_TYPE = \"striker-connect\";\n"
  },
  {
    "name": "1.16.0 (apps-script/src/version.ts): var SENDER_VERSION = \"1.16.0\";",
    "from": "  }\n\n  // apps-script/src/version.ts\n  var SENDER_VERSION = \"1.15.1\";\n\n  // apps-script/src/webapp.ts\n  var ACTIONS = [\n",
    "to": "  }\n\n  // apps-script/src/version.ts\n  var SENDER_VERSION = \"1.16.0\";\n\n  // apps-script/src/webapp.ts\n  var ACTIONS = [\n"
  },
  {
    "name": "1.16.0 (apps-script/src/webapp.ts): \"undoSenderUpdate\",",
    "from": "    \"sendNow\",\n    \"undoSendNow\",\n    \"updateSender\",\n    \"undoSenderUpdate\"\n  ];\n  var SEND_KEYS = [\"dailySends\", \"dailySendsMin\", \"gapRangeMinutes\", \"sendWindow\"];\n  var READ_ONLY = {\n",
    "to": "    \"sendNow\",\n    \"undoSendNow\",\n    \"updateSender\",\n    \"undoSenderUpdate\",\n    \"renameSheet\"\n  ];\n  var SEND_KEYS = [\"dailySends\", \"dailySendsMin\", \"gapRangeMinutes\", \"sendWindow\"];\n  var READ_ONLY = {\n"
  },
  {
    "name": "1.16.0 (apps-script/src/webapp.ts): case \"renameSheet\":",
    "from": "          return updateSender(request.payload);\n        case \"undoSenderUpdate\":\n          return undoSenderUpdate();\n        default:\n          return { ok: false, error: \"unknown_action\" };\n      }\n",
    "to": "          return updateSender(request.payload);\n        case \"undoSenderUpdate\":\n          return undoSenderUpdate();\n        case \"renameSheet\":\n          return renameSheet(request.payload);\n        default:\n          return { ok: false, error: \"unknown_action\" };\n      }\n"
  },
  {
    "name": "1.16.0 (apps-script/src/webapp.ts): undoVersion: getUndo()?.senderVersion ?? null,",
    "from": "      capFreesAt: capFrees === null ? null : new Date(capFrees).toISOString(),\n      googleLimitUntil: googleLimitUntil === null ? null : new Date(googleLimitUntil).toISOString(),\n      lastRunAt: lastRun === null ? null : new Date(lastRun).toISOString(),\n      undoVersion: getUndo()?.senderVersion ?? null\n    };\n  }\n  function updateSender(payload) {\n",
    "to": "      capFreesAt: capFrees === null ? null : new Date(capFrees).toISOString(),\n      googleLimitUntil: googleLimitUntil === null ? null : new Date(googleLimitUntil).toISOString(),\n      lastRunAt: lastRun === null ? null : new Date(lastRun).toISOString(),\n      undoVersion: getUndo()?.senderVersion ?? null,\n      ...sheetFields()\n    };\n  }\n  function updateSender(payload) {\n"
  },
  {
    "name": "1.16.0 (apps-script/src/webapp.ts): }",
    "from": "      undoVersion: getUndo()?.senderVersion ?? null,\n      ...sheetFields()\n    };\n  }\n  function updateSender(payload) {\n    if (!isRecord3(payload)) return { ok: false, error: \"invalid_bundle\" };\n",
    "to": "      undoVersion: getUndo()?.senderVersion ?? null,\n      ...sheetFields()\n    };\n  }\n  function sheetFields() {\n    try {\n      const ss = SpreadsheetApp.getActiveSpreadsheet();\n      return { sheetName: ss.getName(), sheetUrl: ss.getUrl() };\n    } catch {\n      return {};\n    }\n  }\n  function renameSheet(payload) {\n    const p = isRecord3(payload) ? payload : {};\n    const name = cleanSheetName(p.name);\n    if (name === null) return { ok: false, error: \"invalid_sheet_name\" };\n    const ss = SpreadsheetApp.getActiveSpreadsheet();\n    const current = ss.getName();\n    const renamed = (p.always === true || isUnrenamedCopy(current)) && current !== name;\n    if (renamed) ss.rename(name);\n    return { ok: true, data: { renamed, name: renamed ? name : current, url: ss.getUrl() } };\n  }\n  function updateSender(payload) {\n    if (!isRecord3(payload)) return { ok: false, error: \"invalid_bundle\" };\n"
  },
  {
    "name": "1.17.0 (apps-script/src/main.ts): strikerRetryDeploy: () => strikerRetryDeploy,",
    "from": "    strikerNewSecret: () => strikerNewSecret,\n    strikerPause: () => strikerPause,\n    strikerResume: () => strikerResume,\n    strikerSaveWebAppUrl: () => strikerSaveWebAppUrl,\n    strikerSetup: () => strikerSetup,\n    strikerShowStatus: () => strikerShowStatus,\n",
    "to": "    strikerNewSecret: () => strikerNewSecret,\n    strikerPause: () => strikerPause,\n    strikerResume: () => strikerResume,\n    strikerRetryDeploy: () => strikerRetryDeploy,\n    strikerSaveWebAppUrl: () => strikerSaveWebAppUrl,\n    strikerSetup: () => strikerSetup,\n    strikerShowStatus: () => strikerShowStatus,\n"
  },
  {
    "name": "1.17.0 (apps-script/src/logic/deploy.ts): var APPS_SCRIPT_API_SETTING_URL = \"https://script.google.com/home/usersettings\";",
    "from": "    if (status === 403 || status === 401) return \"blocked\";\n    return \"failed\";\n  }\n  var DEPLOY_HELP = {\n    not_enabled: \"The Google Apps Script API setting is off. Turn it on at script.google.com/home/usersettings, then run Striker → Set up again. Or deploy by hand below.\",\n    blocked: \"Google didn't allow Striker to deploy itself. Your organisation's Google admin may block this; use a personal Gmail account, or deploy by hand below.\",\n",
    "to": "    if (status === 403 || status === 401) return \"blocked\";\n    return \"failed\";\n  }\n  var APPS_SCRIPT_API_SETTING_URL = \"https://script.google.com/home/usersettings\";\n  var RETRY_HELP = {\n    not_enabled: \"The setting still looks off. Check it's On, wait a minute, then Try again.\",\n    blocked: \"Google didn't allow Striker to deploy itself. Use a personal Gmail account, or deploy by hand.\",\n    failed: \"That didn't work just now. Try again in a minute, or deploy by hand.\"\n  };\n  var DEPLOY_HELP = {\n    not_enabled: \"The Google Apps Script API setting is off. Turn it on at script.google.com/home/usersettings, then run Striker → Set up again. Or deploy by hand below.\",\n    blocked: \"Google didn't allow Striker to deploy itself. Your organisation's Google admin may block this; use a personal Gmail account, or deploy by hand below.\",\n"
  },
  {
    "name": "1.17.0 (apps-script/src/version.ts): var SENDER_VERSION = \"1.17.0\";",
    "from": "  }\n\n  // apps-script/src/version.ts\n  var SENDER_VERSION = \"1.16.0\";\n\n  // apps-script/src/webapp.ts\n  var ACTIONS = [\n",
    "to": "  }\n\n  // apps-script/src/version.ts\n  var SENDER_VERSION = \"1.17.0\";\n\n  // apps-script/src/webapp.ts\n  var ACTIONS = [\n"
  },
  {
    "name": "1.17.0 (apps-script/src/logic/setupDialog.ts): a.button{display:inline-block;text-decoration:none;color:#202124;padding:7px 14p",
    "from": "textarea{height:64px;resize:none}\n.row{display:flex;gap:8px;margin:8px 0}\n.hidden{display:none}\nsmall{color:#5f6368}\n`;\n  var SCRIPT = `\n",
    "to": "textarea{height:64px;resize:none}\n.row{display:flex;gap:8px;margin:8px 0}\n.hidden{display:none}\na.button{display:inline-block;text-decoration:none;color:#202124;padding:7px 14px;border-radius:6px;border:1px solid #dadce0}\nbutton.link{border:0;background:none;color:#1a73e8;padding:0;text-decoration:underline}\nsmall{color:#5f6368}\n`;\n  var SCRIPT = `\n"
  },
  {
    "name": "1.17.0 (apps-script/src/logic/setupDialog.ts): $(\"connect-status\").textContent = \"Done. Go back to Striker: it finishes setup b",
    "from": "        if (!done && reply && reply.ok) {\n          done = true;\n          $(\"connect-status\").className = \"ok\";\n          $(\"connect-status\").textContent = \"Sent. Go back to Striker and confirm. You can close this window.\";\n        } else miss();\n      });\n    } catch (e) { miss(); }\n",
    "to": "        if (!done && reply && reply.ok) {\n          done = true;\n          $(\"connect-status\").className = \"ok\";\n          $(\"connect-status\").textContent = \"Done. Go back to Striker: it finishes setup by itself. You can close this window.\";\n        } else miss();\n      });\n    } catch (e) { miss(); }\n"
  },
  {
    "name": "1.17.0 (apps-script/src/logic/setupDialog.ts): function byHand() {",
    "from": "    .withFailureHandler(function () { $(\"url-status\").className = \"err\"; $(\"url-status\").textContent = \"That didn't work. Try again.\"; })\n    .strikerSaveWebAppUrl(url);\n}\nif (DATA.code) codeView(DATA.code, DATA.deployed);\n`;\n  function setupDialogHtml(view2) {\n",
    "to": "    .withFailureHandler(function () { $(\"url-status\").className = \"err\"; $(\"url-status\").textContent = \"That didn't work. Try again.\"; })\n    .strikerSaveWebAppUrl(url);\n}\nfunction byHand() {\n  show(\"api-view\", false);\n  show(\"url-view\", true);\n}\nfunction retry() {\n  $(\"retry-status\").className = \"\";\n  $(\"retry-status\").textContent = \"Trying again…\";\n  google.script.run\n    .withSuccessHandler(function (r) {\n      if (r && r.code) codeView(r.code, true);\n      else { $(\"retry-status\").className = \"err\"; $(\"retry-status\").textContent = (r && r.error) || \"That didn't work. Try again in a minute.\"; }\n    })\n    .withFailureHandler(function () { $(\"retry-status\").className = \"err\"; $(\"retry-status\").textContent = \"That didn't work. Try again in a minute.\"; })\n    .strikerRetryDeploy();\n}\nif (DATA.code) codeView(DATA.code, DATA.deployed);\n`;\n  function setupDialogHtml(view2) {\n"
  },
  {
    "name": "1.17.0 (apps-script/src/logic/setupDialog.ts): else if (DATA.api) { show(\"url-view\", false); show(\"api-view\", true); }",
    "from": "    .strikerRetryDeploy();\n}\nif (DATA.code) codeView(DATA.code, DATA.deployed);\n`;\n  function setupDialogHtml(view2) {\n    const data = {\n",
    "to": "    .strikerRetryDeploy();\n}\nif (DATA.code) codeView(DATA.code, DATA.deployed);\nelse if (DATA.api) { show(\"url-view\", false); show(\"api-view\", true); }\n`;\n  function setupDialogHtml(view2) {\n    const data = {\n"
  },
  {
    "name": "1.17.0 (apps-script/src/logic/setupDialog.ts): deployed: view2.kind === \"code\" && view2.deployed,",
    "from": "      type: HANDOFF_TYPE,\n      sheet: view2.sheetName,\n      code: view2.kind === \"code\" ? view2.code : \"\",\n      deployed: view2.kind === \"code\" && view2.deployed\n    };\n    const problem = view2.kind === \"url\" && view2.problem ? DEPLOY_HELP[view2.problem] : \"\";\n    return `<!DOCTYPE html><html><head><base target=\"_top\"><style>${STYLE}</style></head><body>\n",
    "to": "      type: HANDOFF_TYPE,\n      sheet: view2.sheetName,\n      code: view2.kind === \"code\" ? view2.code : \"\",\n      deployed: view2.kind === \"code\" && view2.deployed,\n      api: view2.kind === \"url\" && view2.problem === \"not_enabled\"\n    };\n    const problem = view2.kind === \"url\" && view2.problem ? DEPLOY_HELP[view2.problem] : \"\";\n    return `<!DOCTYPE html><html><head><base target=\"_top\"><style>${STYLE}</style></head><body>\n"
  },
  {
    "name": "1.17.0 (apps-script/src/logic/setupDialog.ts): <p>Click Connect Striker. Striker then finishes setup by itself.</p>",
    "from": "    return `<!DOCTYPE html><html><head><base target=\"_top\"><style>${STYLE}</style></head><body>\n<div id=\"code-view\" class=\"hidden\">\n<h2 id=\"deployed\" class=\"ok\"></h2>\n<p>Connect it to the Striker extension. Striker asks you to confirm before it saves anything.</p>\n<div class=\"row\"><button class=\"primary\" onclick=\"connect()\">Connect Striker</button></div>\n<p id=\"connect-status\" role=\"status\"></p>\n<div id=\"copy-box\"><small>Or copy this connection code and paste it into Striker. It works like a password: don't share it.</small>\n",
    "to": "    return `<!DOCTYPE html><html><head><base target=\"_top\"><style>${STYLE}</style></head><body>\n<div id=\"code-view\" class=\"hidden\">\n<h2 id=\"deployed\" class=\"ok\"></h2>\n<p>Click Connect Striker. Striker then finishes setup by itself.</p>\n<div class=\"row\"><button class=\"primary\" onclick=\"connect()\">Connect Striker</button></div>\n<p id=\"connect-status\" role=\"status\"></p>\n<div id=\"copy-box\"><small>Or copy this connection code and paste it into Striker. It works like a password: don't share it.</small>\n"
  },
  {
    "name": "1.17.0 (apps-script/src/logic/setupDialog.ts): </div>",
    "from": "<div id=\"copy-box\"><small>Or copy this connection code and paste it into Striker. It works like a password: don't share it.</small>\n<textarea id=\"code\" readonly aria-label=\"Connection code\"></textarea>\n<div class=\"row\"><button onclick=\"copyCode()\">Copy the code</button><span id=\"copy-status\" role=\"status\"></span></div></div>\n</div>\n<div id=\"url-view\"${view2.kind === \"code\" ? ' class=\"hidden\"' : \"\"}>\n<h2>Deploy the sender by hand</h2>\n",
    "to": "<div id=\"copy-box\"><small>Or copy this connection code and paste it into Striker. It works like a password: don't share it.</small>\n<textarea id=\"code\" readonly aria-label=\"Connection code\"></textarea>\n<div class=\"row\"><button onclick=\"copyCode()\">Copy the code</button><span id=\"copy-status\" role=\"status\"></span></div></div>\n</div>\n<div id=\"api-view\" class=\"hidden\">\n<h2>One Google setting is off</h2>\n<p>Striker deploys itself through the Google Apps Script API. Switch it on once:</p>\n<ol>\n<li><a class=\"button\" href=\"${APPS_SCRIPT_API_SETTING_URL}\" target=\"_blank\" rel=\"noopener\">Open the setting</a></li>\n<li>Switch <b>Google Apps Script API</b> to On.</li>\n<li>Come back and click Try again. Google can take a minute to notice.</li>\n</ol>\n<div class=\"row\"><button class=\"primary\" onclick=\"retry()\">Try again</button></div>\n<p id=\"retry-status\" role=\"status\"></p>\n<p><small><button class=\"link\" onclick=\"byHand()\">Deploy by hand instead</button></small></p>\n</div>\n<div id=\"url-view\"${view2.kind === \"code\" ? ' class=\"hidden\"' : \"\"}>\n<h2>Deploy the sender by hand</h2>\n"
  },
  {
    "name": "1.17.0 (apps-script/src/main.ts): function strikerRetryDeploy() {",
    "from": "      lock.releaseLock();\n    }\n  }\n  function strikerNewSecret() {\n    const url = webAppUrlOrExplain();\n    if (url === null) return;\n",
    "to": "      lock.releaseLock();\n    }\n  }\n  function strikerRetryDeploy() {\n    const lock = LockService.getScriptLock();\n    lock.waitLock(3e4);\n    try {\n      if (getSecret()) return { error: \"Striker is already connected. To connect again, use Striker → Generate new secret.\" };\n      let url = (readSettings().WEBAPP_URL ?? \"\").trim();\n      if (url === \"\") {\n        const deployed = deployWebApp(`Striker sender ${SENDER_VERSION}`);\n        if (!deployed.ok) return { error: RETRY_HELP[deployed.problem] };\n        url = deployed.data.url;\n        writeSettings({ WEBAPP_URL: url });\n      } else if (webAppUrlProblem(url) !== null) {\n        return { error: \"The WEBAPP_URL in the Settings tab isn't a web app URL. Clear it, then run Striker → Set up again.\" };\n      }\n      wakeNow();\n      return { code: formatConnectionCode(url, generateSecret()) };\n    } finally {\n      lock.releaseLock();\n    }\n  }\n  function strikerNewSecret() {\n    const url = webAppUrlOrExplain();\n    if (url === null) return;\n"
  },
  {
    "name": "1.17.0 (apps-script/src/main.ts): function strikerRetryDeploy(e) { return Striker.strikerRetryDeploy(e); }",
    "from": "function strikerPause(e) { return Striker.strikerPause(e); }\nfunction strikerResume(e) { return Striker.strikerResume(e); }\nfunction strikerSaveWebAppUrl(e) { return Striker.strikerSaveWebAppUrl(e); }\n",
    "to": "function strikerPause(e) { return Striker.strikerPause(e); }\nfunction strikerResume(e) { return Striker.strikerResume(e); }\nfunction strikerSaveWebAppUrl(e) { return Striker.strikerSaveWebAppUrl(e); }\nfunction strikerRetryDeploy(e) { return Striker.strikerRetryDeploy(e); }\n"
  },
  {
    "name": "1.18.0 (shared/limits.ts): var DEFAULT_FALLBACK_TIME_ZONE = \"America/New_York\";",
    "from": "  var DEFAULT_WINDOW_END = \"17:00\";\n  var WEEKEND_NOTE_WINDOW = { days: [0, 6], start: \"10:00\", end: \"16:00\" };\n  var WEEKEND_NOTE = \"weekend\";\n  var DEFAULT_SEND_WINDOW = {\n    days: DEFAULT_SEND_DAYS,\n    start: DEFAULT_WINDOW_START,\n",
    "to": "  var DEFAULT_WINDOW_END = \"17:00\";\n  var WEEKEND_NOTE_WINDOW = { days: [0, 6], start: \"10:00\", end: \"16:00\" };\n  var WEEKEND_NOTE = \"weekend\";\n  var DEFAULT_FALLBACK_TIME_ZONE = \"America/New_York\";\n  var DEFAULT_SEND_WINDOW = {\n    days: DEFAULT_SEND_DAYS,\n    start: DEFAULT_WINDOW_START,\n"
  },
  {
    "name": "1.18.0 (apps-script/src/logic/settings.ts): [\"DEV_MODE\", \"TRUE\", \"While TRUE, only DEV_ALLOWLIST addresses receive mail. Set",
    "from": "  // apps-script/src/logic/settings.ts\n  var DEFAULT_SETTINGS_ROWS = [\n    [\"WEBAPP_URL\", \"\", \"Paste your web app URL here after deploying: Deploy → Manage deployments → Web app URL (ends in /exec).\"],\n    [\"DEV_MODE\", \"TRUE\", \"While TRUE, only DEV_ALLOWLIST addresses receive mail. Set to FALSE by hand to send for real.\"],\n    [\"DEV_ALLOWLIST\", \"\", \"Addresses you own, separated by commas.\"],\n    [\"DAILY_SENDS\", String(DEFAULT_DAILY_SENDS), `Most emails per day. Maximum ${MAX_DAILY_SENDS}.`],\n    [\"DAILY_SENDS_MIN\", String(DEFAULT_DAILY_SENDS), \"Fewest emails per day. Each day a random total between this and DAILY_SENDS is picked; the same number = a fixed total.\"],\n",
    "to": "  // apps-script/src/logic/settings.ts\n  var DEFAULT_SETTINGS_ROWS = [\n    [\"WEBAPP_URL\", \"\", \"Paste your web app URL here after deploying: Deploy → Manage deployments → Web app URL (ends in /exec).\"],\n    [\"DEV_MODE\", \"TRUE\", \"While TRUE, only DEV_ALLOWLIST addresses receive mail. Set to FALSE (here, or with the Test mode switch in Striker → Settings) to send for real.\"],\n    [\"DEV_ALLOWLIST\", \"\", \"Addresses you own, separated by commas.\"],\n    [\"DAILY_SENDS\", String(DEFAULT_DAILY_SENDS), `Most emails per day. Maximum ${MAX_DAILY_SENDS}.`],\n    [\"DAILY_SENDS_MIN\", String(DEFAULT_DAILY_SENDS), \"Fewest emails per day. Each day a random total between this and DAILY_SENDS is picked; the same number = a fixed total.\"],\n"
  },
  {
    "name": "1.18.0 (apps-script/src/logic/settings.ts): [\"FALLBACK_TZ\", DEFAULT_FALLBACK_TIME_ZONE, \"Time zone for contacts whose locati",
    "from": "    [\"WINDOW_DAYS\", DEFAULT_SEND_DAYS.join(\",\"), \"Days to send (1 = Monday ... 5 = Friday). Weekdays only.\"],\n    [\"WINDOW_START\", DEFAULT_WINDOW_START, `Earliest send time, HH:MM. Not before ${DEFAULT_WINDOW_START}.`],\n    [\"WINDOW_END\", DEFAULT_WINDOW_END, `Sending stops at this time, HH:MM. Not after ${DEFAULT_WINDOW_END}.`],\n    [\"FALLBACK_TZ\", \"\", \"Time zone when the recipient's is unknown, e.g. Europe/London. Blank = this Sheet's time zone.\"],\n    [\"ALERT_EMAIL\", \"TRUE\", \"TRUE: email you (only you) when the sender pauses itself; at most one per pause, counts toward the daily limit.\"]\n  ];\n  function isAlertEmailOn(value) {\n",
    "to": "    [\"WINDOW_DAYS\", DEFAULT_SEND_DAYS.join(\",\"), \"Days to send (1 = Monday ... 5 = Friday). Weekdays only.\"],\n    [\"WINDOW_START\", DEFAULT_WINDOW_START, `Earliest send time, HH:MM. Not before ${DEFAULT_WINDOW_START}.`],\n    [\"WINDOW_END\", DEFAULT_WINDOW_END, `Sending stops at this time, HH:MM. Not after ${DEFAULT_WINDOW_END}.`],\n    [\"FALLBACK_TZ\", DEFAULT_FALLBACK_TIME_ZONE, \"Time zone for contacts whose location is unknown, e.g. America/New_York. Blank = this Sheet's time zone.\"],\n    [\"ALERT_EMAIL\", \"TRUE\", \"TRUE: email you (only you) when the sender pauses itself; at most one per pause, counts toward the daily limit.\"]\n  ];\n  function isAlertEmailOn(value) {\n"
  },
  {
    "name": "1.18.0 (apps-script/src/version.ts): var SENDER_VERSION = \"1.18.0\";",
    "from": "  }\n\n  // apps-script/src/version.ts\n  var SENDER_VERSION = \"1.17.0\";\n\n  // apps-script/src/webapp.ts\n  var ACTIONS = [\n",
    "to": "  }\n\n  // apps-script/src/version.ts\n  var SENDER_VERSION = \"1.18.0\";\n\n  // apps-script/src/webapp.ts\n  var ACTIONS = [\n"
  },
  {
    "name": "1.18.0 (apps-script/src/webapp.ts): \"renameSheet\",",
    "from": "    \"undoSendNow\",\n    \"updateSender\",\n    \"undoSenderUpdate\",\n    \"renameSheet\"\n  ];\n  var SEND_KEYS = [\"dailySends\", \"dailySendsMin\", \"gapRangeMinutes\", \"sendWindow\"];\n  var READ_ONLY = {\n",
    "to": "    \"undoSendNow\",\n    \"updateSender\",\n    \"undoSenderUpdate\",\n    \"renameSheet\",\n    \"setTestMode\"\n  ];\n  var SEND_KEYS = [\"dailySends\", \"dailySendsMin\", \"gapRangeMinutes\", \"sendWindow\"];\n  var READ_ONLY = {\n"
  },
  {
    "name": "1.18.0 (apps-script/src/webapp.ts): case \"setTestMode\":",
    "from": "          return undoSenderUpdate();\n        case \"renameSheet\":\n          return renameSheet(request.payload);\n        default:\n          return { ok: false, error: \"unknown_action\" };\n      }\n",
    "to": "          return undoSenderUpdate();\n        case \"renameSheet\":\n          return renameSheet(request.payload);\n        case \"setTestMode\":\n          return setTestMode(request.payload);\n        default:\n          return { ok: false, error: \"unknown_action\" };\n      }\n"
  },
  {
    "name": "1.18.0 (apps-script/src/webapp.ts): }",
    "from": "    } catch {\n      return {};\n    }\n  }\n  function renameSheet(payload) {\n    const p = isRecord3(payload) ? payload : {};\n",
    "to": "    } catch {\n      return {};\n    }\n  }\n  function setTestMode(payload) {\n    const on = isRecord3(payload) ? payload.on : void 0;\n    if (typeof on !== \"boolean\") return { ok: false, error: \"invalid_test_mode\" };\n    writeSettings({ DEV_MODE: on ? \"TRUE\" : \"FALSE\" });\n    return { ok: true, data: { devMode: parseSettings(readSettings()).devMode } };\n  }\n  function renameSheet(payload) {\n    const p = isRecord3(payload) ? payload : {};\n"
  }
];
