/**
 * M11: the Set up dialog (HtmlService). Two views:
 * - "code": the sender is deployed; "Connect Striker" hands the code to the
 *   extension (externally_connectable), with the code to copy as the fallback;
 * - "url": path B, deploy by hand and paste the /exec URL; saving it turns
 *   the view into "code". 1.17.0: when the cause is the Apps Script API
 *   setting, it first offers "Open the setting" and "Try again" (path A
 *   again, strikerRetryDeploy); deploying by hand stays one click away.
 * Pure: returns the page as a string. Data goes in as JSON, never as markup.
 */
import { EXTENSION_IDS, HANDOFF_TYPE } from "../../../shared/setupHandoff";
import { APPS_SCRIPT_API_SETTING_URL, DEPLOY_HELP, type DeployProblem } from "./deploy";

export type SetupDialog =
  | { kind: "code"; code: string; sheetName: string; deployed: boolean }
  | { kind: "url"; sheetName: string; problem: DeployProblem | null };

/** JSON safe inside <script>: no "</script>", no HTML comments. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

const STYLE = `
body{font:14px/1.45 Arial,sans-serif;color:#202124;margin:0;padding:4px 2px}
h2{font-size:16px;margin:0 0 8px}
p{margin:0 0 10px}
ol{margin:0 0 10px;padding-left:20px}
li{margin-bottom:3px}
.ok{color:#137333}.err{color:#b3261e}
button{font:inherit;padding:7px 14px;border-radius:6px;border:1px solid #dadce0;background:#fff;cursor:pointer}
button.primary{background:#1a73e8;border-color:#1a73e8;color:#fff}
input,textarea{font:12px monospace;width:100%;box-sizing:border-box;padding:6px;border:1px solid #dadce0;border-radius:6px}
textarea{height:64px;resize:none}
.row{display:flex;gap:8px;margin:8px 0}
.hidden{display:none}
a.button{display:inline-block;text-decoration:none;color:#202124;padding:7px 14px;border-radius:6px;border:1px solid #dadce0}
button.link{border:0;background:none;color:#1a73e8;padding:0;text-decoration:underline}
small{color:#5f6368}
`;

const SCRIPT = `
var $ = function (id) { return document.getElementById(id); };
function show(id, on) { $(id).classList.toggle("hidden", !on); }
function codeView(code, deployed) {
  DATA.code = code;
  $("code").value = code;
  $("deployed").textContent = deployed ? "Your sender is deployed and ready." : "Your sender is ready.";
  show("url-view", false);
  show("code-view", true);
}
function fallback(text) {
  $("connect-status").className = "err";
  $("connect-status").textContent = text;
  show("copy-box", true);
}
function connect() {
  var ids = DATA.ids, left = ids.length, done = false;
  var rt = window.chrome && window.chrome.runtime;
  if (!rt || !rt.sendMessage) return fallback("Couldn't reach the Striker extension from here. Copy the code below and paste it into Striker.");
  $("connect-status").className = "";
  $("connect-status").textContent = "Connecting…";
  var miss = function () { if (--left === 0 && !done) fallback("The Striker extension didn't answer. Copy the code below and paste it into Striker."); };
  ids.forEach(function (id) {
    try {
      rt.sendMessage(id, { type: DATA.type, code: DATA.code, sheetName: DATA.sheet }, function (reply) {
        void (rt.lastError);
        if (!done && reply && reply.ok) {
          done = true;
          $("connect-status").className = "ok";
          $("connect-status").textContent = "Done. Go back to Striker: it finishes setup by itself. You can close this window.";
        } else miss();
      });
    } catch (e) { miss(); }
  });
}
function copyCode() {
  var box = $("code");
  box.select();
  var ok = false;
  try { ok = document.execCommand("copy"); } catch (e) {}
  $("copy-status").textContent = ok ? "Copied." : "Select the code and press Ctrl+C (⌘C on a Mac).";
}
function saveUrl() {
  var url = $("url").value.trim();
  $("url-status").className = "";
  $("url-status").textContent = "Checking…";
  google.script.run
    .withSuccessHandler(function (r) {
      if (r && r.code) codeView(r.code, false);
      else { $("url-status").className = "err"; $("url-status").textContent = (r && r.error) || "That didn't work. Try again."; }
    })
    .withFailureHandler(function () { $("url-status").className = "err"; $("url-status").textContent = "That didn't work. Try again."; })
    .strikerSaveWebAppUrl(url);
}
function byHand() {
  show("api-view", false);
  show("url-view", true);
}
function retry() {
  $("retry-status").className = "";
  $("retry-status").textContent = "Trying again…";
  google.script.run
    .withSuccessHandler(function (r) {
      if (r && r.code) codeView(r.code, true);
      else { $("retry-status").className = "err"; $("retry-status").textContent = (r && r.error) || "That didn't work. Try again in a minute."; }
    })
    .withFailureHandler(function () { $("retry-status").className = "err"; $("retry-status").textContent = "That didn't work. Try again in a minute."; })
    .strikerRetryDeploy();
}
if (DATA.code) codeView(DATA.code, DATA.deployed);
else if (DATA.api) { show("url-view", false); show("api-view", true); }
`;

export function setupDialogHtml(view: SetupDialog): string {
  const data = {
    ids: EXTENSION_IDS,
    type: HANDOFF_TYPE,
    sheet: view.sheetName,
    code: view.kind === "code" ? view.code : "",
    deployed: view.kind === "code" && view.deployed,
    api: view.kind === "url" && view.problem === "not_enabled",
  };
  const problem = view.kind === "url" && view.problem ? DEPLOY_HELP[view.problem] : "";
  return `<!DOCTYPE html><html><head><base target="_top"><style>${STYLE}</style></head><body>
<div id="code-view" class="hidden">
<h2 id="deployed" class="ok"></h2>
<p>Click Connect Striker. Striker then finishes setup by itself.</p>
<div class="row"><button class="primary" onclick="connect()">Connect Striker</button></div>
<p id="connect-status" role="status"></p>
<div id="copy-box"><small>Or copy this connection code and paste it into Striker. It works like a password: don't share it.</small>
<textarea id="code" readonly aria-label="Connection code"></textarea>
<div class="row"><button onclick="copyCode()">Copy the code</button><span id="copy-status" role="status"></span></div></div>
</div>
<div id="api-view" class="hidden">
<h2>One Google setting is off</h2>
<p>Striker deploys itself through the Google Apps Script API. Switch it on once:</p>
<ol>
<li><a class="button" href="${APPS_SCRIPT_API_SETTING_URL}" target="_blank" rel="noopener">Open the setting</a></li>
<li>Switch <b>Google Apps Script API</b> to On.</li>
<li>Come back and click Try again. Google can take a minute to notice.</li>
</ol>
<div class="row"><button class="primary" onclick="retry()">Try again</button></div>
<p id="retry-status" role="status"></p>
<p><small><button class="link" onclick="byHand()">Deploy by hand instead</button></small></p>
</div>
<div id="url-view"${view.kind === "code" ? ' class="hidden"' : ""}>
<h2>Deploy the sender by hand</h2>
${problem ? `<p class="err" id="problem"></p>` : ""}
<ol>
<li>Extensions → Apps Script.</li>
<li>Deploy → New deployment. Click the gear ⚙ next to "Select type" and choose <b>Web app</b>.</li>
<li>Execute as: <b>Me</b>. Who has access: <b>Anyone</b>.</li>
<li>Deploy. Allow access if Google asks, then copy the <b>Web app URL</b> (it ends in /exec).</li>
</ol>
<input id="url" placeholder="https://script.google.com/macros/s/…/exec" aria-label="Web app URL">
<div class="row"><button class="primary" onclick="saveUrl()">Save and connect</button></div>
<p id="url-status" role="status"></p>
</div>
<script>var DATA = ${scriptJson(data)};
var PROBLEM = ${scriptJson(problem)};
if (PROBLEM && document.getElementById("problem")) document.getElementById("problem").textContent = PROBLEM;
${SCRIPT}</script>
</body></html>`;
}

/** The connection code inside a dialog page (tests and the harness read it back). */
export function codeInDialog(html: string): string | null {
  const m = /var DATA = (\{.*?\});\n/.exec(html);
  if (!m) return null;
  const code = (JSON.parse(m[1]!) as { code?: string }).code;
  return code ? code : null;
}
