/**
 * The rebuilt Apps Script bundle must behave exactly like the deployed one
 * (reference/Code.js) except for the intended fixes in INTENDED_FIXES.
 *
 * The comparison target is the reference with exactly those fixes applied
 * (each a find/replace that must match once). Both bundles run in identical
 * fake Apps Script runtimes and are driven through the same steps; every
 * return value and the full state (sheets, properties, sent mail, UI,
 * triggers, logs, Gmail queries) must match after every step. Any other
 * difference fails. Tests for intended fixes also run the unpatched
 * reference (REFERENCE_RAW) to show each fix changes behaviour where intended.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { parseConnectionCode } from "@/shared/connection";
import { DEFAULT_OPT_OUT_LINE, LEGACY_OPT_OUT_LINES, OPT_OUT_OFF } from "@/shared/optout";

/** Bodies use the 1.5.0 line: still accepted, as are later lines. */
const OPT_OUT_LINE = LEGACY_OPT_OUT_LINES[0]!;
import { buildGas } from "@/scripts/build-gas.mjs";
import { GasRuntime, type SendBehaviour, TEST_WEBAPP_URL, prng } from "./harness";
import { codeInDialog, setupDialogHtml } from "@/apps-script/src/logic/setupDialog";
import { EXTENSION_IDS, bundleDigestInput } from "@/shared/setupHandoff";
import { INTENDED_FIXES } from "./intended-fixes";

const REFERENCE_RAW = readFileSync(resolve(__dirname, "../../reference/Code.js"), "utf8");

// Intended differences from the deployed bundle (sender 1.13.0); see intended-fixes.ts.

function applyFixes(code: string): string {
  return INTENDED_FIXES.reduce((out, fix) => {
    const count = out.split(fix.from).length - 1;
    if (count !== 1) throw new Error(`fix "${fix.name}" matched ${count} times in reference/Code.js`);
    return out.replace(fix.from, () => fix.to);
  }, code);
}

/** reference/Code.js + INTENDED_FIXES: what the rebuilt bundle must equal. */
const REFERENCE = applyFixes(REFERENCE_RAW);
let rebuilt = "";

beforeAll(async () => {
  rebuilt = await buildGas();
});

const MIN = 60_000;
const HOUR = 60 * MIN;
/** Monday 16 Nov 2026, 08:00 in New York (13:00 UTC). */
const MONDAY_8AM_NY = Date.UTC(2026, 10, 16, 13, 0);

interface TraceEntry {
  label: string;
  result: unknown;
  state: string;
}

type Recorder = (label: string, fn: () => unknown) => void;
type Scenario = (rt: GasRuntime, step: Recorder) => void;

function fingerprint(rt: GasRuntime): string {
  return createHash("sha256").update(JSON.stringify(rt.snapshot())).digest("hex");
}

function run(code: string, scenario: Scenario, seed = 1) {
  const rt = new GasRuntime(code, { startMs: MONDAY_8AM_NY, seed });
  const trace: TraceEntry[] = [];
  scenario(rt, (label, fn) => {
    const result = fn();
    trace.push({ label, result, state: fingerprint(rt) });
  });
  return { rt, trace, final: rt.snapshot() };
}

function expectEquivalent(scenario: Scenario, seed = 1) {
  const ref = run(REFERENCE, scenario, seed);
  const now = run(rebuilt, scenario, seed);
  expect(now.trace.length).toBe(ref.trace.length);
  for (let i = 0; i < ref.trace.length; i++) {
    if (JSON.stringify(now.trace[i]) !== JSON.stringify(ref.trace[i])) {
      // Show the first divergence with full detail.
      expect({ step: i, ...now.trace[i] }).toEqual({ step: i, ...ref.trace[i] });
    }
  }
  expect(now.final).toEqual(ref.final);
  return ref;
}

function body(name: string, extra = ""): string {
  return `Hi ${name},\n\nI enjoyed your team's engineering post.${extra}\n\n${OPT_OUT_LINE}\n\nBest,\nSam`;
}

function item(id: string, to: string, over: Record<string, unknown> = {}) {
  return { id, campaignId: "c1", to, subject: `Hello from Sam (${id})`, body: body(id), ...over };
}

function secretOf(rt: GasRuntime): string {
  return rt.props.get("SECRET") ?? "";
}

function api(rt: GasRuntime, action: string, payload?: unknown) {
  return rt.doPost({ secret: secretOf(rt), action, payload });
}

function ticks(rt: GasRuntime, step: Recorder, minutes: number, label = "tick") {
  for (let i = 0; i < minutes; i++) {
    rt.now += MIN;
    step(`${label} ${new Date(rt.now).toISOString()}`, () => rt.call("strikerTick"));
  }
}

/** Hand-written walk through every branch, roughly in the order a user meets them. */
const scripted: Scenario = (rt, step) => {
  step("exports", () => rt.eval("Object.keys(Striker).sort()"));
  step("limits", () => rt.eval("Striker.limits"));
  step("tick before setup", () => rt.call("strikerTick"));
  step("onOpen", () => rt.call("onOpen"));
  step("doPost with no event", () => rt.call("doPost"));
  step("unauthorized before a secret exists", () => rt.doPost({ secret: "", action: "getStatus" }));
  // M3 §2.4: no secret until WEBAPP_URL holds a valid /exec URL.
  step("setup without WEBAPP_URL", () => rt.call("strikerSetup"));
  step("new secret without WEBAPP_URL", () => rt.call("strikerNewSecret"));
  step("show status without WEBAPP_URL", () => rt.call("strikerShowStatus"));
  for (const [label, url] of [
    ["/dev URL", TEST_WEBAPP_URL.replace(/\/exec$/, "/dev")],
    ["other host", "https://example.com/macros/s/AKfycbTestDeployment0123456789abcdef/exec"],
    ["query string", `${TEST_WEBAPP_URL}?x=1`],
  ] as const) {
    step(`paste ${label}`, () => rt.setSetting("WEBAPP_URL", url));
    step(`setup with ${label}`, () => rt.call("strikerSetup"));
  }
  step("paste web app URL", () => rt.setSetting("WEBAPP_URL", ` ${TEST_WEBAPP_URL} `));
  step("setup", () => rt.call("strikerSetup"));
  step("setup again keeps secret", () => rt.call("strikerSetup"));

  // Authentication and request validation.
  step("invalid json", () => rt.doPost("{nope"));
  step("json array", () => rt.doPost("[]"));
  step("missing secret", () => rt.doPost({ action: "getStatus" }));
  step("wrong secret", () => rt.doPost({ secret: "0".repeat(64), action: "getStatus" }));
  step("secret prefix", () => rt.doPost({ secret: secretOf(rt).slice(0, 63), action: "getStatus" }));
  step("secret plus suffix", () => rt.doPost({ secret: `${secretOf(rt)}0`, action: "getStatus" }));
  step("secret as number", () => rt.doPost({ secret: 42, action: "getStatus" }));
  step("unknown action", () => api(rt, "deleteEverything"));
  step("getStatus", () => api(rt, "getStatus"));

  // M3 §2.2 pushSettings: clamped, pushable keys only, read back.
  step("pushSettings: no payload", () => api(rt, "pushSettings"));
  step("pushSettings: array", () => api(rt, "pushSettings", []));
  step("pushSettings: out of range plus DEV_MODE", () =>
    api(rt, "pushSettings", {
      dailySends: 500,
      gapRangeMinutes: [1, 2],
      sendWindow: { days: [0, 6, 3, 1], start: "06:00", end: "22:00", fallbackTimeZone: "bogus" },
      DEV_MODE: "FALSE",
      DEV_ALLOWLIST: "victim@x.com",
      WEBAPP_URL: "https://evil.example/exec",
    }),
  );
  step("pushSettings: back to defaults", () =>
    api(rt, "pushSettings", {
      dailySends: 40,
      gapRangeMinutes: [5, 6],
      sendWindow: { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00", fallbackTimeZone: null },
    }),
  );

  // M3 §2.3 sendTestEmail: before the window (08:00 NY), DEV_MODE on, owner not allowlisted.
  step("test email outside the window", () => api(rt, "sendTestEmail", { to: "victim@x.com", subject: "ignored" }));
  step("test email fails in Gmail", () => {
    rt.sendBehaviours.push({ kind: "throw", message: "Service unavailable" });
    return api(rt, "sendTestEmail");
  });
  step("third test email", () => api(rt, "sendTestEmail"));
  step("fourth test email refused", () => api(rt, "sendTestEmail"));
  step("status after test emails", () => api(rt, "getStatus"));

  // addToQueue validation.
  for (const [label, payload] of [
    ["payload missing", undefined],
    ["payload array", []],
    ["bad batch id", { batchId: "", approvedAt: "2026-11-16T12:00:00Z", items: [item("a", "a@x.com")] }],
    ["not approved", { batchId: "b0", approvedAt: "yesterday-ish", items: [item("a", "a@x.com")] }],
    ["no items", { batchId: "b0", approvedAt: "2026-11-16T12:00:00Z", items: [] }],
    ["too many items", { batchId: "b0", approvedAt: "2026-11-16T12:00:00Z", items: Array.from({ length: 201 }, (_, i) => item(`t${i}`, `t${i}@x.com`)) }],
  ] as const) {
    step(`addToQueue: ${label}`, () => api(rt, "addToQueue", payload));
  }

  step("exclude a domain before queueing", () => api(rt, "addExclusion", { value: " @Blocked.example " }));
  step("exclude same domain again", () => api(rt, "addExclusion", { value: "@blocked.example" }));
  step("invalid exclusion", () => api(rt, "addExclusion", { value: "not an address" }));
  step("exclusion without payload", () => api(rt, "addExclusion"));

  const approvedAt = new Date(rt.now - HOUR).toISOString();
  step("addToQueue: mixed batch", () =>
    api(rt, "addToQueue", {
      batchId: " b1 ",
      approvedAt,
      items: [
        item("ana", "Ana@Acme.example", { recipientTimeZone: "Europe/London" }),
        item("ben", "ben@acme.example"),
        item("cat", "cat@beta.example", { recipientTimeZone: "Asia/Tokyo" }),
        item("dan", "dan@beta.example", { recipientTimeZone: "Not/AZone" }),
        item("eve", "eve@blocked.example"),
        item("ana", "dup@acme.example"),
        item("fay", "fay@gamma.example", { campaignId: "c2" }),
        item("gus", "gus@gamma.example", { campaignId: "c2" }),
        item("hal", "hal@delta.example"),
        item("ivy", "ivy@delta.example"),
        item("jon", "jon@epsilon.example"),
        item("kim", "kim@epsilon.example"),
        item("lee", "lee@zeta.example"),
        item("max", "max@zeta.example"),
        "not an object",
        { id: "x\ny", campaignId: "c1" },
        item("bad-campaign", "a@x.com", { campaignId: "" }),
        item("bad-to", "not-an-email"),
        item("bad-subject", "a@x.com", { subject: "two\nlines" }),
        item("empty-subject", "a@x.com", { subject: "  " }),
        item("long-subject", "a@x.com", { subject: "s".repeat(201) }),
        item("empty-body", "a@x.com", { body: " \n " }),
        item("long-body", "a@x.com", { body: body("x", "y".repeat(20_000)) }),
        item("err-subject", "a@x.com", { subject: "#REF!" }),
        item("unsafe-subject", "a@x.com", { subject: "=HYPERLINK(1)" }),
        item("unsafe-body", "a@x.com", { body: body("x", "\n@everyone") }),
        item("dash-body", "a@x.com", { body: `- hi\n${OPT_OUT_LINE}` }),
        item("no-optout", "a@x.com", { body: "Hi,\nNo opt out here." }),
        item("formula-ish-ok", "plus@x.com", { body: `Hi,\n- bullet one\n\t- nested\n${OPT_OUT_LINE}` }),
      ],
    }),
  );
  step("addToQueue: same ids again are duplicates", () =>
    api(rt, "addToQueue", { batchId: "b1", approvedAt, items: [item("ana", "ana@acme.example"), item("ben", "ben@acme.example")] }),
  );

  // DEV_MODE is on by default: nobody is on the allowlist yet.
  step("allowlist ana and ben", () => rt.setSetting("DEV_ALLOWLIST", "ana@acme.example, BEN@acme.example;junk"));
  ticks(rt, step, 30, "before window"); // 08:01–08:30 New York
  rt.now = Date.UTC(2026, 10, 16, 14, 0) - MIN; // 08:59 NY, 14:00 London
  ticks(rt, step, 20, "window opens");
  step("status mid-morning", () => api(rt, "getStatus"));
  step("show status", () => rt.call("strikerShowStatus"));

  // Real sending.
  step("dev mode off", () => rt.setSetting("DEV_MODE", " false "));
  step("daily cap 6.9 floors to 6", () => rt.setSetting("DAILY_SENDS", "6.9"));
  step("gap 7–9 minutes", () => {
    rt.setSetting("GAP_MIN", "9");
    rt.setSetting("GAP_MAX", "7");
  });
  step("re-add skipped rows under new ids", () =>
    api(rt, "addToQueue", {
      batchId: "b2",
      approvedAt: new Date(rt.now).toISOString(),
      items: ["ana2", "ben2", "cat2", "dan2", "hal2", "ivy2"].map((id) => item(id, `${id}@retry.example`)),
    }),
  );
  ticks(rt, step, 90, "sending");

  // Pause and resume restart the gap.
  step("pause", () => api(rt, "pause"));
  ticks(rt, step, 15, "paused");
  step("show status paused", () => rt.call("strikerShowStatus"));
  step("resume", () => api(rt, "resume"));
  ticks(rt, step, 15, "resumed");

  // Next day: errors of every class.
  rt.now = Date.UTC(2026, 10, 17, 14, 0);
  step("cap back to 40, gap 5–5", () => {
    rt.setSetting("DAILY_SENDS", "400");
    rt.setSetting("GAP_MIN", "1");
    rt.setSetting("GAP_MAX", "");
  });
  step("queue error batch", () =>
    api(rt, "addToQueue", {
      batchId: "b3",
      approvedAt: new Date(rt.now).toISOString(),
      items: ["tmp", "inv", "unk", "quo", "aut", "lost", "ok1", "ok2"].map((id) => item(id, `${id}@errors.example`, { campaignId: "c3" })),
    }),
  );
  const behaviours: SendBehaviour[] = [
    { kind: "throw", message: "Service unavailable: try again later" },
    { kind: "throw", message: "Backend Error" },
    { kind: "throw", message: "Request timed out" },
    { kind: "throw", message: "Invalid email: inv@errors.example" },
    { kind: "throw", message: "Something odd happened" },
    { kind: "throw", message: "Service invoked too many times for one day: email." },
  ];
  rt.sendBehaviours.push(...behaviours);
  ticks(rt, step, 40, "errors");
  step("show status quota", () => rt.call("strikerShowStatus"));
  // 1.10.0: Google's quota holds sending for an hour without pausing; resume is a no-op then.
  rt.now += HOUR;
  step("resume after quota", () => api(rt, "resume"));
  rt.sendBehaviours.push({ kind: "throw", message: "Authorization is required to perform that action." });
  ticks(rt, step, 12, "auth");
  step("show status auth", () => rt.call("strikerShowStatus"));
  step("resume after auth", () => api(rt, "resume"));
  rt.sendBehaviours.push({ kind: "deliverThenThrow", message: "Service unavailable" });
  ticks(rt, step, 20, "delivered but threw");

  // Interrupted executions: rows left in "sending".
  step("queue stuck rows", () =>
    api(rt, "addToQueue", {
      batchId: "b4",
      approvedAt: new Date(rt.now).toISOString(),
      items: [item("stuck-sent", "s1@stuck.example"), item("stuck-lost", "s2@stuck.example"), item("stuck-fresh", "s3@stuck.example"), item("stuck-nodate", "s4@stuck.example")],
    }),
  );
  step("simulate interrupted sends", () => {
    const rows = rt.queueRows();
    const idx = (id: string) => rows.findIndex((r) => r.id === id);
    for (const id of ["stuck-sent", "stuck-lost"]) {
      rt.setQueueCell(idx(id), "status", "sending");
      rt.setQueueCell(idx(id), "updatedAt", new Date(rt.now - 11 * MIN).toISOString());
    }
    rt.setQueueCell(idx("stuck-fresh"), "status", "sending");
    rt.setQueueCell(idx("stuck-fresh"), "updatedAt", new Date(rt.now - 2 * MIN).toISOString());
    rt.setQueueCell(idx("stuck-nodate"), "status", "sending");
    rt.setQueueCell(idx("stuck-nodate"), "updatedAt", "garbage");
    const row = rows[idx("stuck-sent")]!;
    rt.addSent(row.to, row.subject, rt.now - 10 * MIN);
  });
  ticks(rt, step, 12, "recover");

  // Hand edits in the Sheet.
  step("queue edit batch", () =>
    api(rt, "addToQueue", {
      batchId: "b5",
      approvedAt: new Date(rt.now).toISOString(),
      items: [item("edited", "e1@edit.example"), item("ref", "e2@edit.example"), item("nohash", "e3@edit.example"), item("weird", "e4@edit.example")],
    }),
  );
  step("edit cells", () => {
    const rows = rt.queueRows();
    const idx = (id: string) => rows.findIndex((r) => r.id === id);
    rt.setQueueCell(idx("edited"), "body", rows[idx("edited")]!.body.replace("enjoyed", "loved"));
    rt.setQueueCell(idx("ref"), "subject", "#REF!");
    rt.setQueueCell(idx("nohash"), "contentHash", "");
    rt.setQueueCell(idx("weird"), "status", "Queued"); // not a known status
  });
  ticks(rt, step, 20, "edits");

  // Cancel and exclusions.
  step("queue cancel batch", () =>
    api(rt, "addToQueue", {
      batchId: "b6",
      approvedAt: new Date(rt.now).toISOString(),
      items: [
        item("k1", "k1@cancel.example", { campaignId: "keep" }),
        item("k2", "k2@cancel.example", { campaignId: "drop" }),
        item("k3", "k3@cancel.example", { campaignId: "drop" }),
        item("k4", "k4@other.example", { campaignId: "keep" }),
        item("k5", "k5@other.example", { campaignId: "keep" }),
      ],
    }),
  );
  ticks(rt, step, 1, "schedule one");
  step("cancel one campaign", () => api(rt, "cancel", { campaignId: "drop" }));
  step("cancel unknown campaign", () => api(rt, "cancel", { campaignId: "nope" }));
  step("exclude an address", () => api(rt, "addExclusion", { value: "K4@Other.example" }));
  step("exclude by hand in the sheet", () => {
    const s = rt.sheet("Exclusions")!;
    s.data.push(["@other.example", "", "manual"], ["", "", ""], ["garbage", "", ""]);
  });
  ticks(rt, step, 2, "after exclusions");
  // M2.1: a missing, blank or non-string campaignId is rejected (it used to cancel everything).
  for (const [label, payload] of [
    ["missing payload", undefined],
    ["no campaignId", {}],
    ["numeric", { campaignId: 7 }],
    ["blank", { campaignId: "  " }],
  ] as const) {
    step(`cancel rejected: ${label}`, () => api(rt, "cancel", payload));
  }
  step("cancel the remaining campaign", () => api(rt, "cancel", { campaignId: "keep" }));

  // Bounces: 3 of the last 20 sent recipients.
  step("queue bounce batch", () =>
    api(rt, "addToQueue", {
      batchId: "b7",
      approvedAt: new Date(rt.now).toISOString(),
      items: ["b1", "b2", "b3", "b4", "b5", "b6"].map((id) => item(id, `${id}@bounce.example`)),
    }),
  );
  ticks(rt, step, 25, "bounce sends");
  step("bounces arrive", () => {
    const sent = rt.queueRows().filter((r) => r.status === "sent").slice(-3);
    rt.addBounce(`Address not found\n\nYour message wasn't delivered to ${sent[0]!.to} because the address couldn't be found.`);
    rt.addBounce(`<${sent[1]!.to}>: host said: 550 no such user`);
    rt.addBounce(`Delivery failed: x${sent[2]!.to} (not a real match)`, "postmaster@example.com");
    rt.addBounce(`${sent[2]!.to}.`, "Someone <friend@example.com>");
    rt.addBounce(`Failed: list+${sent[2]!.to} (a different address)`, "postmaster@example.com");
    rt.addBounce(`550 ${sent[2]!.to}.au: no such domain (a different address)`, "postmaster@example.com");
  });
  ticks(rt, step, 8, "two bounces");
  step("third bounce", () => {
    const sent = rt.queueRows().filter((r) => r.status === "sent").slice(-1);
    rt.addBounce(`Recipient ${sent[0]!.to.toUpperCase()} rejected.`, "postmaster@example.com");
  });
  ticks(rt, step, 8, "three bounces");
  step("show status bounces", () => rt.call("strikerShowStatus"));
  step("resume acknowledges bounces", () => api(rt, "resume"));
  ticks(rt, step, 15, "after ack");

  // Busy lock, broken sheets, settings repair, menu actions.
  rt.lockAvailable = false;
  step("busy addToQueue", () => api(rt, "addToQueue", { batchId: "bz", approvedAt, items: [item("z", "z@x.com")] }));
  step("busy tick", () => {
    rt.now += MIN;
    return rt.call("strikerTick");
  });
  step("getStatus ignores the lock", () => api(rt, "getStatus"));
  rt.lockAvailable = true;
  step("delete Exclusions tab and a setting", () => {
    rt.sheets.delete("Exclusions");
    const s = rt.sheet("Settings")!;
    s.data = s.data.filter((r) => r[0] !== "WINDOW_END");
    s.data.push(["DAILY_SENDS", "1", "duplicate key, ignored"]);
  });
  step("addExclusion recreates the tab", () => api(rt, "addExclusion", { value: "@later.example" }));
  step("setup repairs settings", () => rt.call("strikerSetup"));
  step("narrow window and fallback tz", () => {
    rt.setSetting("WINDOW_DAYS", "2;4, 6 x");
    rt.setSetting("WINDOW_START", "10:00");
    rt.setSetting("WINDOW_END", "11:00");
    rt.setSetting("FALLBACK_TZ", "Australia/Sydney");
  });
  step("queue window batch", () =>
    api(rt, "addToQueue", {
      batchId: "b8",
      approvedAt: new Date(rt.now).toISOString(),
      items: [item("w1", "w1@window.example"), item("w2", "w2@window.example", { recipientTimeZone: "America/Los_Angeles" })],
    }),
  );
  rt.now = Date.UTC(2026, 10, 18, 22, 50); // Wed 17:50 NY = Thu 09:50 Sydney
  ticks(rt, step, 90, "window edge");
  rt.alertAnswer = "CANCEL";
  step("new secret cancelled", () => rt.call("strikerNewSecret"));
  rt.alertAnswer = "OK";
  step("new secret", () => rt.call("strikerNewSecret"));
  step("old secret rejected", () => rt.doPost({ secret: "0".repeat(64), action: "getStatus" }));
  step("new secret accepted", () => api(rt, "getStatus"));
  step("short stored secret rejects everything", () => {
    rt.props.set("SECRET", "abc");
    return rt.doPost({ secret: "abc", action: "getStatus" });
  });
  step("garbage properties", () => {
    rt.props.set("SECRET", secretOf(rt) || "f".repeat(64));
    rt.props.set("SECRET", "f".repeat(64));
    rt.props.set("NEXT_SEND_AT", "soon");
    rt.props.set("PAUSED", "true");
    rt.props.set("PAUSE_REASON", "aliens");
    return api(rt, "getStatus");
  });
  step("show status unknown reason", () => rt.call("strikerShowStatus"));
};

/** Seeded random walk: many interleavings the script above doesn't think of. */
function randomWalk(steps: number): Scenario {
  return (rt, step) => {
    const r = prng(rt.random() * 2 ** 32);
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
    const domains = ["a.example", "b.example", "c.example", "bounce.example"];
    let n = 0;
    step("setup", () => rt.setUp());
    step("dev off", () => rt.setSetting("DEV_MODE", "FALSE"));
    for (let i = 0; i < steps; i++) {
      // Users resume sooner or later; without this the walk idles once paused.
      if (rt.props.get("PAUSED") === "true" && r() < 0.05) step(`auto-resume ${i}`, () => api(rt, "resume"));
      const x = r();
      if (x < 0.55) {
        rt.now += MIN * (1 + Math.floor(r() * 3));
        step(`tick ${i}`, () => rt.call("strikerTick"));
      } else if (x < 0.6) {
        rt.now += HOUR * (1 + Math.floor(r() * 20));
        step(`jump ${i}`, () => rt.call("strikerTick"));
      } else if (x < 0.7) {
        const count = 1 + Math.floor(r() * 6);
        const items = Array.from({ length: count }, () => {
          const id = r() < 0.1 && n > 0 ? `r${Math.floor(r() * n)}` : `r${n++}`;
          const to = r() < 0.05 ? "broken" : `${id}@${pick(domains)}`;
          const tz = pick([undefined, "Europe/Berlin", "Asia/Kolkata", "Pacific/Auckland", "bogus"]);
          return item(id, to, { campaignId: pick(["c1", "c2", "c3"]), recipientTimeZone: tz });
        });
        step(`add ${i}`, () => api(rt, "addToQueue", { batchId: `rb${i}`, approvedAt: new Date(rt.now).toISOString(), items }));
      } else if (x < 0.73) {
        step(`pause ${i}`, () => api(rt, "pause"));
      } else if (x < 0.78) {
        step(`resume ${i}`, () => api(rt, "resume"));
      } else if (x < 0.8) {
        step(`cancel ${i}`, () => api(rt, "cancel", r() < 0.5 ? { campaignId: pick(["c1", "c2", "c3"]) } : undefined));
      } else if (x < 0.82) {
        step(`exclude ${i}`, () => api(rt, "addExclusion", { value: r() < 0.5 ? `@${pick(domains)}` : `r${Math.floor(r() * (n + 1))}@${pick(domains)}` }));
      } else if (x < 0.87) {
        const b: SendBehaviour = pick([
          { kind: "throw", message: "Service unavailable" },
          { kind: "throw", message: "Invalid argument: recipient" },
          { kind: "throw", message: "Limit Exceeded: Email Recipients Per Message" },
          { kind: "throw", message: "Access denied" },
          { kind: "throw", message: "kaboom" },
          { kind: "deliverThenThrow", message: "Timed out" },
        ]);
        step(`gmail will fail ${i}`, () => void (rt.sendBehaviours.length < 2 && rt.sendBehaviours.push(b)));
      } else if (x < 0.9) {
        step(`bounce ${i}`, () => {
          const sent = rt.queueRows().filter((q) => q.status === "sent");
          if (sent.length) rt.addBounce(`Undeliverable: ${pick(sent).to}`);
        });
      } else if (x < 0.92) {
        step(`interrupt ${i}`, () => {
          const rows = rt.queueRows();
          const k = rows.findIndex((q) => q.status === "queued" || q.status === "scheduled");
          if (k < 0) return;
          rt.setQueueCell(k, "status", "sending");
          rt.setQueueCell(k, "updatedAt", new Date(rt.now - Math.floor(r() * 20) * MIN).toISOString());
          if (r() < 0.5) rt.addSent(rows[k]!.to, rows[k]!.subject, rt.now - 5 * MIN);
        });
      } else if (x < 0.94) {
        step(`edit ${i}`, () => {
          const rows = rt.queueRows();
          if (!rows.length) return;
          const k = Math.floor(r() * rows.length);
          rt.setQueueCell(k, pick(["subject", "body", "status", "to", "recipientTimeZone"]), pick(["#N/A", "queued", "changed", "x@a.example", ""]));
        });
      } else if (x < 0.955) {
        step(`push settings ${i}`, () =>
          api(rt, "pushSettings", {
            dailySends: pick([1, 3, 10, 40, 99, "x"]),
            gapRangeMinutes: pick([[5, 6], [1, 2], [7, 30], "x"]),
            sendWindow: {
              days: pick([[1, 2, 3, 4, 5], [2, 4], [0, 6], []]),
              start: pick(["09:00", "11:00", "06:00", "x"]),
              end: pick(["17:00", "12:30", "23:00"]),
              fallbackTimeZone: pick([null, "Europe/Paris", "bogus"]),
            },
          }),
        );
      } else if (x < 0.96) {
        step(`test email ${i}`, () => api(rt, "sendTestEmail"));
      } else if (x < 0.97) {
        step(`settings ${i}`, () =>
          rt.setSetting(
            pick(["DAILY_SENDS", "GAP_MIN", "GAP_MAX", "WINDOW_DAYS", "WINDOW_START", "WINDOW_END", "FALLBACK_TZ"]),
            pick(["", "3", "50", "0.5", "8", "1,3,5", "08:00", "12:30", "18:00", "Europe/Paris", "TRUE", "nonsense"]),
          ),
        );
      } else if (x < 0.975) {
        // Rare: dev mode back on (blank/typo also means on), then off again later.
        step(`dev mode ${i}`, () => rt.setSetting("DEV_MODE", pick(["TRUE", "", "fasle", "FALSE", "false"])));
      } else {
        rt.lockAvailable = r() < 0.5;
        step(`lock ${rt.lockAvailable} ${i}`, () => api(rt, "getStatus"));
      }
    }
    rt.lockAvailable = true;
    step("final status", () => api(rt, "getStatus"));
  };
}

describe("rebuilt Apps Script bundle", () => {
  it("is built from apps-script/src and exposes the same globals", () => {
    expect(rebuilt).toContain('var Striker = (() => {');
    // Apps Script's parser rejects class fields (seen live with 1.15.0): build:gas lowers them, and none should be needed.
    expect(rebuilt).not.toContain("__publicField");
    for (const fn of ["doPost", "onOpen", "strikerTick", "strikerSetup", "strikerShowStatus", "strikerNewSecret"]) {
      expect(rebuilt).toContain(`function ${fn}(e) { return Striker.${fn}(e); }`);
    }
  });

  it("applies each intended fix exactly once", () => {
    if (INTENDED_FIXES.length === 0) expect(REFERENCE).toBe(REFERENCE_RAW);
    else expect(REFERENCE).not.toBe(REFERENCE_RAW);
    // Each fix's result is there right after it's applied (a later fix may rework an earlier one).
    let out = REFERENCE_RAW;
    for (const fix of INTENDED_FIXES) {
      out = out.replace(fix.from, () => fix.to);
      expect(out).toContain(fix.to);
    }
  });

  it("matches reference/Code.js on the scripted scenario", { timeout: 180_000 }, () => {
    const ref = expectEquivalent(scripted);
    // Guard against a vacuous comparison: the scenario must reach every branch.
    const log = ref.final.sheets.SendLog!.slice(1);
    const codes = new Set(log.map((r) => `${r[3]}:${r[4]}`));
    for (const c of [
      "sent:",
      "sent:found_in_sent",
      "uncertain:stuck_sending",
      "uncertain:unknown",
      "failed:invalid_recipient",
      "failed:temporary",
      "queued:temporary",
      "queued:quota",
      "queued:auth",
      "skipped:excluded",
      "skipped:cancelled",
      "skipped:content_changed",
      "skipped:sheets_error_value",
      "skipped:skipped: not in dev allowlist",
    ]) {
      expect(codes, c).toContain(c);
    }
    expect(ref.final.logs).toContain("auto-paused: bounces=3");
    expect(ref.final.sent.length).toBeGreaterThan(20);
    const alerts = JSON.stringify(ref.final.alerts);
    for (const s of [
      "Paused by you.",
      "Google's daily limit reached, continues automatically",
      "authorization was revoked",
      "bounced",
      "the /dev test URL",
      "isn't a web app URL",
      "isn't stored anywhere you can see",
      "Sent in the last 24 hours:",
    ]) {
      expect(alerts).toContain(s);
    }
    // 1.15.0: the code and the deploy-by-hand steps are in the Set up dialog.
    expect(ref.final.dialogs.map((d) => d.title)).toEqual(expect.arrayContaining(["Striker connection code", "Striker: deploy the sender"]));
    for (const c of ["sent:test_email", "uncertain:test_email"]) expect(codes, c).toContain(c);
    expect(ref.final.sent.filter((m) => m.subject === "Striker test email").length).toBe(2);
  });

  it.each([1, 2, 3, 4, 5])("matches reference/Code.js on random walk (seed %i)", { timeout: 180_000 }, (seed) => {
    const ref = expectEquivalent(randomWalk(1500), seed);
    const codes = new Set(ref.final.sheets.SendLog!.slice(1).map((r) => `${r[3]}:${r[4]}`));
    // Non-vacuous: the walk sends mail and reaches many different outcomes.
    expect(ref.final.sent.length).toBeGreaterThan(2);
    expect(codes.size).toBeGreaterThanOrEqual(8);
  });

  it("is byte-identical to reference/Code.js + intended fixes with the pinned esbuild", () => {
    // Not required for correctness (the behavioural tests above are); this
    // flags any unintended source drift. After an esbuild upgrade that only
    // changes formatting, rely on the behavioural tests and update the pin.
    expect(createHash("sha256").update(rebuilt).digest("hex")).toBe(
      createHash("sha256").update(REFERENCE).digest("hex"),
    );
  });
});

describe("M2.1 fixes (deployed since @4, kept as regression tests)", () => {
  const approvedAt = new Date(MONDAY_8AM_NY).toISOString();

  function ready(code: string): GasRuntime {
    const rt = new GasRuntime(code, { startMs: Date.UTC(2026, 10, 16, 15, 0), seed: 7 }); // Mon 10:00 NY
    rt.setUp();
    rt.setSetting("DEV_MODE", "FALSE");
    return rt;
  }

  function queue(rt: GasRuntime, items: ReturnType<typeof item>[]) {
    expect(api(rt, "addToQueue", { batchId: "b", approvedAt, items })).toMatchObject({ response: { ok: true } });
  }

  function statuses(rt: GasRuntime): string[] {
    return rt.queueRows().map((r) => `${r.id}:${r.status}`);
  }

  describe("cancel", () => {
    const items = [
      item("a1", "a1@x.example", { campaignId: "A" }),
      item("a2", "a2@x.example", { campaignId: "A" }),
      item("b1", "b1@x.example", { campaignId: "B" }),
    ];

    it.each([
      ["missing payload", undefined],
      ["payload without campaignId", {}],
      ["numeric campaignId", { campaignId: 7 }],
      ["null campaignId", { campaignId: null }],
      ["array campaignId", { campaignId: ["A"] }],
      ["empty campaignId", { campaignId: "" }],
      ["blank campaignId", { campaignId: "   " }],
      ["payload is an array", [{ campaignId: "A" }]],
    ])("rejects %s and changes nothing", (_label, payload) => {
      const rt = ready(rebuilt);
      queue(rt, items);
      const before = rt.snapshot();
      expect(api(rt, "cancel", payload)).toEqual({
        mime: "JSON",
        response: { ok: false, error: "invalid_campaign_id" },
      });
      expect(rt.snapshot().sheets).toEqual(before.sheets);
    });

    it("cancels only the named campaign", () => {
      const rt = ready(rebuilt);
      queue(rt, items);
      expect(api(rt, "cancel", { campaignId: "A" })).toMatchObject({ response: { ok: true, data: { cancelled: 2 } } });
      expect(statuses(rt)).toEqual(["a1:skipped", "a2:skipped", "b1:queued"]);
    });
  });

  describe("bounce matching", () => {
    /** Sends 3 emails, adds bounces from `text(to)`, then returns what the 4th tick does. */
    function bounceRun(code: string, text: (to: string) => string) {
      const rt = ready(code);
      queue(rt, ["r1", "r2", "r3", "r4"].map((id) => item(id, `${id}@bounce.example`)));
      for (let i = 0; i < 25 && rt.sent.length < 3; i++) {
        rt.now += MIN;
        rt.call("strikerTick");
      }
      expect(rt.sent.map((m) => m.to)).toEqual(["r1@bounce.example", "r2@bounce.example", "r3@bounce.example"]);
      for (const m of rt.sent) rt.addBounce(text(m.to));
      for (let i = 0; i < 10; i++) {
        rt.now += MIN;
        rt.call("strikerTick");
      }
      // Since 1.4.0 the owner also gets a pause alert (M7 C12); count campaign emails only.
      return { paused: rt.props.get("PAUSE_REASON") ?? "", sent: rt.sent.filter((m) => m.to !== rt.me).length };
    }

    const suffixed = (to: string) => `Delivery to ${to}.au failed: domain not found`;

    it("ignores an address that only appears with a longer domain", () => {
      expect(bounceRun(rebuilt, suffixed)).toEqual({ paused: "", sent: 4 });
    });

    it("still pauses on real bounces, including <addr> and a trailing full stop", () => {
      expect(bounceRun(rebuilt, (to) => `Your message to <${to}> wasn't delivered.`)).toEqual({ paused: "bounces", sent: 3 });
      expect(bounceRun(rebuilt, (to) => `Address not found: ${to}.`)).toEqual({ paused: "bounces", sent: 3 });
    });
  });
});

describe("getStatus idle reason and window (M2.2, deployed as @5)", () => {
  /** Mon 16 Nov 2026 10:00 New York; WINDOW_END 11:00; 20 rows, more than fit before 11:00. */
  function narrowDay(code: string): GasRuntime {
    const rt = new GasRuntime(code, { startMs: Date.UTC(2026, 10, 16, 15, 0), seed: 3 });
    rt.setUp();
    rt.setSetting("DEV_MODE", "FALSE");
    rt.setSetting("WINDOW_END", "11:00");
    const items = Array.from({ length: 20 }, (_, i) => item(`w${i}`, `w${i}@window.example`));
    expect(api(rt, "addToQueue", { batchId: "w", approvedAt: new Date(rt.now).toISOString(), items })).toMatchObject({
      response: { ok: true },
    });
    return rt;
  }

  function status(rt: GasRuntime) {
    return (api(rt, "getStatus") as { response: { data: Record<string, unknown> } }).response.data;
  }

  function tickUntil(rt: GasRuntime, ms: number): void {
    while (rt.now < ms) {
      rt.now += MIN;
      rt.call("strikerTick");
    }
  }

  const NY = (day: number, h: number, m: number) => Date.UTC(2026, 10, day, h + 5, m);

  // WINDOW_END stall: after the window closes the next row drops back to
  // "queued" and nextSendAt is left in the past, so the old status looked
  // stuck (running, rows pending, overdue next send) with no reason given.
  it("says 'outside window' after WINDOW_END and resumes at the next WINDOW_START", { timeout: 30_000 }, () => {
    const rt = narrowDay(rebuilt);
    expect(status(rt)).toMatchObject({
      idleReason: null,
      window: { days: [1, 2, 3, 4, 5], start: "09:00", end: "11:00", timeZone: "America/New_York" },
    });

    tickUntil(rt, NY(16, 10, 59));
    const sentBeforeEnd = rt.sent.length;
    expect(sentBeforeEnd).toBeGreaterThanOrEqual(9);
    expect(sentBeforeEnd).toBeLessThan(20);

    tickUntil(rt, NY(16, 11, 30));
    rt.now = NY(16, 16, 58); // jump ahead; the window stays closed
    tickUntil(rt, NY(16, 17, 0));
    expect(rt.sent.length).toBe(sentBeforeEnd);
    const closed = status(rt);
    expect(closed).toMatchObject({ paused: false, idleReason: "outside window" });
    expect((closed.counts as Record<string, number>).scheduled).toBe(0);
    expect((closed.counts as Record<string, number>).queued).toBe(20 - sentBeforeEnd);
    expect(Date.parse(closed.nextSendAt as string)).toBeLessThan(rt.now);

    rt.now = NY(17, 8, 55); // overnight
    tickUntil(rt, NY(17, 8, 59));
    expect(rt.sent.length).toBe(sentBeforeEnd);
    tickUntil(rt, NY(17, 9, 0));
    expect(rt.sent.length).toBe(sentBeforeEnd + 1);
    expect(status(rt)).toMatchObject({ idleReason: "waiting for gap" });
  });

  it("reports paused, cap reached and nothing queued", () => {
    const rt = narrowDay(rebuilt);
    rt.setSetting("DAILY_SENDS", "2");
    api(rt, "pause");
    expect(status(rt)).toMatchObject({ idleReason: "paused" });
    api(rt, "resume");
    tickUntil(rt, NY(16, 10, 30));
    expect(rt.sent.length).toBe(2);
    expect(status(rt)).toMatchObject({ idleReason: "cap reached" });
    api(rt, "cancel", { campaignId: "c1" });
    rt.setSetting("DAILY_SENDS", "40");
    expect(status(rt)).toMatchObject({ idleReason: "nothing queued" });
  });

  it("reports the fallback zone and a clamped window", () => {
    const rt = narrowDay(rebuilt);
    rt.setSetting("FALLBACK_TZ", "Europe/London");
    rt.setSetting("WINDOW_START", "07:00");
    rt.setSetting("WINDOW_DAYS", "3,6");
    expect(status(rt)).toMatchObject({
      window: { days: [3], start: "09:00", end: "11:00", timeZone: "Europe/London" },
    });
  });
});

describe("M3 sender (deployed as 1.1.1, now 1.4.0; kept as regression tests)", () => {
  const MON_10AM_NY = Date.UTC(2026, 10, 16, 15, 0);
  const fresh = (code: string, startMs = MON_10AM_NY) => new GasRuntime(code, { startMs, seed: 11 });
  const lastAlert = (rt: GasRuntime) => JSON.stringify(rt.alerts.at(-1));
  type Reply = { response: { ok: boolean; data?: Record<string, unknown>; error?: string } };
  const call = (rt: GasRuntime, action: string, payload?: unknown) => (api(rt, action, payload) as Reply).response;
  const setting = (rt: GasRuntime, key: string) => rt.sheet("Settings")!.data.find((r) => r[0] === key)?.[1];
  const logCodes = (rt: GasRuntime) => rt.sheet("SendLog")!.data.slice(1).map((r) => `${r[3]}:${r[4]}`);

  describe("setup and the connection code (§2.4)", () => {
    it("creates no secret until WEBAPP_URL is set, and explains where to find it", () => {
      const rt = fresh(rebuilt);
      rt.call("strikerSetup");
      expect(rt.props.has("SECRET")).toBe(false);
      // 1.15.0: the API setting is off in a fresh account, so the dialog walks through deploying by hand.
      expect(rt.dialogs.at(-1)!.html).toContain("Deploy → New deployment");
      expect(rt.triggers).toEqual(["strikerTick"]);
      expect(setting(rt, "WEBAPP_URL")).toBe("");
    });

    it.each([
      ["a /dev URL", TEST_WEBAPP_URL.replace(/\/exec$/, "/dev"), "the /dev test URL"],
      ["another host", "https://evil.example/macros/s/AKfycbTestDeployment0123456789abcdef/exec", "isn't a web app URL"],
      ["a library URL", "https://script.google.com/macros/library/d/abc/1", "isn't a web app URL"],
    ])("refuses %s", (_label, url, message) => {
      const rt = fresh(rebuilt);
      rt.call("strikerSetup");
      rt.setSetting("WEBAPP_URL", url);
      rt.call("strikerSetup");
      expect(rt.props.has("SECRET")).toBe(false);
      expect(lastAlert(rt)).toContain(message);
    });

    it("shows a connection code that decodes to the trimmed URL and the new secret", () => {
      const rt = fresh(rebuilt);
      rt.call("strikerSetup");
      rt.setSetting("WEBAPP_URL", `  ${TEST_WEBAPP_URL}\n`);
      rt.call("strikerSetup");
      const dialog = rt.dialogs.at(-1)!;
      expect(dialog.title).toBe("Striker connection code");
      const code = codeInDialog(dialog.html)!;
      expect(parseConnectionCode(code)).toEqual({ url: TEST_WEBAPP_URL, secret: rt.props.get("SECRET") });
      expect(dialog.html).not.toContain(rt.props.get("SECRET")!); // only inside the code
    });

    it("accepts a Google Workspace web app URL", () => {
      const ws = "https://script.google.com/a/macros/example.com/s/AKfycbTestDeployment0123456789abcdef/exec";
      const rt = fresh(rebuilt);
      rt.call("strikerSetup");
      rt.setSetting("WEBAPP_URL", ws);
      rt.call("strikerSetup");
      expect(parseConnectionCode(codeInDialog(rt.dialogs.at(-1)!.html)!)).toEqual({
        url: ws,
        secret: rt.props.get("SECRET"),
      });
      rt.call("strikerShowStatus");
      expect(lastAlert(rt)).not.toContain("WEBAPP_URL");
    });

    it("repairing never shows or rotates an existing secret", () => {
      const rt = fresh(rebuilt);
      rt.setUp();
      const secret = rt.props.get("SECRET");
      rt.setSetting("WEBAPP_URL", "");
      rt.call("strikerSetup");
      expect(rt.props.get("SECRET")).toBe(secret);
      expect(lastAlert(rt)).toContain("isn't stored anywhere you can see");
      expect(lastAlert(rt)).not.toContain(secret!);
    });

    it("Generate new secret refuses before rotating when WEBAPP_URL is unusable", () => {
      const rt = fresh(rebuilt);
      rt.setUp();
      const secret = rt.props.get("SECRET");
      rt.setSetting("WEBAPP_URL", "https://script.google.com/macros/s/x/dev");
      const before = rt.alerts.length;
      rt.call("strikerNewSecret");
      expect(rt.props.get("SECRET")).toBe(secret);
      expect(rt.alerts.length).toBe(before + 1); // the explanation only, no confirmation
      expect(lastAlert(rt)).toContain("the /dev test URL");

      rt.setSetting("WEBAPP_URL", TEST_WEBAPP_URL);
      rt.call("strikerNewSecret");
      expect(rt.props.get("SECRET")).not.toBe(secret);
      expect(parseConnectionCode(codeInDialog(rt.dialogs.at(-1)!.html)!)?.secret).toBe(rt.props.get("SECRET"));
    });
  });

  describe("getStatus (§2.1)", () => {
    it("adds version, Sheet time zone, effective settings and the allowlist size", () => {
      const rt = fresh(rebuilt);
      rt.setUp();
      rt.setSetting("DEV_ALLOWLIST", "a@x.com, b@x.com");
      rt.setSetting("DAILY_SENDS", "99");
      rt.setSetting("FALLBACK_TZ", "Europe/London");
      const data = call(rt, "getStatus").data!;
      expect(data).toMatchObject({
        version: "1.18.0",
        needsAuthorization: false,
        sheetTimeZone: "America/New_York",
        allowlistCount: 2,
        settings: {
          dailySends: 70, // 1.9.0: the hard maximum is 70
          dailySendsMin: 40, // the Settings row added by setup
          gapRangeMinutes: [5, 6],
          sendWindow: { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00", fallbackTimeZone: "Europe/London" },
        },
        window: { timeZone: "Europe/London" },
      });
      expect(JSON.stringify(data)).not.toContain("a@x.com");
    });
  });

  describe("pushSettings (§2.2)", () => {
    it("clamps, writes only the send settings, and returns what the Sheet holds", () => {
      const rt = fresh(rebuilt);
      rt.setUp();
      rt.sheet("Settings")!.data.push(["DAILY_SENDS", "1", "duplicate key, ignored"]);
      const r = call(rt, "pushSettings", {
        dailySends: 12.7,
        gapRangeMinutes: [9, 2],
        sendWindow: { days: [5, 0, 2], start: "08:00", end: "12:30", fallbackTimeZone: "Asia/Tokyo" },
        DEV_MODE: "FALSE",
        devMode: false,
        DEV_ALLOWLIST: "x@y.com",
        WEBAPP_URL: "https://evil.example/exec",
      });
      expect(r).toEqual({
        ok: true,
        data: {
          settings: {
            dailySends: 12,
            dailySendsMin: 12, // 1.9.0: missing = a fixed number
            gapRangeMinutes: [5, 9],
            sendWindow: { days: [2, 5], start: "09:00", end: "12:30", fallbackTimeZone: "Asia/Tokyo" },
          },
          alertEmail: true, // since 1.4.0 (M7 C12)
        },
      });
      expect(setting(rt, "DAILY_SENDS")).toBe("12"); // the first row with the key
      expect(rt.sheet("Settings")!.data.at(-1)).toEqual(["DAILY_SENDS", "1", "duplicate key, ignored"]);
      expect(setting(rt, "DEV_MODE")).toBe("TRUE");
      expect(setting(rt, "DEV_ALLOWLIST")).toBe("");
      expect(setting(rt, "WEBAPP_URL")).toBe(TEST_WEBAPP_URL);
      expect(rt.sheet("Settings")!.data.some((r) => r[0] === "devMode")).toBe(false);
    });

    it("appends a missing key with its default note, and rejects a non-object payload", () => {
      const rt = fresh(rebuilt);
      rt.setUp();
      const s = rt.sheet("Settings")!;
      s.data = s.data.filter((r) => r[0] !== "WINDOW_END");
      expect(call(rt, "pushSettings", { sendWindow: { end: "16:00" } }).ok).toBe(true);
      expect(s.data.at(-1)).toEqual(["WINDOW_END", "16:00", expect.stringContaining("Sending stops")]);
      for (const bad of [undefined, null, [], "x", 3]) {
        expect(call(rt, "pushSettings", bad)).toEqual({ ok: false, error: "invalid_settings" });
      }
    });

    it("never writes while another request holds the lock", () => {
      const rt = fresh(rebuilt);
      rt.setUp();
      rt.lockAvailable = false;
      expect(call(rt, "pushSettings", { dailySends: 3 })).toEqual({ ok: false, error: "busy" });
      expect(setting(rt, "DAILY_SENDS")).toBe("40");
    });
  });

  describe("sendTestEmail (§2.3)", () => {
    const SAT_NOON_NY = Date.UTC(2026, 10, 21, 17, 0);

    it("sends fixed content to the owner, outside the window, with DEV_MODE on", () => {
      const rt = fresh(rebuilt, SAT_NOON_NY);
      rt.setUp();
      const nextBefore = rt.props.get("NEXT_SEND_AT");
      // Since 1.11.0 a subject and body are the user's draft ("1.11.0: a test of the user's draft"); the recipient is never the request's.
      const r = call(rt, "sendTestEmail");
      expect(r).toEqual({ ok: true, data: { sentAt: new Date(SAT_NOON_NY).toISOString(), to: "m•••@example.com" } });
      expect(rt.sent).toHaveLength(1);
      expect(rt.sent[0]).toMatchObject({ to: "me@example.com", subject: "Striker test email" });
      expect(rt.sent[0]!.body).toContain(DEFAULT_OPT_OUT_LINE);
      expect(rt.props.get("NEXT_SEND_AT")).toBe(nextBefore);
      expect(logCodes(rt)).toEqual(["sending:test_email", "sent:test_email"]);
      expect(call(rt, "getStatus").data).toMatchObject({ sentToday: 1 });
      expect(rt.logs.join("\n")).not.toContain("me@example.com");
    });

    it("allows 3 a day, counting failures, and never retries a failed one", () => {
      const rt = fresh(rebuilt);
      rt.setUp();
      expect(call(rt, "sendTestEmail").ok).toBe(true);
      rt.sendBehaviours.push({ kind: "throw", message: "Service unavailable" });
      expect(call(rt, "sendTestEmail")).toEqual({ ok: false, error: "send_failed" });
      expect(call(rt, "sendTestEmail").ok).toBe(true);
      expect(call(rt, "sendTestEmail")).toEqual({ ok: false, error: "test_limit_reached" });
      expect(rt.sent).toHaveLength(2);
      expect(call(rt, "getStatus").data).toMatchObject({ sentToday: 3 }); // the uncertain one counts too
      for (let i = 0; i < 30; i++) {
        rt.now += MIN;
        rt.call("strikerTick");
      }
      expect(rt.sent).toHaveLength(2);
      rt.now += 24 * HOUR;
      expect(call(rt, "sendTestEmail").ok).toBe(true);
    });

    it("is refused once the daily cap is reached", () => {
      const rt = fresh(rebuilt);
      rt.setUp();
      rt.setSetting("DAILY_SENDS", "1");
      expect(call(rt, "sendTestEmail").ok).toBe(true);
      expect(call(rt, "sendTestEmail")).toEqual({ ok: false, error: "cap_reached" });
    });

    it("refuses when Google won't say who the owner is", () => {
      const rt = fresh(rebuilt);
      rt.setUp();
      rt.me = "";
      expect(call(rt, "sendTestEmail")).toEqual({ ok: false, error: "no_owner_email" });
      expect(rt.sent).toHaveLength(0);
    });

    it("takes no place in the bounce window (FR24)", () => {
      const run = (withTests: boolean) => {
        const rt = fresh(rebuilt);
        rt.setUp();
        rt.setSetting("DEV_MODE", "FALSE");
        const items = Array.from({ length: 21 }, (_, i) => item(`b${i}`, `b${i}@bounce.example`));
        call(rt, "addToQueue", { batchId: "b", approvedAt: new Date(rt.now).toISOString(), items });
        while (rt.queueRows().filter((q) => q.status === "sent").length < 20) {
          rt.now += MIN;
          rt.call("strikerTick");
        }
        // Three bounced recipients among the oldest sends.
        for (const to of ["b0@bounce.example", "b1@bounce.example", "b2@bounce.example"]) rt.addBounce(`550 ${to}: no such user`);
        if (withTests) for (let i = 0; i < 3; i++) call(rt, "sendTestEmail");
        for (let i = 0; i < 10; i++) {
          rt.now += MIN;
          rt.call("strikerTick");
        }
        return rt.props.get("PAUSE_REASON");
      };
      // The bounced recipients stay in the last 20 real sends; test emails don't push them out.
      expect(run(false)).toBe("bounces");
      expect(run(true)).toBe("bounces");
    });
  });

  describe("scopes added by an update (granular consent, §2.3)", () => {
    const EMAIL_SCOPE = "https://www.googleapis.com/auth/userinfo.email";

    it("setup asks for missing scopes before doing anything else", () => {
      const rt = fresh(rebuilt);
      rt.setUp();
      const secret = rt.props.get("SECRET");
      rt.missingScopes = [EMAIL_SCOPE];
      const before = JSON.stringify(rt.snapshot().sheets);
      expect(rt.call("strikerSetup")).toEqual({ threw: "Authorization is required to perform that action." });
      expect(rt.alerts.at(-1)).toEqual(["[consent prompt]", [EMAIL_SCOPE]]);
      expect(JSON.stringify(rt.snapshot().sheets)).toBe(before);
      expect(rt.props.get("SECRET")).toBe(secret);

      rt.missingScopes = []; // the owner allowed access
      expect(rt.call("strikerSetup")).not.toHaveProperty("threw");
      expect(lastAlert(rt)).toContain("Striker is set up.");
    });

    it("getStatus reports needsAuthorization and Show status says what to do", () => {
      const rt = fresh(rebuilt);
      rt.setUp();
      expect(call(rt, "getStatus").data).toMatchObject({ needsAuthorization: false });
      rt.missingScopes = [EMAIL_SCOPE];
      expect(call(rt, "getStatus").data).toMatchObject({ needsAuthorization: true });
      rt.call("strikerShowStatus");
      expect(lastAlert(rt)).toContain("Set up / repair and allow access");
    });

    it("sendTestEmail returns needs_authorization, sends nothing and logs nothing", () => {
      const rt = fresh(rebuilt);
      rt.setUp();
      rt.missingScopes = [EMAIL_SCOPE];
      expect(call(rt, "sendTestEmail")).toEqual({ ok: false, error: "needs_authorization" });
      expect(rt.sent).toHaveLength(0);
      expect(logCodes(rt)).toEqual([]);
      rt.missingScopes = [];
      expect(call(rt, "sendTestEmail").ok).toBe(true);
    });

    it("maps a throwing owner lookup to needs_authorization, not internal_error", () => {
      // Granted per getAuthorizationInfo, but Session still throws (the live case of 3 Dec 2026).
      const rt = fresh(rebuilt);
      rt.setUp();
      rt.eval(`void (ScriptApp.getAuthorizationInfo = () => ({ getAuthorizationStatus: () => "NOT_REQUIRED" }))`);
      rt.missingScopes = [EMAIL_SCOPE];
      expect(call(rt, "sendTestEmail")).toEqual({ ok: false, error: "needs_authorization" });
      expect(rt.sent).toHaveLength(0);
    });
  });

  describe("Show status (§2.5)", () => {
    const statusText = (rt: GasRuntime) => {
      rt.call("strikerShowStatus");
      return String(rt.alerts.at(-1)![1]);
    };

    it("explains why it isn't sending and shows the next time only while waiting for the gap", () => {
      const rt = fresh(rebuilt, Date.UTC(2026, 10, 16, 13, 0)); // Mon 08:00 NY
      rt.setUp();
      rt.setSetting("DEV_MODE", "FALSE");
      expect(statusText(rt)).toContain("Nothing to send.");
      call(rt, "addToQueue", { batchId: "s", approvedAt: new Date(rt.now).toISOString(), items: [item("a", "a@x.example"), item("b", "b@x.example")] });
      expect(statusText(rt)).toContain(
        "Waiting for the sending window (Mon–Fri 09:00–17:00, America/New_York for recipients without a time zone).",
      );
      rt.now = Date.UTC(2026, 10, 16, 14, 1);
      rt.call("strikerTick");
      expect(rt.sent).toHaveLength(1);
      expect(statusText(rt)).toMatch(/Sending: next email at \d\d:\d\d\./);
      expect(statusText(rt)).not.toContain("Next send no earlier than");
    });

    it("warns about uncertain rows and a missing WEBAPP_URL", () => {
      const rt = fresh(rebuilt);
      rt.setUp();
      call(rt, "sendTestEmail");
      call(rt, "addToQueue", { batchId: "u", approvedAt: new Date(rt.now).toISOString(), items: [item("u", "u@x.example")] });
      rt.setQueueCell(0, "status", "uncertain");
      rt.setSetting("WEBAPP_URL", "");
      const text = statusText(rt);
      expect(text).toContain("1 email may or may not have gone out.");
      expect(text).toContain("Paste your web app URL first.");
      expect(text).toContain("Sent in the last 24 hours: 1 of 40");
    });
  });
});

describe("1.2.0: getStatus reports lastTestEmailAt (deployed 3 Dec 2026, kept as regression tests)", () => {
  const MON_10AM_NY = Date.UTC(2026, 10, 16, 15, 0);
  type Reply = { response: { ok: boolean; data?: Record<string, unknown>; error?: string } };
  const call = (rt: GasRuntime, action: string) => (api(rt, action) as Reply).response;
  const fresh = (code: string) => {
    const rt = new GasRuntime(code, { startMs: MON_10AM_NY, seed: 5 });
    rt.setUp();
    return rt;
  };

  it("reports the latest test email Gmail accepted, never an uncertain one", () => {
    const rt = fresh(rebuilt);
    expect(call(rt, "getStatus").data).toMatchObject({ version: "1.18.0", lastTestEmailAt: null });
    const first = call(rt, "sendTestEmail").data!.sentAt;
    expect(call(rt, "getStatus").data!.lastTestEmailAt).toBe(first);
    rt.now += 2 * MIN;
    rt.sendBehaviours.push({ kind: "throw", message: "Service unavailable" });
    expect(call(rt, "sendTestEmail")).toEqual({ ok: false, error: "send_failed" });
    expect(call(rt, "getStatus").data!.lastTestEmailAt).toBe(first); // uncertain doesn't count
    rt.now += 2 * MIN;
    const third = call(rt, "sendTestEmail").data!.sentAt;
    expect(call(rt, "sendTestEmail")).toEqual({ ok: false, error: "test_limit_reached" });
    expect(call(rt, "getStatus").data!.lastTestEmailAt).toBe(third);
    rt.now += 24 * 60 * MIN; // a day later it still reports the time; the extension decides "today"
    expect(call(rt, "getStatus").data!.lastTestEmailAt).toBe(third);
    expect(JSON.stringify(call(rt, "getStatus").data)).not.toContain("@");
  });
});

describe("1.3.0: checkContacts (deployed 5 Dec 2026, kept as regression tests)", () => {
  const approvedAt = new Date(MONDAY_8AM_NY).toISOString();
  type Reply = { response: { ok: boolean; data?: { matches: Record<string, unknown>[] }; error?: string } };
  const check = (rt: GasRuntime, payload?: unknown) => (api(rt, "checkContacts", payload) as Reply).response;

  function ready(code: string): GasRuntime {
    const rt = new GasRuntime(code, { startMs: Date.UTC(2026, 10, 16, 15, 0), seed: 9 });
    rt.setUp();
    return rt;
  }

  /** Queue rows in every status the check cares about, plus exclusions. */
  function seeded(): GasRuntime {
    const rt = ready(rebuilt);
    const items = [
      item("s1", "sent@acme.example"),
      item("s2", "Sent@Acme.example"), // the same person queued again, later cancelled
      item("u1", "unsure@acme.example"),
      item("q1", "waiting@acme.example"),
      item("f1", "failed@acme.example"),
      item("k1", "skipped@acme.example"),
      item("x1", "both@blocked.example"),
    ];
    expect(api(rt, "addToQueue", { batchId: "b", approvedAt, items })).toMatchObject({ response: { ok: true } });
    const set = (i: number, status: string, extra: Record<string, string> = {}) => {
      rt.setQueueCell(i, "status", status);
      for (const [k, v] of Object.entries(extra)) rt.setQueueCell(i, k, v);
    };
    set(0, "sent", { sentAt: "2026-12-01T10:00:00.000Z" });
    set(1, "skipped", { updatedAt: "2026-12-03T10:00:00.000Z" });
    set(2, "uncertain", { updatedAt: "2026-12-02T09:00:00.000Z" });
    set(4, "failed");
    set(5, "skipped");
    set(6, "sent", { sentAt: "2026-11-30T08:00:00.000Z" });
    expect(api(rt, "addExclusion", { value: "@blocked.example" })).toMatchObject({ response: { ok: true } });
    expect(api(rt, "addExclusion", { value: "nope@acme.example" })).toMatchObject({ response: { ok: true } });
    return rt;
  }

  it("reports only the asked addresses that are excluded, sent, uncertain or queued", () => {
    const rt = seeded();
    const waitingAt = rt.queueRows()[3]!.updatedAt;
    const r = check(rt, {
      emails: [
        " SENT@acme.example ",
        "unsure@acme.example",
        "waiting@acme.example",
        "failed@acme.example",
        "skipped@acme.example",
        "both@blocked.example",
        "new@blocked.example",
        "nope@acme.example",
        "stranger@acme.example",
        "not an address",
      ],
    });
    expect(r).toEqual({
      ok: true,
      data: {
        matches: [
          // A later cancelled row doesn't hide the earlier send.
          { email: "sent@acme.example", prior: "sent", at: "2026-12-01T10:00:00.000Z" },
          { email: "unsure@acme.example", prior: "uncertain", at: "2026-12-02T09:00:00.000Z" },
          { email: "waiting@acme.example", prior: "queued", at: waitingAt },
          { email: "both@blocked.example", excluded: true, prior: "sent", at: "2026-11-30T08:00:00.000Z" },
          { email: "new@blocked.example", excluded: true },
          { email: "nope@acme.example", excluded: true },
        ],
      },
    });
  });

  it("never returns the Exclusions or Queue lists", () => {
    const rt = seeded();
    const r = check(rt, { emails: ["stranger@acme.example"] });
    expect(r).toEqual({ ok: true, data: { matches: [] } });
    // Only what was asked about: not the "@blocked.example" entry, not other Queue rows.
    expect(check(rt, { emails: ["new@blocked.example"] })).toEqual({ ok: true, data: { matches: [{ email: "new@blocked.example", excluded: true }] } });
  });

  it("validates the payload", () => {
    const rt = seeded();
    for (const bad of [undefined, null, {}, { emails: "a@b.co" }, { emails: [1] }, { emails: Array.from({ length: 501 }, (_, i) => `p${i}@x.co`) }]) {
      expect(check(rt, bad)).toEqual({ ok: false, error: "invalid_emails" });
    }
    expect(check(rt, { emails: Array.from({ length: 500 }, (_, i) => `p${i}@x.co`) })).toEqual({ ok: true, data: { matches: [] } });
    expect(check(rt, { emails: [] })).toEqual({ ok: true, data: { matches: [] } });
  });

  it("requires the secret and changes nothing", () => {
    const rt = seeded();
    expect(rt.doPost({ secret: "0".repeat(64), action: "checkContacts", payload: { emails: ["sent@acme.example"] } })).toMatchObject({
      response: { ok: false, error: "unauthorized" },
    });
    const withoutLogs = () => JSON.stringify({ ...rt.snapshot(), logs: [] });
    const before = withoutLogs();
    const logCount = rt.logs.length;
    check(rt, { emails: ["sent@acme.example", "new@blocked.example"] });
    check(rt, { emails: [1] });
    expect(withoutLogs()).toBe(before);
    // Logs hold only counts, never an address.
    expect(rt.logs.slice(logCount)).toEqual(["checked contacts: 2 matches"]);
  });
});

describe("1.4.0: campaign controls and outcomes (M7, deployed 7 Dec 2026, kept as regression tests)", () => {
  const approvedAt = new Date(MONDAY_8AM_NY).toISOString();
  type Reply = { response: { ok: boolean; data?: any; error?: string } };
  const call = (rt: GasRuntime, action: string, payload?: unknown) => (api(rt, action, payload) as Reply).response;
  const logCodes = (rt: GasRuntime) => rt.sheet("SendLog")!.data.slice(1).map((r) => `${r[3]}:${r[4]}`);
  const status = (rt: GasRuntime, id: string) => rt.queueRows().find((r) => r.id === id)!;
  const toOthers = (rt: GasRuntime) => rt.sent.filter((m) => m.to !== rt.me);

  /** Mon 10:00 New York, DEV_MODE off, the given items queued. */
  function ready(code: string, items = [item("a", "a@x.example"), item("b", "b@x.example", { campaignId: "c2" })]): GasRuntime {
    const rt = new GasRuntime(code, { startMs: Date.UTC(2026, 10, 16, 15, 0), seed: 21 });
    rt.setUp();
    rt.setSetting("DEV_MODE", "FALSE");
    expect(call(rt, "addToQueue", { batchId: "b", approvedAt, items }).ok).toBe(true);
    return rt;
  }

  function tickUntil(rt: GasRuntime, done: () => boolean, max = 30) {
    for (let i = 0; i < max && !done(); i++) {
      rt.now += MIN;
      rt.call("strikerTick");
    }
  }

  it("reports its version and ALERT_EMAIL, and sets up the Outcomes tab", () => {
    const rt = ready(rebuilt);
    expect(call(rt, "getStatus").data).toMatchObject({ version: "1.18.0", alertEmail: true });
    expect(rt.sheet("Settings")!.data.find((r) => r[0] === "ALERT_EMAIL")?.[1]).toBe("TRUE");
    expect(rt.sheet("Outcomes")!.data[0]).toEqual(["timestamp", "to", "campaignId", "outcome", "action", "source"]);
  });

  it("listQueue returns rows without bodies, without the lock; getQueueItem returns one body", () => {
    const rt = ready(rebuilt);
    rt.lockAvailable = false;
    const list = call(rt, "listQueue").data;
    expect(list.outcomes).toEqual([]);
    expect(list.items.map((i: any) => [i.id, i.campaignId, i.to, i.status])).toEqual([
      ["a", "c1", "a@x.example", "queued"],
      ["b", "c2", "b@x.example", "queued"],
    ]);
    expect(list.items[0]).not.toHaveProperty("body");
    expect(list.items[0]).not.toHaveProperty("contentHash");
    expect(call(rt, "getQueueItem", { id: "a" }).data).toMatchObject({ id: "a", body: body("a") });
    expect(call(rt, "getQueueItem", { id: "zz" })).toEqual({ ok: false, error: "not_found" });
    expect(call(rt, "getQueueItem", {})).toEqual({ ok: false, error: "invalid_id" });
    expect(call(rt, "removeQueued", { id: "a" })).toEqual({ ok: false, error: "busy" }); // changes need the lock
  });

  it("Remove skips a queued email; Restore brings it back unless excluded; a sent one can't be removed", () => {
    const rt = ready(rebuilt);
    expect(call(rt, "removeQueued", { id: "a" }).data).toMatchObject({ status: "skipped", statusReason: "removed by user" });
    tickUntil(rt, () => toOthers(rt).length >= 1);
    expect(toOthers(rt).map((m) => m.to)).toEqual(["b@x.example"]);
    expect(call(rt, "removeQueued", { id: "b" })).toEqual({ ok: false, error: "not_pending" });
    expect(call(rt, "restoreQueued", { id: "b" })).toEqual({ ok: false, error: "not_restorable" });
    expect(call(rt, "restoreQueued", { id: "a" }).data).toMatchObject({ status: "queued", statusReason: "" });
    tickUntil(rt, () => toOthers(rt).length >= 2);
    expect(toOthers(rt).map((m) => m.to)).toEqual(["b@x.example", "a@x.example"]);
    expect(logCodes(rt)).toEqual(expect.arrayContaining(["skipped:removed by user", "queued:restored"]));

    const rt2 = ready(rebuilt);
    call(rt2, "cancel", { campaignId: "c1" });
    call(rt2, "addExclusion", { value: "a@x.example" });
    expect(call(rt2, "restoreQueued", { id: "a" })).toEqual({ ok: false, error: "excluded" });
  });

  it("Edit re-approves the new text, which is what gets sent; bad text and the recipient are refused", () => {
    const rt = ready(rebuilt);
    const before = status(rt, "a");
    expect(call(rt, "editQueued", { id: "a", subject: "Hi", body: "No opt-out here" })).toEqual({ ok: false, error: "missing_opt_out" });
    expect(status(rt, "a")).toEqual(before);
    rt.now += MIN;
    const r = call(rt, "editQueued", { id: "a", subject: "  New subject ", body: body("a", " Edited."), to: "evil@x.example" });
    expect(r.data).toMatchObject({ to: "a@x.example", subject: "New subject", status: "queued", approvedAt: new Date(rt.now).toISOString() });
    tickUntil(rt, () => toOthers(rt).length >= 1);
    expect(toOthers(rt)[0]).toMatchObject({ to: "a@x.example", subject: "New subject", body: body("a", " Edited.") });
    expect(logCodes(rt)).toContain("queued:edited");
    expect(logCodes(rt)).not.toContain("skipped:content_changed");
    expect(call(rt, "editQueued", { id: "a", subject: "x", body: body("a") })).toEqual({ ok: false, error: "not_pending" });
  });

  it("Retry queues a failed email again and checks Gmail Sent first; an invalid recipient can't be retried", () => {
    const rt = ready(rebuilt, [item("t", "t@x.example"), item("i", "i@x.example")]);
    rt.sendBehaviours.push(
      { kind: "throw", message: "Service unavailable" },
      { kind: "throw", message: "Service unavailable" },
      { kind: "throw", message: "Service unavailable" },
      { kind: "throw", message: "Invalid email: i@x.example" },
    );
    tickUntil(rt, () => status(rt, "i").status === "failed", 60);
    expect(status(rt, "t")).toMatchObject({ status: "failed", statusReason: "temporary errors: retries exhausted" });
    expect(status(rt, "i")).toMatchObject({ status: "failed", statusReason: "invalid recipient" });
    expect(call(rt, "retryFailed", { id: "i" })).toEqual({ ok: false, error: "not_retryable" });
    expect(call(rt, "retryFailed", { id: "t" }).data).toMatchObject({ status: "queued", statusReason: "retry requested", attempts: "0" });
    // It did go out after all: found in Sent, never sent twice.
    rt.addSent("t@x.example", status(rt, "t").subject);
    const sentBefore = rt.sent.length;
    tickUntil(rt, () => status(rt, "t").status === "sent");
    expect(rt.sent.length).toBe(sentBefore);
    expect(logCodes(rt)).toEqual(expect.arrayContaining(["queued:retry", "sent:found_in_sent"]));
  });

  it("a retried email that isn't in Sent is sent once", () => {
    const rt = ready(rebuilt, [item("t", "t@x.example")]);
    rt.sendBehaviours.push(...Array.from({ length: 3 }, () => ({ kind: "throw" as const, message: "Service unavailable" })));
    tickUntil(rt, () => status(rt, "t").status === "failed", 60);
    call(rt, "retryFailed", { id: "t" });
    tickUntil(rt, () => status(rt, "t").status === "sent");
    expect(toOthers(rt).filter((m) => m.to === "t@x.example").length).toBe(1);
  });

  it("an uncertain email is checked in Sent and resolved by the user, without counting again", () => {
    const rt = ready(rebuilt, [item("u", "u@x.example"), item("v", "v@x.example")]);
    rt.sendBehaviours.push({ kind: "throw", message: "Something odd" }, { kind: "throw", message: "Something odd" });
    tickUntil(rt, () => status(rt, "v").status === "uncertain", 60);
    expect(status(rt, "u").status).toBe("uncertain");
    expect(call(rt, "checkSent", { id: "u" }).data).toEqual({ found: false });
    rt.addSent("u@x.example", status(rt, "u").subject);
    expect(call(rt, "checkSent", { id: "u" }).data).toEqual({ found: true });
    const today = call(rt, "getStatus").data.sentToday;
    expect(call(rt, "resolveUncertain", { id: "u", as: "maybe" })).toEqual({ ok: false, error: "invalid_resolution" });
    expect(call(rt, "resolveUncertain", { id: "u", as: "sent" }).data).toMatchObject({ status: "sent" });
    expect(call(rt, "resolveUncertain", { id: "v", as: "skipped" }).data).toMatchObject({ status: "skipped", statusReason: "resolved: not sent" });
    expect(call(rt, "resolveUncertain", { id: "v", as: "sent" })).toEqual({ ok: false, error: "not_uncertain" });
    expect(call(rt, "getStatus").data.sentToday).toBe(today);
    expect(logCodes(rt)).toEqual(expect.arrayContaining(["resolved:resolved_sent", "resolved:resolved_skipped"]));
  });

  it("outcomes: implied levels, opt-out excludes (optionally the domain) and skips pending email, unmarking keeps the exclusion", () => {
    const rt = ready(rebuilt, [item("a", "a@x.example"), item("a2", "A@x.example", { campaignId: "c2" }), item("z", "z@x.example", { campaignId: "c3" })]);
    rt.setQueueCell(0, "status", "sent");
    const rec = (p: Record<string, unknown>) => call(rt, "recordOutcome", p);
    expect(rec({ to: "a@x.example", outcome: "interview", action: "add" }).data.outcomes.outcomes).toEqual(["replied", "positive", "interview"]);
    expect(rec({ to: "a@x.example", outcome: "replied", action: "remove" }).data.outcomes.outcomes).toEqual([]);
    expect(rec({ to: "a@x.example", outcome: "positive", action: "add" }).data.outcomes.outcomes).toEqual(["replied", "positive"]);
    const out = rec({ to: " A@X.example ", outcome: "opted_out", action: "add", blockDomain: true }).data;
    expect(out).toMatchObject({ excluded: ["a@x.example", "@x.example"], skipped: 2 });
    expect(status(rt, "a2")).toMatchObject({ status: "skipped", statusReason: "excluded" });
    expect(status(rt, "z")).toMatchObject({ status: "skipped", statusReason: "excluded" }); // same domain
    expect(rec({ to: "a@x.example", outcome: "opted_out", action: "remove" }).data.outcomes.outcomes).toEqual(["replied", "positive"]);
    // The Sheet stores "@x.example" as "'@x.example" (escaped, so it isn't read as a formula).
    expect(rt.sheet("Exclusions")!.data.slice(1).map((r) => r[0])).toEqual(["a@x.example", "'@x.example"]);
    expect(rec({ to: "stranger@x.example", outcome: "replied", action: "add" })).toEqual({ ok: false, error: "not_found" });
    expect(rec({ to: "a@x.example", outcome: "hired", action: "add" })).toEqual({ ok: false, error: "invalid_outcome" });
    expect(rec({ to: "a@x.example", outcome: "replied", action: "toggle" })).toEqual({ ok: false, error: "invalid_action" });
    expect(call(rt, "listQueue").data.outcomes).toEqual([{ to: "a@x.example", outcomes: ["replied", "positive"], at: expect.any(String) }]);
    expect(rt.logs.join("\n")).not.toContain("a@x.example");
  });

  it("syncBounces records each bounced recipient once and excludes them", () => {
    const rt = ready(rebuilt, [item("a", "a@x.example"), item("b", "b@x.example"), item("c", "c@x.example", { campaignId: "c9" })]);
    tickUntil(rt, () => toOthers(rt).length >= 2, 30);
    rt.addBounce("Address not found: <a@x.example>.");
    expect(call(rt, "syncBounces").data).toEqual({ added: ["a@x.example"] });
    expect(call(rt, "syncBounces").data).toEqual({ added: [] });
    expect(call(rt, "listQueue").data.outcomes).toEqual([{ to: "a@x.example", outcomes: ["bounced"], at: expect.any(String) }]);
    expect(rt.sheet("Outcomes")!.data.slice(1).map((r) => [r[1], r[2], r[3], r[4], r[5]])).toEqual([["a@x.example", "c1", "bounced", "add", "auto"]]);
    expect(rt.sheet("Exclusions")!.data.slice(1).map((r) => r[0])).toEqual(["a@x.example"]);
  });

  describe("pause alert email (C12)", () => {
    /** Sends 3, bounces all 3, then ticks until the bounce pause. */
    function bouncePause(rt: GasRuntime) {
      tickUntil(rt, () => toOthers(rt).length >= 3, 30);
      for (const m of toOthers(rt)) rt.addBounce(`Address not found: ${m.to}.`);
      tickUntil(rt, () => rt.props.get("PAUSE_REASON") === "bounces", 10);
      expect(rt.props.get("PAUSE_REASON")).toBe("bounces");
    }
    const four = () => ["r1", "r2", "r3", "r4", "r5", "r6", "r7"].map((id) => item(id, `${id}@bounce.example`));
    const alerts = (rt: GasRuntime) => rt.sent.filter((m) => m.subject === "Striker paused sending");

    it("emails only the owner, once per pause, counted toward the cap, outside the bounce check", () => {
      const rt = ready(rebuilt, four());
      bouncePause(rt);
      expect(alerts(rt)).toHaveLength(1);
      expect(alerts(rt)[0]).toMatchObject({ to: rt.me });
      expect(alerts(rt)[0]!.body).toContain(DEFAULT_OPT_OUT_LINE);
      expect(alerts(rt)[0]!.body).not.toContain("bounce.example");
      expect(logCodes(rt)).toEqual(expect.arrayContaining(["sending:pause_alert", "sent:pause_alert"]));
      expect(call(rt, "getStatus").data.sentToday).toBe(4);
      tickUntil(rt, () => false, 20);
      expect(alerts(rt)).toHaveLength(1);
      // A new pause after resuming gets its own alert (bounces newer than the resume).
      call(rt, "resume");
      rt.now += MIN;
      rt.addBounce("Address not found: r1@bounce.example, r2@bounce.example, r3@bounce.example.");
      tickUntil(rt, () => rt.props.get("PAUSED") === "true", 30);
      expect(rt.props.get("PAUSE_REASON")).toBe("bounces");
      expect(alerts(rt)).toHaveLength(2);
    });

    it("is not sent when ALERT_EMAIL is FALSE, after a user pause, or when the cap is reached", () => {
      const off = ready(rebuilt, four());
      off.setSetting("DAILY_SENDS", "12");
      expect(call(off, "pushSettings", { alertEmail: false }).data).toMatchObject({ alertEmail: false, settings: { dailySends: 12 } }); // send settings untouched
      expect(call(off, "getStatus").data.alertEmail).toBe(false);
      bouncePause(off);
      expect(alerts(off)).toHaveLength(0);

      const user = ready(rebuilt, four());
      call(user, "pause");
      tickUntil(user, () => false, 10);
      expect(alerts(user)).toHaveLength(0);

      // The 4th email hits an authorization error and is the 4th send today: the cap of 4 is reached.
      // (Since 1.10.0 Google's quota no longer pauses, so an auth pause stands in.)
      const capped = ready(rebuilt, four());
      capped.setSetting("DAILY_SENDS", "4");
      capped.sendBehaviours.push({ kind: "ok" }, { kind: "ok" }, { kind: "ok" }, { kind: "throw", message: "Authorization is required to perform that action." });
      tickUntil(capped, () => capped.props.get("PAUSED") === "true", 40);
      expect(capped.props.get("PAUSE_REASON")).toBe("auth");
      expect(alerts(capped)).toHaveLength(0);
      expect(capped.logs).toContain("pause alert: cap reached, not sent");
    });

    it("follows an auth pause; a failed alert is logged uncertain and not retried", () => {
      const rt = ready(rebuilt, four());
      rt.sendBehaviours.push({ kind: "throw", message: "Authorization is required to perform that action." }, { kind: "throw", message: "Something odd happened" });
      tickUntil(rt, () => rt.props.get("PAUSED") === "true", 10);
      expect(rt.props.get("PAUSE_REASON")).toBe("auth");
      expect(logCodes(rt)).toEqual(expect.arrayContaining(["queued:auth", "sending:pause_alert", "uncertain:pause_alert"]));
      tickUntil(rt, () => false, 10);
      expect(logCodes(rt).filter((c) => c.endsWith("pause_alert"))).toHaveLength(2);
    });
  });
});

describe("1.5.0: multipart emails, From name, softer opt-out line, account id (deployed 7 Dec 2026, kept as regression tests)", () => {
  const approvedAt = new Date(MONDAY_8AM_NY).toISOString();
  type Reply = { response: { ok: boolean; data?: any; error?: string } };
  const call = (rt: GasRuntime, action: string, payload?: unknown) => (api(rt, action, payload) as Reply).response;
  const LEGACY = "If you'd prefer not to hear from me again, just reply 'no thanks' and I won't contact you further.";

  /** Mon 10:00 New York, DEV_MODE off. */
  function fresh(code: string): GasRuntime {
    const rt = new GasRuntime(code, { startMs: Date.UTC(2026, 10, 16, 15, 0), seed: 31 });
    rt.setUp();
    rt.setSetting("DEV_MODE", "FALSE");
    return rt;
  }
  function sendAll(rt: GasRuntime, n: number) {
    for (let i = 0; i < 60 && rt.sent.filter((m) => m.to !== rt.me).length < n; i++) {
      rt.now += MIN;
      rt.call("strikerTick");
    }
    return rt.sent.filter((m) => m.to !== rt.me);
  }

  it("sends the plain text with a paragraph-only HTML copy and the From name", () => {
    const rt = fresh(rebuilt);
    const items = [item("a", "a@x.example", { fromName: "  Larry   Honrada " }), item("b", "b@x.example", { fromName: "larry@x.example", body: `Hi <b> & co,\n\nLine one\nLine two\n\n${OPT_OUT_LINE}` })];
    expect(call(rt, "addToQueue", { batchId: "b", approvedAt, items }).data).toMatchObject({ added: 2 });
    expect(rt.queueRows().map((r: any) => r.fromName)).toEqual(["Larry Honrada", ""]);
    const [a, b] = sendAll(rt, 2);
    expect(a).toMatchObject({ to: "a@x.example", body: body("a"), name: "Larry Honrada" });
    const esc = (t: string) => t.replace(/'/g, "&#39;");
    expect(a!.htmlBody).toBe(`<p>Hi a,</p>\n<p>${esc("I enjoyed your team's engineering post.")}</p>\n<p>${esc(OPT_OUT_LINE)}</p>\n<p>Best,<br>Sam</p>`);
    // Not a name: no name option, the account's own name is used. HTML is escaped.
    expect(b).not.toHaveProperty("name");
    expect(b!.htmlBody).toBe(`<p>Hi &lt;b&gt; &amp; co,</p>\n<p>Line one<br>Line two</p>\n<p>${OPT_OUT_LINE.replace(/'/g, "&#39;")}</p>`);
  });

  it("requires the new opt-out line or the old one; rows queued with the old one still send", () => {
    const rt = fresh(rebuilt);
    const legacy = item("old", "old@x.example", { body: body("old").replace(OPT_OUT_LINE, LEGACY) });
    const none = item("none", "none@x.example", { body: body("none").replace(OPT_OUT_LINE, "Thanks.") });
    expect(call(rt, "addToQueue", { batchId: "b", approvedAt, items: [item("new", "new@x.example"), legacy, none] }).data).toEqual({
      added: 2,
      duplicates: [],
      rejected: [{ id: "none", reason: "missing_opt_out" }],
    });
    expect(sendAll(rt, 2).map((m) => m.to)).toEqual(["new@x.example", "old@x.example"]);
  });

  it("the test email is multipart too", () => {
    const rt = fresh(rebuilt);
    rt.setSetting("DEV_ALLOWLIST", rt.me);
    expect(call(rt, "sendTestEmail").ok).toBe(true);
    expect(rt.sent.at(-1)!.htmlBody).toMatch(/^<p>/);
    expect(rt.sent.at(-1)).not.toHaveProperty("name");
  });

  it("reports a short hash of its account, never the address; none without the email scope", () => {
    const rt = fresh(rebuilt);
    const data = call(rt, "getStatus").data;
    expect(data.accountId).toBe(createHash("sha256").update(rt.me.toLowerCase()).digest("hex").slice(0, 16));
    expect(JSON.stringify(data)).not.toContain(rt.me);
    const noScope = fresh(rebuilt);
    noScope.missingScopes = ["https://www.googleapis.com/auth/userinfo.email"];
    expect(call(noScope, "getStatus").data).not.toHaveProperty("accountId");
  });
});

describe("1.6.0: deleting a campaign (deployed 9 Dec 2026, kept as regression tests)", () => {
  const approvedAt = new Date(MONDAY_8AM_NY).toISOString();
  type Reply = { response: { ok: boolean; data?: any; error?: string } };
  const call = (rt: GasRuntime, action: string, payload?: unknown) => (api(rt, action, payload) as Reply).response;
  const toOthers = (rt: GasRuntime) => rt.sent.filter((m) => m.to !== rt.me);
  const body = (rt: GasRuntime, tab: string) => rt.sheet(tab)!.data.slice(1).filter((r) => r.some((v) => v !== ""));
  const DAY = 24 * HOUR;

  /** Mon 10:00 New York, DEV_MODE off: c1 = a, b, c; c2 = d. a and b sent, c still waiting; a replied, b opted out. */
  function campaign(code: string): GasRuntime {
    const rt = new GasRuntime(code, { startMs: Date.UTC(2026, 10, 16, 15, 0), seed: 41 });
    rt.setUp();
    rt.setSetting("DEV_MODE", "FALSE");
    const items = [item("a", "a@x.example"), item("b", "b@x.example"), item("c", "c@x.example"), item("d", "d@x.example", { campaignId: "c2" })];
    expect(call(rt, "addToQueue", { batchId: "b", approvedAt, items }).ok).toBe(true);
    for (let i = 0; i < 30 && toOthers(rt).length < 2; i++) {
      rt.now += MIN;
      rt.call("strikerTick");
    }
    expect(toOthers(rt).map((m) => m.to)).toEqual(["a@x.example", "b@x.example"]);
    expect(call(rt, "recordOutcome", { to: "a@x.example", outcome: "replied", action: "add" }).ok).toBe(true);
    expect(call(rt, "recordOutcome", { to: "b@x.example", outcome: "opted_out", action: "add" }).ok).toBe(true);
    return rt;
  }

  it("refuses a request without a campaign, an unknown campaign, and one with an email being sent", () => {
    const rt = campaign(rebuilt);
    for (const p of [undefined, null, [], {}, { campaignId: "" }, { campaignId: "  " }, { campaignId: 7 }, { campaignId: "x".repeat(101) }]) {
      expect(call(rt, "deleteCampaign", p).error).toBe("invalid_campaign_id");
    }
    expect(call(rt, "deleteCampaign", { campaignId: "nope" }).error).toBe("not_found");
    const q = rt.sheet("Queue")!;
    const c = q.data.findIndex((r) => r[0] === "c");
    q.data[c]![8] = "sending";
    expect(call(rt, "deleteCampaign", { campaignId: "c1" }).error).toBe("sending_now");
    expect(rt.queueRows()).toHaveLength(4);
  });

  it("cancels what waits, removes rows, log lines and reply outcomes; keeps who was emailed, opt-outs and recent send lines", () => {
    const rt = campaign(rebuilt);
    const sentToday = call(rt, "getStatus").data.sentToday;
    const r = call(rt, "deleteCampaign", { campaignId: "c1" });
    expect(r).toEqual({
      ok: true,
      data: {
        cancelled: 1,
        removedRows: 3,
        removedLogLines: expect.any(Number),
        keptLogLines: 4, // sending + sent, for a and b
        suppressed: 2,
        forgotten: 0,
        checked: ["a@x.example", "b@x.example", "c@x.example"],
        contacts: [
          { email: "a@x.example", prior: "sent", at: expect.any(String) },
          { email: "b@x.example", excluded: true, prior: "sent", at: expect.any(String) },
        ],
      },
    });
    expect(rt.queueRows().map((x) => x.id)).toEqual(["d"]);
    // Nothing of the campaign's content is left anywhere.
    const sheets = JSON.stringify(rt.snapshot().sheets);
    for (const id of ["a", "b", "c"]) expect(sheets).not.toContain(`Hello from Sam (${id})`);
    expect(body(rt, "SendLog").filter((l) => ["a", "b", "c"].some((id) => l[1] === id)).map((l) => `${l[1]}:${l[3]}`)).toEqual(["a:sending", "a:sent", "b:sending", "b:sent"]);
    expect(body(rt, "Contacted").map((l) => [l[0], l[1]])).toEqual([
      ["a@x.example", "sent"],
      ["b@x.example", "sent"],
    ]);
    expect(body(rt, "Outcomes").map((l) => `${l[1]}:${l[3]}`)).toEqual(["b@x.example:opted_out"]);
    expect(body(rt, "Exclusions").map((l) => l[0])).toEqual(["b@x.example"]);
    // Duplicate prevention and the cap still work.
    expect(call(rt, "checkContacts", { emails: ["a@x.example", "b@x.example", "c@x.example"] }).data.matches).toEqual(r.data.contacts);
    expect(call(rt, "getStatus").data.sentToday).toBe(sentToday);
    expect(call(rt, "listQueue").data.items.map((i: any) => i.id)).toEqual(["d"]);
    // c never goes out; d does.
    for (let i = 0; i < 30; i++) {
      rt.now += MIN;
      rt.call("strikerTick");
    }
    expect(toOthers(rt).map((m) => m.to)).toEqual(["a@x.example", "b@x.example", "d@x.example"]);
  });

  it("removes send lines older than 7 days too", () => {
    const rt = campaign(rebuilt);
    rt.now += 8 * DAY;
    expect(call(rt, "deleteCampaign", { campaignId: "c1" }).data).toMatchObject({ keptLogLines: 0, suppressed: 2 });
    expect(body(rt, "SendLog").filter((l) => ["a", "b", "c"].includes(l[1]!))).toEqual([]);
  });

  it("forgets the addresses when asked (an earlier kept line too), never an opt-out", () => {
    const rt = campaign(rebuilt);
    expect(call(rt, "addToQueue", { batchId: "b2", approvedAt, items: [item("a2", "a@x.example", { campaignId: "c3" })] }).ok).toBe(true);
    // c3's email to a is sent, then c3 is deleted and remembered.
    for (let i = 0; i < 60 && rt.queueRows().find((x) => x.id === "a2")!.status !== "sent"; i++) {
      rt.now += MIN;
      rt.call("strikerTick");
    }
    expect(call(rt, "deleteCampaign", { campaignId: "c3" }).data).toMatchObject({ suppressed: 1 });
    const r = call(rt, "deleteCampaign", { campaignId: "c1", forgetContacts: true });
    expect(r.data).toMatchObject({ suppressed: 0, forgotten: 3, contacts: [{ email: "b@x.example", excluded: true }] });
    expect(r.data.contacts[0]).not.toHaveProperty("prior");
    expect(body(rt, "Contacted")).toEqual([]);
    expect(body(rt, "Exclusions").map((l) => l[0])).toEqual(["b@x.example"]);
    expect(call(rt, "checkContacts", { emails: ["a@x.example", "b@x.example"] }).data.matches).toEqual([{ email: "b@x.example", excluded: true }]);
  });

  it("keeps reply outcomes of an address still in another campaign", () => {
    const rt = campaign(rebuilt);
    expect(call(rt, "addToQueue", { batchId: "b2", approvedAt, items: [item("a2", "a@x.example", { campaignId: "c3" })] }).ok).toBe(true);
    call(rt, "deleteCampaign", { campaignId: "c1" });
    expect(body(rt, "Outcomes").map((l) => `${l[1]}:${l[3]}`)).toEqual(["a@x.example:replied", "b@x.example:opted_out"]);
  });

  it("deletes every row of a full grid (Sheets refuses to delete all non-frozen rows)", () => {
    const rt = campaign(rebuilt);
    call(rt, "deleteCampaign", { campaignId: "c2" });
    const q = rt.sheet("Queue")!;
    q.maxRows = q.getLastRow();
    expect(call(rt, "deleteCampaign", { campaignId: "c1" }).data).toMatchObject({ removedRows: 3 });
    expect(rt.queueRows()).toEqual([]);
    expect(q.data[0]![0]).toBe("id");
  });

  it("syncBounces still finds bounces of a deleted campaign's recent emails", () => {
    const rt = campaign(rebuilt);
    call(rt, "deleteCampaign", { campaignId: "c1" });
    rt.addBounce("Address not found: <a@x.example>.");
    expect(call(rt, "syncBounces").data).toEqual({ added: ["a@x.example"] });
    expect(body(rt, "Exclusions").map((l) => l[0])).toEqual(["b@x.example", "a@x.example"]);
    expect(body(rt, "Outcomes").at(-1)!.slice(1)).toEqual(["a@x.example", "", "bounced", "add", "auto"]);
  });
});

describe("1.7.0: the user's opt-out line and Not now (deployed 9 Dec 2026, kept as regression tests)", () => {
  const approvedAt = new Date(MONDAY_8AM_NY).toISOString();
  type Reply = { response: { ok: boolean; data?: any; error?: string } };
  const call = (rt: GasRuntime, action: string, payload?: unknown) => (api(rt, action, payload) as Reply).response;
  const toOthers = (rt: GasRuntime) => rt.sent.filter((m) => m.to !== rt.me);
  const MINE = "If now isn't a good time, just reply and I won't write again.";
  const mine = (id: string, to: string, over: Record<string, unknown> = {}) => item(id, to, { body: body(id).replace(OPT_OUT_LINE, MINE), optOutLine: MINE, ...over });

  function fresh(code: string): GasRuntime {
    const rt = new GasRuntime(code, { startMs: Date.UTC(2026, 10, 16, 15, 0), seed: 51 });
    rt.setUp();
    rt.setSetting("DEV_MODE", "FALSE");
    return rt;
  }
  function sendAll(rt: GasRuntime, n: number) {
    for (let i = 0; i < 60 && toOthers(rt).length < n; i++) {
      rt.now += MIN;
      rt.call("strikerTick");
    }
    return toOthers(rt);
  }

  it("queues and sends a body with the user's own line, stored on the row", () => {
    const rt = fresh(rebuilt);
    expect(call(rt, "addToQueue", { batchId: "b", approvedAt, items: [mine("a", "a@x.example", { optOutLine: `  ${MINE}  ` })] }).data).toMatchObject({ added: 1 });
    expect(rt.queueRows()[0]!.optOutLine).toBe(MINE);
    expect(sendAll(rt, 1)[0]!.body).toContain(MINE);
  });

  it("built-in lines still work, with or without a custom line; a body with neither is refused", () => {
    const rt = fresh(rebuilt);
    const items = [
      item("old", "old@x.example"), // the 1.5.0 line, no custom line (an older extension)
      item("def", "def@x.example", { body: body("def").replace(OPT_OUT_LINE, DEFAULT_OPT_OUT_LINE), optOutLine: MINE }),
      item("none", "none@x.example", { body: body("none").replace(OPT_OUT_LINE, "Thanks."), optOutLine: MINE }),
      item("bad", "bad@x.example", { optOutLine: "line one\nline two" }),
      item("fake", "fake@x.example", { body: body("fake").replace(OPT_OUT_LINE, "Best,"), optOutLine: "Best," }),
    ];
    expect(call(rt, "addToQueue", { batchId: "b", approvedAt, items }).data).toEqual({
      added: 3,
      duplicates: [],
      rejected: [
        { id: "none", reason: "missing_opt_out" },
        { id: "bad", reason: "invalid_opt_out_line" },
      ],
    });
    // "Best," passes the hard rules: it's the user's own line, shown in Profile with a warning.
    expect(sendAll(rt, 3).map((m) => m.to)).toEqual(["old@x.example", "def@x.example", "fake@x.example"]);
  });

  it("the row's line is in the content hash: changing it in the Sheet holds the email", () => {
    const rt = fresh(rebuilt);
    call(rt, "addToQueue", { batchId: "b", approvedAt, items: [mine("a", "a@x.example")] });
    const q = rt.sheet("Queue")!;
    const col = q.data[0]!.indexOf("optOutLine");
    q.data[1]![col] = "Something else entirely.";
    for (let i = 0; i < 10; i++) {
      rt.now += MIN;
      rt.call("strikerTick");
    }
    expect(toOthers(rt)).toEqual([]);
    expect(rt.queueRows()[0]).toMatchObject({ status: "skipped", statusReason: "content_changed" });
  });

  it("editing a queued email keeps its own line as accepted", () => {
    const rt = fresh(rebuilt);
    call(rt, "addToQueue", { batchId: "b", approvedAt, items: [mine("a", "a@x.example")] });
    expect(call(rt, "editQueued", { id: "a", subject: "New", body: `Hi,\n\nNew text.\n\n${MINE}` }).ok).toBe(true);
    expect(call(rt, "editQueued", { id: "a", subject: "New", body: "Hi,\n\nNo line." }).error).toBe("missing_opt_out");
    expect(sendAll(rt, 1)[0]).toMatchObject({ subject: "New" });
  });

  it("Not now: marks replied too, adds no exclusion, and checkContacts reports when and the latest email", () => {
    const rt = fresh(rebuilt);
    call(rt, "addToQueue", { batchId: "b", approvedAt, items: [item("a", "a@x.example")] });
    sendAll(rt, 1);
    const sentAt = rt.queueRows()[0]!.sentAt;
    rt.now += HOUR;
    const r = call(rt, "recordOutcome", { to: "a@x.example", outcome: "not_now", action: "add" });
    const at = new Date(rt.now).toISOString();
    expect(r.data).toEqual({ outcomes: { to: "a@x.example", outcomes: ["replied", "not_now"], at, notNowAt: at }, excluded: [], skipped: 0 });
    expect(rt.sheet("Exclusions")!.data.slice(1).filter((x) => x.some((v) => v !== ""))).toEqual([]);
    expect(call(rt, "checkContacts", { emails: ["a@x.example"] }).data.matches).toEqual([{ email: "a@x.example", prior: "sent", at: sentAt, notNowAt: at, latestAt: sentAt }]);
    expect(call(rt, "listQueue").data.outcomes).toEqual([{ to: "a@x.example", outcomes: ["replied", "not_now"], at, notNowAt: at }]);
    // Unmarking Replied removes Not now too; then nothing about it is reported.
    call(rt, "recordOutcome", { to: "a@x.example", outcome: "replied", action: "remove" });
    expect(call(rt, "checkContacts", { emails: ["a@x.example"] }).data.matches).toEqual([{ email: "a@x.example", prior: "sent", at: sentAt }]);
  });

  it("Not now survives deleting the campaign (it carries the cooldown); replies of that address go", () => {
    const rt = fresh(rebuilt);
    call(rt, "addToQueue", { batchId: "b", approvedAt, items: [item("a", "a@x.example")] });
    sendAll(rt, 1);
    call(rt, "recordOutcome", { to: "a@x.example", outcome: "not_now", action: "add" });
    call(rt, "deleteCampaign", { campaignId: "c1" });
    const m = call(rt, "checkContacts", { emails: ["a@x.example"] }).data.matches;
    expect(m).toEqual([{ email: "a@x.example", prior: "sent", at: expect.any(String), notNowAt: expect.any(String), latestAt: expect.any(String) }]);
    expect(rt.sheet("Outcomes")!.data.slice(1).map((x) => x[3])).toEqual(["not_now"]);
  });
});

describe("1.8.0: Send now (deployed 9 Dec 2026, kept as regression tests)", () => {
  const approvedAt = new Date(MONDAY_8AM_NY).toISOString();
  type Reply = { response: { ok: boolean; data?: any; error?: string } };
  const call = (rt: GasRuntime, action: string, payload?: unknown) => (api(rt, action, payload) as Reply).response;
  const toOthers = (rt: GasRuntime) => rt.sent.filter((m) => m.to !== rt.me);
  /** Midnight in Tokyo while it's 10:00 in New York: outside the window. */
  const night = (id: string) => item(id, `${id}@tokyo.example`, { recipientTimeZone: "Asia/Tokyo" });
  /** Monday 16 Nov 2026, 10:00 in New York. */
  const START = Date.UTC(2026, 10, 16, 15, 0);

  function fresh(code: string): GasRuntime {
    const rt = new GasRuntime(code, { startMs: START, seed: 61 });
    rt.setUp();
    rt.setSetting("DEV_MODE", "FALSE");
    rt.setSetting("GAP_MIN", "20");
    rt.setSetting("GAP_MAX", "30");
    return rt;
  }
  function run(rt: GasRuntime, minutes: number) {
    for (let i = 0; i < minutes; i++) {
      rt.now += MIN;
      rt.call("strikerTick");
    }
  }
  const sentAt = (rt: GasRuntime, to: string) => toOthers(rt).find((m) => m.to === to)?.date;

  it("skips the window and the random gap: first on the next tick, then exactly 5 minutes apart; scheduled rows resume right after", () => {
    const rt = fresh(rebuilt);
    call(rt, "addToQueue", { batchId: "b", approvedAt, items: [night("n1"), night("n2"), night("n3"), item("s1", "s1@ny.example")] });
    // Without Send now the New York row goes first and the Tokyo ones wait for their morning.
    const r = call(rt, "sendNow", { ids: ["n2", "n1"] });
    expect(r.data).toMatchObject({ marked: ["n1", "n2"], overCap: [], notPending: [] });
    expect(r.data.items.map((i: any) => [i.id, i.sendNowAt])).toEqual([
      ["n1", new Date(START).toISOString()],
      ["n2", new Date(START).toISOString()],
    ]);
    run(rt, 30);
    const t1 = sentAt(rt, "n1@tokyo.example")!;
    expect(t1).toBe(START + MIN);
    expect(sentAt(rt, "n2@tokyo.example")).toBe(t1 + 5 * MIN);
    // The unselected New York row keeps its normal schedule and goes 5 minutes after the last Send now.
    expect(sentAt(rt, "s1@ny.example")).toBe(t1 + 10 * MIN);
    // n3 wasn't selected: still waiting for Tokyo's window.
    expect(sentAt(rt, "n3@tokyo.example")).toBeUndefined();
    // The next normal email waits the random gap again (20–30 minutes here).
    expect(rt.queueRows().map((q) => [q.id, q.status])).toEqual([
      ["n1", "sent"],
      ["n2", "sent"],
      ["n3", "queued"],
      ["s1", "sent"],
    ]);
  });

  it("shows the next Send now email as scheduled at the end of the minimum gap after the last send", () => {
    const rt = fresh(rebuilt);
    call(rt, "addToQueue", { batchId: "b", approvedAt, items: [item("s1", "s1@ny.example")] });
    run(rt, 1);
    const t0 = sentAt(rt, "s1@ny.example")!;
    call(rt, "addToQueue", { batchId: "b2", approvedAt, items: [night("n1")] });
    call(rt, "sendNow", { ids: ["n1"] });
    run(rt, 1);
    expect(rt.queueRows()[1]).toMatchObject({ status: "scheduled", scheduledAt: new Date(t0 + 5 * MIN).toISOString() });
    expect(call(rt, "getStatus").data.idleReason).toBe("waiting for gap");
    run(rt, 10);
    // Not the stored 20–30 minute gap: the 5-minute minimum after the last send.
    expect(sentAt(rt, "n1@tokyo.example")).toBe(t0 + 5 * MIN);
  });

  it("respects the daily cap: rows over today's room stay on the normal schedule", () => {
    const rt = fresh(rebuilt);
    rt.setSetting("DAILY_SENDS", "3");
    call(rt, "addToQueue", { batchId: "b", approvedAt, items: [item("s1", "s1@ny.example"), night("n1"), night("n2"), night("n3")] });
    run(rt, 1); // s1 goes: 2 left today
    const r = call(rt, "sendNow", { ids: ["n1", "n2", "n3", "s1", "nope"] });
    expect(r.data).toMatchObject({ marked: ["n1", "n2"], overCap: ["n3"], notPending: ["s1", "nope"] });
    // Marking again counts the ones already marked, never more.
    expect(call(rt, "sendNow", { ids: ["n3"] }).data).toMatchObject({ marked: [], overCap: ["n3"] });
    run(rt, 60);
    expect(toOthers(rt).map((m) => m.to)).toEqual(["s1@ny.example", "n1@tokyo.example", "n2@tokyo.example"]);
    expect(call(rt, "getStatus").data).toMatchObject({ sentToday: 3, idleReason: "cap reached" });
  });

  it("is refused while paused, and a pause stops marked rows", () => {
    const rt = fresh(rebuilt);
    call(rt, "addToQueue", { batchId: "b", approvedAt, items: [night("n1")] });
    call(rt, "pause");
    expect(call(rt, "sendNow", { ids: ["n1"] }).error).toBe("paused");
    call(rt, "resume");
    call(rt, "sendNow", { ids: ["n1"] });
    call(rt, "pause");
    run(rt, 20);
    expect(toOthers(rt)).toEqual([]);
  });

  it("still runs every check: do-not-contact list, DEV_MODE allowlist, edited content, opt-out line", () => {
    const rt = fresh(rebuilt);
    call(rt, "addToQueue", { batchId: "b", approvedAt, items: [night("ex"), night("dev"), night("edit"), night("ok")] });
    call(rt, "sendNow", { ids: ["ex", "dev", "edit", "ok"] });
    call(rt, "addExclusion", { value: "ex@tokyo.example" });
    rt.setSetting("DEV_MODE", "TRUE");
    rt.setSetting("DEV_ALLOWLIST", "ok@tokyo.example, edit@tokyo.example");
    rt.setQueueCell(2, "body", "Changed in the Sheet");
    run(rt, 30);
    expect(toOthers(rt).map((m) => m.to)).toEqual(["ok@tokyo.example"]);
    expect(rt.queueRows().map((q) => [q.id, q.status, q.statusReason])).toEqual([
      ["ex", "skipped", "excluded"],
      ["dev", "skipped", "skipped: not in dev allowlist"],
      ["edit", "skipped", "content_changed"],
      ["ok", "sent", ""],
    ]);
  });

  it("Undo puts unsent rows back on the normal schedule", () => {
    const rt = fresh(rebuilt);
    call(rt, "addToQueue", { batchId: "b", approvedAt, items: [night("n1"), night("n2")] });
    call(rt, "sendNow", { ids: ["n1", "n2"] });
    run(rt, 2); // n1 sent, n2 scheduled
    const r = call(rt, "undoSendNow", { ids: ["n1", "n2", "x"] });
    expect(r.data).toMatchObject({ undone: ["n2"], notPending: ["n1", "x"] });
    expect(r.data.items[0]).toMatchObject({ id: "n2", status: "queued", scheduledAt: "", sendNowAt: "" });
    run(rt, 30);
    expect(toOthers(rt).map((m) => m.to)).toEqual(["n1@tokyo.example"]);
    expect(call(rt, "listQueue").data.items.map((i: any) => i.sendNowAt)).toEqual(["", ""]);
    expect(rt.sheet("SendLog")!.data.filter((l) => l[4] === "send_now_undone").length).toBe(1);
  });

  it("a mark applies only on the day it was made: the next day the row is back on the normal schedule", () => {
    const rt = fresh(rebuilt);
    call(rt, "addToQueue", { batchId: "b", approvedAt, items: [night("n1")] });
    call(rt, "sendNow", { ids: ["n1"] });
    call(rt, "pause");
    rt.now += 14 * HOUR; // Tuesday 00:00 in New York, 14:00 in Tokyo: inside Tokyo's window
    expect(call(rt, "listQueue").data.items[0].sendNowAt).toBe("");
    rt.now = Date.UTC(2026, 10, 17, 9, 0); // Tuesday 04:00 NY, 18:00 Tokyo: outside both
    call(rt, "resume");
    run(rt, 40);
    expect(toOthers(rt)).toEqual([]);
  });

  it("rejects bad requests", () => {
    const rt = fresh(rebuilt);
    expect(call(rt, "sendNow", {}).error).toBe("invalid_ids");
    expect(call(rt, "sendNow", { ids: [] }).error).toBe("invalid_ids");
    expect(call(rt, "sendNow", { ids: [3] }).error).toBe("invalid_ids");
    expect(call(rt, "sendNow", { ids: Array.from({ length: 201 }, (_, i) => `i${i}`) }).error).toBe("too_many_ids");
    expect(call(rt, "undoSendNow", "x").error).toBe("invalid_ids");
  });
});

describe("1.9.0: daily range, hard maximum 70 (deployed 9 Dec 2026, kept as regression tests)", () => {
  const approvedAt = new Date(MONDAY_8AM_NY).toISOString();
  type Reply = { response: { ok: boolean; data?: any; error?: string } };
  const call = (rt: GasRuntime, action: string, payload?: unknown) => (api(rt, action, payload) as Reply).response;
  const toOthers = (rt: GasRuntime) => rt.sent.filter((m) => m.to !== rt.me);
  const setting = (rt: GasRuntime, key: string) => rt.sheet("Settings")!.data.find((r) => r[0] === key)?.[1];
  /** Monday 16 Nov 2026, 09:00 in New York. */
  const START = Date.UTC(2026, 10, 16, 14, 0);
  const DAY = 24 * HOUR;

  function fresh(code: string, cells: Record<string, string> = {}): GasRuntime {
    const rt = new GasRuntime(code, { startMs: START, seed: 71 });
    rt.setUp();
    rt.setSetting("DEV_MODE", "FALSE");
    for (const [k, v] of Object.entries(cells)) rt.setSetting(k, v);
    return rt;
  }
  const queue = (rt: GasRuntime, n: number, prefix = "r") =>
    call(rt, "addToQueue", { batchId: `b${prefix}`, approvedAt, items: Array.from({ length: n }, (_, i) => item(`${prefix}${i}`, `${prefix}${i}@x.example`)) });
  function runDay(rt: GasRuntime) {
    for (let i = 0; i < 8 * 60; i++) {
      rt.now += MIN;
      rt.call("strikerTick");
    }
  }

  it("allows up to 70 a day", () => {
    const rt = fresh(rebuilt, { DAILY_SENDS: "60", DAILY_SENDS_MIN: "60" });
    expect(call(rt, "getStatus").data.dailyCap).toBe(60);
    expect(call(fresh(rebuilt, { DAILY_SENDS: "500", DAILY_SENDS_MIN: "500" }), "getStatus").data.dailyCap).toBe(70);
  });

  it("min = max is a fixed number, and a Sheet without DAILY_SENDS_MIN keeps its fixed DAILY_SENDS (e.g. 20 / 20)", () => {
    const rt = fresh(rebuilt, { DAILY_SENDS: "20" });
    const s = rt.sheet("Settings")!;
    s.data = s.data.filter((r) => r[0] !== "DAILY_SENDS_MIN"); // a Sheet set up before 1.9.0
    expect(call(rt, "getStatus").data).toMatchObject({ dailyCap: 20, settings: { dailySends: 20, dailySendsMin: 20 } });
    queue(rt, 25);
    runDay(rt);
    expect(toOthers(rt)).toHaveLength(20);
    expect(call(rt, "getStatus").data).toMatchObject({ sentToday: 20, idleReason: "cap reached" });
  });

  it("each day picks a total in the range, fixed for that day; the sender stops there", () => {
    const rt = fresh(rebuilt, { DAILY_SENDS_MIN: "3", DAILY_SENDS: "8" });
    const caps: number[] = [];
    for (let d = 0; d < 12; d++) {
      const at = START + d * DAY;
      rt.now = at;
      const first = call(rt, "getStatus").data.dailyCap;
      rt.now = at + 6 * HOUR;
      expect(call(rt, "getStatus").data.dailyCap).toBe(first); // fixed within the day
      caps.push(first);
    }
    expect(caps.every((c) => c >= 3 && c <= 8)).toBe(true);
    expect(new Set(caps).size).toBeGreaterThan(1);
    // The seed is made once and kept.
    const seed = rt.props.get("DAILY_SEED");
    expect(seed).toBeTruthy();
    call(rt, "getStatus");
    expect(rt.props.get("DAILY_SEED")).toBe(seed);

    rt.now = START;
    const today = call(rt, "getStatus").data.dailyCap;
    queue(rt, 12);
    runDay(rt);
    expect(toOthers(rt)).toHaveLength(today);
  });

  it("Send now and the test email count against today's total", () => {
    const rt = fresh(rebuilt, { DAILY_SENDS_MIN: "2", DAILY_SENDS: "2" });
    queue(rt, 3);
    expect(call(rt, "sendNow", { ids: ["r0", "r1", "r2"] }).data).toMatchObject({ marked: ["r0", "r1"], overCap: ["r2"] });
    runDay(rt);
    expect(call(rt, "sendTestEmail").error).toBe("cap_reached");
  });

  it("pushSettings writes the range; an older extension's dailySends alone gives a fixed number", () => {
    const rt = fresh(rebuilt);
    expect(call(rt, "pushSettings", { dailySends: 70, dailySendsMin: 40 }).data.settings).toMatchObject({ dailySends: 70, dailySendsMin: 40 });
    expect([setting(rt, "DAILY_SENDS_MIN"), setting(rt, "DAILY_SENDS")]).toEqual(["40", "70"]);
    expect(call(rt, "pushSettings", { dailySends: 25 }).data.settings).toMatchObject({ dailySends: 25, dailySendsMin: 25 });
  });
});

describe("1.10.0: rolling cap, Google's limit, lighter idle check, archive, Sheet menu pause (deployed 9 Dec 2026, kept as regression tests)", () => {
  const approvedAt = new Date(MONDAY_8AM_NY).toISOString();
  type Reply = { response: { ok: boolean; data?: any; error?: string } };
  const call = (rt: GasRuntime, action: string, payload?: unknown) => (api(rt, action, payload) as Reply).response;
  const toOthers = (rt: GasRuntime) => rt.sent.filter((m) => m.to !== rt.me);
  const QUOTA = "Service invoked too many times for one day: email.";
  /** Monday 16 Nov 2026, 09:00 in New York. */
  const START = Date.UTC(2026, 10, 16, 14, 0);
  const DAY = 24 * HOUR;

  function fresh(code: string, cells: Record<string, string> = {}, seed = 101): GasRuntime {
    const rt = new GasRuntime(code, { startMs: START, seed });
    rt.setUp();
    rt.setSetting("DEV_MODE", "FALSE");
    for (const [k, v] of Object.entries(cells)) rt.setSetting(k, v);
    return rt;
  }
  const queue = (rt: GasRuntime, n: number, prefix = "r", over: Record<string, unknown> = {}) =>
    call(rt, "addToQueue", {
      batchId: `b${prefix}`,
      approvedAt,
      items: Array.from({ length: n }, (_, i) => item(`${prefix}${i}`, `${prefix}${i}@x.example`, over)),
    });
  function minutes(rt: GasRuntime, n: number, each?: () => void) {
    for (let i = 0; i < n; i++) {
      rt.now += MIN;
      each?.();
      rt.call("strikerTick");
    }
  }

  describe("lighter idle check", () => {
    it("sends at exactly the same times as running in full every minute", { timeout: 180_000 }, () => {
      for (const seed of [1, 2]) {
        const light = fresh(rebuilt, { DAILY_SENDS: "12", DAILY_SENDS_MIN: "12", GAP_MIN_MINUTES: "5", GAP_MAX_MINUTES: "20" }, seed);
        const full = fresh(rebuilt, { DAILY_SENDS: "12", DAILY_SENDS_MIN: "12", GAP_MIN_MINUTES: "5", GAP_MAX_MINUTES: "20" }, seed);
        light.now = full.now = START - 2 * HOUR; // before the window opens
        queue(light, 30);
        queue(full, 30);
        const days = 36 * 60;
        minutes(light, days);
        minutes(full, days, () => full.props.delete("NEXT_RUN_AT"));
        const times = (rt: GasRuntime) => toOthers(rt).map((m) => `${m.to} ${new Date(m.date).toISOString()}`);
        expect(times(light).length).toBeGreaterThan(20);
        expect(times(light)).toEqual(times(full));
      }
    });

    it("idle runs only read the wake time; full runs happen at least every 15 minutes and record the last run", () => {
      const rt = fresh(rebuilt);
      rt.now = START + 9 * HOUR; // 18:00 New York, window closed
      queue(rt, 2);
      const full: number[] = [];
      for (let i = 0; i < 120; i++) {
        rt.now += MIN;
        const before = rt.props.get("LAST_RUN_AT");
        rt.call("strikerTick");
        if (rt.props.get("LAST_RUN_AT") !== before) full.push(rt.now);
      }
      expect(full.length).toBeGreaterThanOrEqual(8);
      expect(full.length).toBeLessThanOrEqual(10);
      for (let i = 1; i < full.length; i++) expect(full[i]! - full[i - 1]!).toBeLessThanOrEqual(15 * MIN);
      expect(call(rt, "getStatus").data.lastRunAt).toBe(new Date(full.at(-1)!).toISOString());
    });

    it("an action from the extension makes the next tick a full one", () => {
      const rt = fresh(rebuilt);
      rt.now = START + 9 * HOUR;
      minutes(rt, 1);
      expect(Number(rt.props.get("NEXT_RUN_AT"))).toBeGreaterThan(rt.now);
      call(rt, "getStatus"); // read-only: keeps the wake time
      expect(rt.props.has("NEXT_RUN_AT")).toBe(true);
      call(rt, "addExclusion", { value: "@nope.example" });
      expect(rt.props.has("NEXT_RUN_AT")).toBe(false);
    });

    it("Send now still goes out within a minute", () => {
      const rt = fresh(rebuilt);
      rt.now = START + 9 * HOUR; // outside the window
      queue(rt, 1);
      minutes(rt, 3);
      expect(call(rt, "sendNow", { ids: ["r0"] }).ok).toBe(true);
      minutes(rt, 1);
      expect(toOthers(rt)).toHaveLength(1);
    });

    it("an edit made directly in the Sheet is picked up within 15 minutes", () => {
      const rt = fresh(rebuilt);
      queue(rt, 1);
      rt.props.set("NEXT_SEND_AT", String(rt.now + 3 * HOUR)); // in the window, waiting for a long gap
      minutes(rt, 2);
      expect(rt.queueRows()[0]!.status).toBe("scheduled");
      rt.setQueueCell(0, "subject", "#REF!");
      let at = 0;
      for (let i = 0; i < 16 && !at; i++) {
        minutes(rt, 1);
        if (rt.queueRows()[0]!.status === "skipped") at = i + 1;
      }
      expect(at).toBeGreaterThan(0);
    });
  });

  describe("rolling 24-hour cap", () => {
    it("counts the last 24 hours, so a late Send now batch delays the next morning", () => {
      const rt = fresh(rebuilt, { DAILY_SENDS: "5", DAILY_SENDS_MIN: "5", GAP_MIN_MINUTES: "5", GAP_MAX_MINUTES: "5" });
      queue(rt, 10);
      rt.now = START + 7 * HOUR; // 16:00 New York, Monday
      expect(call(rt, "sendNow", { ids: ["r0", "r1", "r2", "r3", "r4"] }).data.marked).toHaveLength(5);
      minutes(rt, 50);
      expect(toOthers(rt)).toHaveLength(5);
      rt.now = START + DAY; // Tuesday 09:00: a new calendar day, but 5 went out in the last 24 hours (Monday 16:0x–16:2x)
      minutes(rt, 60);
      expect(toOthers(rt)).toHaveLength(5);
      const status = call(rt, "getStatus").data;
      expect(status).toMatchObject({ sentToday: 5, idleReason: "cap reached" });
      const frees = Date.parse(status.capFreesAt);
      expect(frees).toBe(toOthers(rt)[0]!.date + DAY);
      rt.now = frees - 2 * MIN;
      minutes(rt, 4);
      expect(toOthers(rt)).toHaveLength(6);
    });

    it("no 24 hours ever hold more than the cap", { timeout: 120_000 }, () => {
      const rt = fresh(rebuilt, { DAILY_SENDS: "8", DAILY_SENDS_MIN: "3", GAP_MIN_MINUTES: "5", GAP_MAX_MINUTES: "9" });
      queue(rt, 60, "r", { recipientTimeZone: "Pacific/Auckland" });
      queue(rt, 60, "s", { recipientTimeZone: "America/Los_Angeles" });
      minutes(rt, 3 * 24 * 60);
      const dates = toOthers(rt).map((m) => m.date);
      expect(dates.length).toBeGreaterThan(15);
      for (const d of dates) expect(dates.filter((x) => x > d - DAY && x <= d).length).toBeLessThanOrEqual(8);
    });
  });

  describe("Google's daily limit", () => {
    it("holds sending for an hour without pausing or alerting, then retries after checking Sent", () => {
      const rt = fresh(rebuilt);
      queue(rt, 2);
      rt.sendBehaviours.push({ kind: "throw", message: QUOTA });
      minutes(rt, 2);
      expect(rt.props.get("PAUSED")).not.toBe("true");
      expect(rt.queueRows()[0]).toMatchObject({ status: "queued", attempts: "1" });
      const status = call(rt, "getStatus").data;
      expect(status).toMatchObject({ paused: false, idleReason: "google limit" });
      expect(Date.parse(status.googleLimitUntil)).toBe(rt.now - MIN + HOUR);
      expect(rt.sent.filter((m) => m.subject === "Striker paused sending")).toHaveLength(0);
      minutes(rt, 55);
      expect(toOthers(rt)).toHaveLength(0);
      rt.gmailQueries.length = 0;
      minutes(rt, 10);
      expect(toOthers(rt)[0]!.to).toBe("r0@x.example");
      expect(rt.gmailQueries.some((q) => q.startsWith("in:sent to:r0@x.example"))).toBe(true); // NFR09 before the retry
      expect(call(rt, "getStatus").data.googleLimitUntil).toBeNull();
    });

    it("the test email reports it; like any attempt, it counts toward the cap", () => {
      const rt = fresh(rebuilt);
      rt.sendBehaviours.push({ kind: "throw", message: QUOTA });
      expect(call(rt, "sendTestEmail")).toEqual({ ok: false, error: "google_limit" });
      expect(call(rt, "sendTestEmail")).toEqual({ ok: false, error: "google_limit" }); // held, not tried again
      expect(rt.sent).toHaveLength(0);
      expect(call(rt, "getStatus").data).toMatchObject({ sentToday: 1, idleReason: "google limit" });
      expect(rt.sheet("SendLog")!.data.slice(1).map((r) => r[3])).toEqual(["sending", "failed"]);
    });
  });

  describe("QueueArchive", () => {
    function withOldRows() {
      const rt = fresh(rebuilt, { DAILY_SENDS: "10", DAILY_SENDS_MIN: "10", GAP_MIN_MINUTES: "5", GAP_MAX_MINUTES: "5" });
      queue(rt, 3, "s", { campaignId: "old" });
      queue(rt, 2, "c", { campaignId: "gone" });
      call(rt, "cancel", { campaignId: "gone" });
      minutes(rt, 20);
      expect(toOthers(rt)).toHaveLength(3);
      queue(rt, 1, "p", { campaignId: "new" });
      call(rt, "pause"); // p0 stays queued: pending rows are never archived
      return rt;
    }

    it("moves sent and cancelled rows older than 14 days, once a day, and keeps them readable", () => {
      const rt = withOldRows();
      rt.now += 13 * DAY;
      minutes(rt, 30);
      expect(rt.sheet("QueueArchive")!.data.length).toBe(1); // header only: not old enough
      rt.now += 2 * DAY;
      rt.props.delete("NEXT_RUN_AT");
      minutes(rt, 1);
      const archived = rt.sheet("QueueArchive")!.data.slice(1).map((r) => r[0]);
      expect(archived.sort()).toEqual(["c0", "c1", "s0", "s1", "s2"]);
      expect(rt.queueRows().map((r) => r.id)).toEqual(["p0"]);
      expect(rt.logs.filter((l) => l.startsWith("archived"))).toEqual(["archived 5 rows"]);
      minutes(rt, 30);
      expect(rt.logs.filter((l) => l.startsWith("archived"))).toHaveLength(1);
      // Still readable everywhere history is read.
      expect(call(rt, "listQueue").data.items.map((i: { id: string }) => i.id).sort()).toEqual(["c0", "c1", "p0", "s0", "s1", "s2"]);
      expect(call(rt, "getStatus").data.counts).toMatchObject({ sent: 3, skipped: 2 });
      expect(call(rt, "getQueueItem", { id: "s0" }).data.to).toBe("s0@x.example");
      expect(call(rt, "addToQueue", { batchId: "again", approvedAt, items: [item("s0", "s0@x.example")] }).data.duplicates).toEqual(["s0"]);
      const checked = call(rt, "checkContacts", { emails: ["s1@x.example"] }).data;
      expect(checked.matches).toEqual([expect.objectContaining({ email: "s1@x.example" })]);
    });

    it("Restore brings an archived cancelled row back to the Queue; deleting a campaign clears both tabs", () => {
      const rt = withOldRows();
      rt.now += 15 * DAY;
      minutes(rt, 1);
      expect(rt.sheet("QueueArchive")!.data.length).toBe(6);
      expect(call(rt, "restoreQueued", { id: "c0" }).data).toMatchObject({ id: "c0", status: "queued" });
      expect(rt.queueRows().map((r) => r.id)).toContain("c0");
      expect(rt.sheet("QueueArchive")!.data.slice(1).map((r) => r[0])).not.toContain("c0");
      expect(call(rt, "retryFailed", { id: "s0" }).error).toBe("not_retryable"); // archived row left alone
      expect(rt.sheet("QueueArchive")!.data.slice(1).map((r) => r[0])).toContain("s0");
      expect(call(rt, "deleteCampaign", { campaignId: "old" }).data.removedRows).toBe(3);
      expect(rt.sheet("QueueArchive")!.data.slice(1).map((r) => r[0])).toEqual(["c1"]);
    });
  });

  describe("Sheet menu: Pause sending and Resume sending", () => {
    it("are in the menu and work like the extension's buttons", () => {
      const rt = fresh(rebuilt);
      rt.call("onOpen");
      expect(JSON.stringify(rt.menus)).toContain("Pause sending");
      expect(JSON.stringify(rt.menus)).toContain("Resume sending");
      queue(rt, 3);
      rt.call("strikerPause");
      expect(call(rt, "getStatus").data).toMatchObject({ paused: true, pauseReason: "user" });
      minutes(rt, 30);
      expect(toOthers(rt)).toHaveLength(0);
      rt.call("strikerResume");
      expect(call(rt, "getStatus").data.paused).toBe(false);
      expect(Number(rt.props.get("NEXT_SEND_AT"))).toBeGreaterThanOrEqual(rt.now + 5 * MIN); // the gap restarts
      minutes(rt, 30);
      expect(toOthers(rt).length).toBeGreaterThan(0);
      expect(JSON.stringify(rt.alerts)).toContain("sending paused");
    });

    it("Resume says so when nothing is paused", () => {
      const rt = fresh(rebuilt);
      rt.call("strikerResume");
      expect(JSON.stringify(rt.alerts.at(-1))).toContain("isn't paused");
    });
  });
});

describe("1.11.0: a test of the user's draft (deployed 9 Dec 2026, kept as regression tests)", () => {
  type Reply = { response: { ok: boolean; data?: any; error?: string } };
  const call = (rt: GasRuntime, action: string, payload?: unknown) => (api(rt, action, payload) as Reply).response;
  function fresh(code: string): GasRuntime {
    const rt = new GasRuntime(code, { startMs: MONDAY_8AM_NY, seed: 7 });
    rt.setUp();
    return rt;
  }
  const draft = { subject: "Backend role at Acme", body: "Hi Ann,\n\nI build streaming systems.\n\nBest,\nJane" };

  it("sends the draft to the owner only, as [Test], with the opt-out line added", () => {
    const rt = fresh(rebuilt);
    expect(call(rt, "sendTestEmail", { ...draft, to: "someone@else.example" }).ok).toBe(true);
    expect(rt.sent).toHaveLength(1);
    expect(rt.sent[0]!.to).toBe(rt.me);
    expect(rt.sent[0]!.subject).toBe("[Test] Backend role at Acme");
    expect(rt.sent[0]!.body).toContain("I build streaming systems.");
    expect(rt.sent[0]!.body).toContain(DEFAULT_OPT_OUT_LINE);
  });

  it("refuses an unsafe or empty draft before sending or logging anything", () => {
    const rt = fresh(rebuilt);
    expect(call(rt, "sendTestEmail", { subject: "=HYPERLINK(1)", body: "x" }).error).toBe("invalid_test_email");
    expect(call(rt, "sendTestEmail", { subject: "Hi", body: "" }).error).toBe("invalid_test_email");
    expect(rt.sent).toHaveLength(0);
  });

  it("still counts toward the 3 tests a day", () => {
    const rt = fresh(rebuilt);
    for (let i = 0; i < 3; i++) expect(call(rt, "sendTestEmail", draft).ok).toBe(true);
    expect(call(rt, "sendTestEmail", draft).error).toBe("test_limit_reached");
  });
});

describe("1.12.0: the opt-out line turned off (deployed 9 Dec 2026, kept as regression tests)", () => {
  const approvedAt = new Date(MONDAY_8AM_NY).toISOString();
  type Reply = { response: { ok: boolean; data?: any; error?: string } };
  const call = (rt: GasRuntime, action: string, payload?: unknown) => (api(rt, action, payload) as Reply).response;
  const toOthers = (rt: GasRuntime) => rt.sent.filter((m) => m.to !== rt.me);
  const off = (id: string, to: string, over: Record<string, unknown> = {}) => item(id, to, { body: body(id).replace(OPT_OUT_LINE, "Best,\nJane"), optOutLine: OPT_OUT_OFF, ...over });
  function fresh(code: string): GasRuntime {
    const rt = new GasRuntime(code, { startMs: Date.UTC(2026, 10, 16, 15, 0), seed: 52 });
    rt.setUp();
    rt.setSetting("DEV_MODE", "FALSE");
    return rt;
  }
  function sendAll(rt: GasRuntime, n: number) {
    for (let i = 0; i < 60 && toOthers(rt).length < n; i++) {
      rt.now += MIN;
      rt.call("strikerTick");
    }
    return toOthers(rt);
  }

  it("queues and sends a body without any opt-out line", () => {
    const rt = fresh(rebuilt);
    expect(call(rt, "addToQueue", { batchId: "b", approvedAt, items: [off("a", "a@x.example")] }).data).toMatchObject({ added: 1, rejected: [] });
    // Stored as text: the Sheet cell gets the usual leading apostrophe, which reading removes.
    expect(rt.queueRows()[0]!.optOutLine).toBe(`'${OPT_OUT_OFF}`);
    const sent = sendAll(rt, 1)[0]!;
    expect(sent.body).not.toContain(OPT_OUT_LINE);
    expect(sent.body).not.toContain(DEFAULT_OPT_OUT_LINE);
  });

  it("without the marker a missing line is still refused, and editing keeps the row's choice", () => {
    const rt = fresh(rebuilt);
    expect(call(rt, "addToQueue", { batchId: "b", approvedAt, items: [off("a", "a@x.example", { optOutLine: "" })] }).data).toMatchObject({ added: 0, rejected: [{ id: "a", reason: "missing_opt_out" }] });
    call(rt, "addToQueue", { batchId: "b", approvedAt, items: [off("b", "b@x.example")] });
    expect(call(rt, "editQueued", { id: "b", subject: "New", body: "Hi,\n\nNew text, no line." }).ok).toBe(true);
    expect(sendAll(rt, 1)[0]).toMatchObject({ subject: "New" });
  });

  it("the marker is in the content hash: clearing it in the Sheet holds the email", () => {
    const rt = fresh(rebuilt);
    call(rt, "addToQueue", { batchId: "b", approvedAt, items: [off("a", "a@x.example")] });
    const q = rt.sheet("Queue")!;
    q.data[1]![q.data[0]!.indexOf("optOutLine")] = "";
    for (let i = 0; i < 10; i++) {
      rt.now += MIN;
      rt.call("strikerTick");
    }
    expect(toOthers(rt)).toEqual([]);
    expect(rt.queueRows()[0]).toMatchObject({ status: "skipped", statusReason: "content_changed" });
  });

  it("a test of a draft without the line goes out without it", () => {
    const rt = fresh(rebuilt);
    expect(call(rt, "sendTestEmail", { subject: "Hi", body: "Hi Ann,\n\nShort note.\n\nBest,\nJane", optOutLine: OPT_OUT_OFF }).ok).toBe(true);
    expect(rt.sent[0]!.body).not.toContain(DEFAULT_OPT_OUT_LINE);
  });
});

describe("1.13.0: an edited email without its opt-out line (deployed 9 Dec 2026, kept as regression tests)", () => {
  const approvedAt = new Date(MONDAY_8AM_NY).toISOString();
  type Reply = { response: { ok: boolean; data?: any; error?: string } };
  const call = (rt: GasRuntime, action: string, payload?: unknown) => (api(rt, action, payload) as Reply).response;
  const toOthers = (rt: GasRuntime) => rt.sent.filter((m) => m.to !== rt.me);
  const NO_LINE = "Hi,\n\nEdited text, no line.\n\nBest,\nSam";
  function fresh(code: string): GasRuntime {
    const rt = new GasRuntime(code, { startMs: Date.UTC(2026, 10, 16, 15, 0), seed: 53 });
    rt.setUp();
    rt.setSetting("DEV_MODE", "FALSE");
    call(rt, "addToQueue", { batchId: "b", approvedAt, items: [item("a", "a@x.example"), item("b", "b@x.example"), item("c", "c@x.example")] });
    return rt;
  }
  function sendAll(rt: GasRuntime, n: number) {
    for (let i = 0; i < 60 && toOthers(rt).length < n; i++) {
      rt.now += MIN;
      rt.call("strikerTick");
    }
    return toOthers(rt);
  }

  it("saves it with OPT_OUT_OFF and sends it as written, in its place", () => {
    const rt = fresh(rebuilt);
    expect(call(rt, "editQueued", { id: "b", subject: "New", body: NO_LINE, optOutLine: OPT_OUT_OFF }).ok).toBe(true);
    expect(rt.queueRows().map((r) => r.id)).toEqual(["a", "b", "c"]);
    const sent = sendAll(rt, 3);
    expect(sent.map((m) => m.to)).toEqual(["a@x.example", "b@x.example", "c@x.example"]);
    expect(sent[1]!.body).toBe(NO_LINE);
    expect(sent[0]!.body).toContain(OPT_OUT_LINE);
  });

  it("without the marker an edit still needs the line, and only the edited row changes", () => {
    const rt = fresh(rebuilt);
    expect(call(rt, "editQueued", { id: "b", subject: "New", body: NO_LINE }).error).toBe("missing_opt_out");
    expect(call(rt, "editQueued", { id: "b", subject: "New", body: NO_LINE, optOutLine: "Some other line" }).error).toBe("missing_opt_out");
    call(rt, "editQueued", { id: "b", subject: "New", body: NO_LINE, optOutLine: OPT_OUT_OFF });
    expect(rt.queueRows().map((r) => r.optOutLine)).toEqual(["", "'-", ""]);
  });
});

describe("1.14.0: warm weekend notes", () => {
  type Reply = { response: { ok: boolean; data?: any; error?: string } };
  const call = (rt: GasRuntime, action: string, payload?: unknown) => (api(rt, action, payload) as Reply).response;
  const toOthers = (rt: GasRuntime) => rt.sent.filter((m) => m.to !== rt.me);
  /** Friday 20 Nov 2026, 10:00 in New York. */
  const FRIDAY = Date.UTC(2026, 10, 20, 15, 0);
  const approvedAt = new Date(FRIDAY).toISOString();
  const ny = { recipientTimeZone: "America/New_York" };
  const note = (id: string) => item(id, `${id}@ny.example`, { ...ny, window: "weekend" });

  function fresh(code: string): GasRuntime {
    const rt = new GasRuntime(code, { startMs: FRIDAY, seed: 71 });
    rt.setUp();
    rt.setSetting("DEV_MODE", "FALSE");
    return rt;
  }
  function runUntil(rt: GasRuntime, ms: number) {
    while (rt.now < ms) {
      rt.now += MIN;
      rt.call("strikerTick");
    }
  }
  const nyParts = (ms: number) => {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(ms);
    return `${p.find((x) => x.type === "weekday")!.value} ${p.find((x) => x.type === "hour")!.value}`;
  };
  const sentAt = (rt: GasRuntime, to: string) => toOthers(rt).find((m) => m.to === to)?.date;

  it("sends a weekend note only Sat/Sun 10:00–16:00 in the recipient's zone; 1.13.0 sent it on a weekday", () => {
    for (const [code, weekend] of [[rebuilt, true], [REFERENCE_RAW, false]] as const) {
      const rt = fresh(code);
      expect(call(rt, "addToQueue", { batchId: "b", approvedAt, items: [note("w1"), item("d1", "d1@ny.example", ny)] }).data).toMatchObject({ added: 2, rejected: [] });
      runUntil(rt, FRIDAY + 26 * HOUR); // Saturday 12:00
      expect(nyParts(sentAt(rt, "d1@ny.example")!)).toBe("Fri 10");
      const w = sentAt(rt, "w1@ny.example");
      if (weekend) {
        expect(nyParts(w!)).toMatch(/^Sat 1[0-5]$/);
        expect(rt.queueRows()[0]).toMatchObject({ status: "sent" });
      } else expect(nyParts(w!)).toMatch(/^Fri /);
    }
  });

  it("waits for the next weekend when one passes unsent, and Send now never applies to it", () => {
    const rt = fresh(rebuilt);
    call(rt, "addToQueue", { batchId: "b", approvedAt, items: [note("w1")] });
    expect(call(rt, "sendNow", { ids: ["w1"] }).data).toMatchObject({ marked: [], weekendOnly: ["w1"] });
    call(rt, "pause");
    runUntil(rt, FRIDAY + 3 * 24 * HOUR); // Monday 10:00
    call(rt, "resume");
    runUntil(rt, FRIDAY + 7 * 24 * HOUR); // Friday 10:00 a week later
    expect(toOthers(rt)).toEqual([]);
    expect(call(rt, "getStatus").data.idleReason).toBe("outside window");
    runUntil(rt, FRIDAY + 8 * 24 * HOUR + 2 * HOUR); // Saturday 12:00
    expect(nyParts(sentAt(rt, "w1@ny.example")!)).toMatch(/^Sat 1[0-1]$/);
  });

  it("keeps the window in the content hash, and refuses an unknown window", () => {
    const rt = fresh(rebuilt);
    const r = call(rt, "addToQueue", { batchId: "b", approvedAt, items: [item("d1", "d1@ny.example", ny), item("x1", "x1@ny.example", { window: "always" })] });
    expect(r.data).toMatchObject({ added: 1, rejected: [{ id: "x1", reason: "invalid_window" }] });
    // Turning a normal row into a weekend note in the Sheet holds it.
    rt.setQueueCell(0, "window", "weekend");
    runUntil(rt, FRIDAY + 26 * HOUR); // Saturday 12:00: inside the weekend window, the changed hash holds it
    expect(toOthers(rt)).toEqual([]);
    expect(rt.queueRows()[0]).toMatchObject({ status: "skipped" });
    // A weekend note's own row lists its window.
    call(rt, "addToQueue", { batchId: "b2", approvedAt, items: [note("w2")] });
    expect(call(rt, "listQueue").data.items.find((i: any) => i.id === "w2")).toMatchObject({ window: "weekend" });
  });
});

describe("1.15.0: easy setup and updates", () => {
  type Reply = { response: { ok: boolean; data?: any; error?: string } };
  const call = (rt: GasRuntime, action: string, payload?: unknown) => (api(rt, action, payload) as Reply).response;
  const MON = Date.UTC(2026, 10, 16, 15, 0);
  const fresh = (code: string) => new GasRuntime(code, { startMs: MON, seed: 15 });
  const setting = (rt: GasRuntime, key: string) => rt.sheet("Settings")!.data.find((r) => r[0] === key)?.[1];
  const manifest = '{"timeZone":"Etc/UTC"}';
  function bundle(version: string, over: Partial<Record<"sha256" | "version" | "code", string>> = {}) {
    const code = over.code ?? `// new sender\n  var SENDER_VERSION = "${version}";\n`;
    const sha256 = over.sha256 ?? createHash("sha256").update(bundleDigestInput(code, manifest), "utf8").digest("hex");
    return { code, manifest, sha256, version: over.version ?? version };
  }
  /** Set up by hand (path B, as 1.14.0 users did), then the API setting turned on. */
  function handDeployed(): GasRuntime {
    const rt = fresh(rebuilt);
    rt.setUp();
    rt.scriptApi.deployedByHand(TEST_WEBAPP_URL);
    rt.scriptApi.enabled = true;
    return rt;
  }

  describe("Set up (path A and path B)", () => {
    it("deploys the web app itself and shows the code in a dialog; 1.14.0 asked for the URL", () => {
      const rt = fresh(rebuilt);
      rt.scriptApi.enabled = true;
      rt.call("strikerSetup");
      const url = setting(rt, "WEBAPP_URL")!;
      expect(url).toMatch(/^https:\/\/script\.google\.com\/macros\/s\/AKfycbApiDeployment\d+\/exec$/);
      expect(rt.scriptApi.calls).toEqual(["GET /deployments", "POST /versions", "POST /deployments"]);
      expect(rt.props.get("DEPLOYMENT_ID")).toBe(rt.scriptApi.deployments[0]!.deploymentId);
      const dialog = rt.dialogs.at(-1)!;
      expect(dialog.title).toBe("Striker connection code");
      expect(parseConnectionCode(codeInDialog(dialog.html)!)).toEqual({ url, secret: rt.props.get("SECRET") });
      expect(dialog.html).toContain("Connect Striker");
      expect(dialog.html).toContain(EXTENSION_IDS[0]);

      const old = fresh(REFERENCE_RAW);
      old.scriptApi.enabled = true;
      old.call("strikerSetup");
      expect(old.props.has("SECRET")).toBe(false);
      expect(JSON.stringify(old.alerts.at(-1))).toContain("Paste your web app URL first");
      expect(old.scriptApi.calls).toEqual([]);
    });

    it("running Set up again reuses the same deployment, so the URL stays", () => {
      const rt = fresh(rebuilt);
      rt.scriptApi.enabled = true;
      rt.call("strikerSetup");
      const url = setting(rt, "WEBAPP_URL");
      rt.props.delete("SECRET");
      rt.setSetting("WEBAPP_URL", "");
      rt.call("strikerSetup");
      expect(rt.scriptApi.deployments).toHaveLength(1);
      expect(setting(rt, "WEBAPP_URL")).toBe(url);
      expect(rt.scriptApi.servedVersion()).toBe(2);
    });

    it.each([
      ["the API setting is off", (rt: GasRuntime) => void (rt.scriptApi.enabled = false), "setting is off"],
      ["Google refuses", (rt: GasRuntime) => void rt.scriptApi.failures.push({ status: 403, text: "forbidden" }), "Google admin"],
      ["the API fails", (rt: GasRuntime) => void rt.scriptApi.failures.push({ status: 500, text: "oops" }), "in a minute"],
    ])("when %s, the dialog says so and walks through deploying by hand", (_l, arrange, words) => {
      const rt = fresh(rebuilt);
      rt.scriptApi.enabled = true;
      arrange(rt);
      rt.call("strikerSetup");
      expect(rt.props.has("SECRET")).toBe(false);
      const dialog = rt.dialogs.at(-1)!;
      expect(dialog.title).toBe("Striker: deploy the sender");
      expect(dialog.html).toContain(words);
      expect(dialog.html).toContain("Who has access: <b>Anyone</b>");
      expect(setting(rt, "WEBAPP_URL")).toBe("");
    });

    it("Save and connect checks the pasted URL, then creates the secret once", () => {
      const rt = fresh(rebuilt);
      rt.call("strikerSetup");
      const save = (url: unknown) => (rt.call("strikerSaveWebAppUrl", url) as { result: { code?: string; error?: string } }).result;
      expect(save("").error).toContain("Paste the web app URL");
      expect(save(TEST_WEBAPP_URL.replace(/exec$/, "dev")).error).toContain("/dev test URL");
      expect(save("https://example.com/x").error).toContain("isn't a web app URL");
      expect(save(42).error).toContain("Paste the web app URL");
      expect(rt.props.has("SECRET")).toBe(false);
      const ok = save(`  ${TEST_WEBAPP_URL} `);
      expect(parseConnectionCode(ok.code!)).toEqual({ url: TEST_WEBAPP_URL, secret: rt.props.get("SECRET") });
      expect(setting(rt, "WEBAPP_URL")).toBe(TEST_WEBAPP_URL);
      const secret = rt.props.get("SECRET");
      expect(save(TEST_WEBAPP_URL).error).toContain("already connected");
      expect(rt.props.get("SECRET")).toBe(secret);
      expect(() => fresh(REFERENCE_RAW).call("strikerSaveWebAppUrl", TEST_WEBAPP_URL)).toThrow("no global function");
    });

    it("the dialog keeps the Sheet name and code as data, never as markup", () => {
      const html = setupDialogHtml({ kind: "code", code: "striker1.abc", sheetName: "</script><img src=x onerror=alert(1)>", deployed: true });
      expect(html).not.toContain("</script><img");
      expect(html.match(/<\/script>/g)).toHaveLength(1);
      expect(codeInDialog(html)).toBe("striker1.abc");
    });

    it("existing users are asked to allow the new permissions", () => {
      const scopes = JSON.parse(readFileSync(resolve(__dirname, "../../apps-script/appsscript.json"), "utf8")).oauthScopes as string[];
      for (const s of ["script.projects", "script.deployments", "script.external_request"]) {
        expect(scopes).toContain(`https://www.googleapis.com/auth/${s}`);
      }
    });
  });

  describe("updateSender and undoSenderUpdate", () => {
    it("replaces the code, keeps the same deployment and offers Undo; 1.14.0 doesn't know the action", () => {
      const rt = handDeployed();
      const before = rt.scriptApi.head.find((f) => f.name === "appsscript")!.source;
      const r = call(rt, "updateSender", bundle("1.19.0"));
      expect(r).toEqual({ ok: true, data: { from: "1.18.0", to: "1.19.0" } });
      expect(rt.scriptApi.head.find((f) => f.name === "Code")!.source).toContain('SENDER_VERSION = "1.19.0"');
      expect(rt.scriptApi.head.find((f) => f.name === "appsscript")!.source).toBe(manifest);
      expect(before).not.toBe(manifest);
      expect(rt.scriptApi.deployments).toHaveLength(1);
      expect(rt.scriptApi.servedVersion()).toBe(2);
      expect(call(rt, "getStatus").data.undoVersion).toBe("1.18.0");

      const old = fresh(REFERENCE_RAW);
      old.setUp();
      expect(call(old, "updateSender", bundle("1.19.0"))).toEqual({ ok: false, error: "unknown_action" });
    });

    it("Undo puts back the old code and version; a second Undo has nothing to do", () => {
      const rt = handDeployed();
      call(rt, "updateSender", bundle("1.19.0"));
      expect(call(rt, "undoSenderUpdate")).toEqual({ ok: true, data: { restored: "1.18.0" } });
      expect(rt.scriptApi.head.find((f) => f.name === "Code")!.source).toBe("// deployed sender");
      expect(rt.scriptApi.servedVersion()).toBe(1);
      expect(call(rt, "getStatus").data.undoVersion).toBeNull();
      expect(call(rt, "undoSenderUpdate")).toEqual({ ok: false, error: "nothing_to_undo" });
    });

    it.each([
      ["a wrong hash", bundle("1.19.0", { sha256: "0".repeat(64) }), "hash_mismatch"],
      ["an older version", bundle("1.14.0"), "downgrade"],
      ["the same version", bundle("1.18.0"), "same_version"],
      ["a version that doesn't match the code", bundle("1.19.0", { version: "1.20.0" }), "invalid_bundle"],
      ["no version in the code", bundle("1.19.0", { code: "// nothing" }), "invalid_bundle"],
      ["no bundle", undefined, "invalid_bundle"],
    ])("refuses %s and changes nothing", (_l, payload, error) => {
      const rt = handDeployed();
      expect(call(rt, "updateSender", payload)).toEqual({ ok: false, error });
      expect(rt.scriptApi.head.find((f) => f.name === "Code")!.source).toBe("// deployed sender");
      expect(rt.scriptApi.servedVersion()).toBe(1);
      expect(rt.props.has("UNDO_VERSION_NUMBER")).toBe(false);
    });

    it("refuses while an email is being sent, without the secret, and when the API setting is off", () => {
      const rt = handDeployed();
      rt.lockAvailable = false;
      expect(call(rt, "updateSender", bundle("1.19.0"))).toEqual({ ok: false, error: "busy" });
      rt.lockAvailable = true;
      expect((rt.doPost({ secret: "0".repeat(64), action: "updateSender", payload: bundle("1.19.0") }) as Reply).response.error).toBe("unauthorized");
      rt.scriptApi.enabled = false;
      expect(call(rt, "updateSender", bundle("1.19.0"))).toEqual({ ok: false, error: "not_enabled" });
      expect(rt.scriptApi.servedVersion()).toBe(1);
    });

    it("puts the old code back when saving the new version fails", () => {
      const rt = handDeployed();
      rt.scriptApi.failOnce.set("POST /versions", { status: 500, text: "oops" });
      expect(call(rt, "updateSender", bundle("1.19.0"))).toEqual({ ok: false, error: "failed" });
      expect(rt.scriptApi.head.find((f) => f.name === "Code")!.source).toBe("// deployed sender");
      expect(rt.scriptApi.servedVersion()).toBe(1);
      expect(call(rt, "getStatus").data.undoVersion).toBeNull();
    });

    it("refuses without a deployment it can find", () => {
      const rt = fresh(rebuilt);
      rt.setUp();
      rt.scriptApi.enabled = true;
      expect(call(rt, "updateSender", bundle("1.19.0"))).toEqual({ ok: false, error: "no_deployment" });
    });
  });
});

describe("1.16.0: naming the Sheet", () => {
  type Reply = { response: { ok: boolean; data?: any; error?: string } };
  const call = (rt: GasRuntime, action: string, payload?: unknown) => (api(rt, action, payload) as Reply).response;
  const fresh = (code: string) => {
    const rt = new GasRuntime(code, { startMs: Date.UTC(2026, 10, 16, 15, 0), seed: 16 });
    rt.setUp();
    return rt;
  };
  const URL = "https://docs.google.com/spreadsheets/d/1TestSheetId0123456789abcdefghijklmnop/edit";

  it("getStatus reports the Sheet's name and link; 1.14.0 didn't", () => {
    expect(call(fresh(rebuilt), "getStatus").data).toMatchObject({ sheetName: "My Striker Sheet", sheetUrl: URL });
    expect(call(fresh(REFERENCE_RAW), "getStatus").data).not.toHaveProperty("sheetName");
  });

  it("renames a Sheet still called “Copy of Striker”", () => {
    const rt = fresh(rebuilt);
    rt.sheetName = "Copy of Striker";
    expect(call(rt, "renameSheet", { name: "  Striker –  Sales " })).toEqual({ ok: true, data: { renamed: true, name: "Striker – Sales", url: URL } });
    expect(rt.sheetName).toBe("Striker – Sales");
    expect(call(fresh(REFERENCE_RAW), "renameSheet", { name: "x" })).toEqual({ ok: false, error: "unknown_action" });
  });

  it("never renames a name the user already chose, and says what it is", () => {
    const rt = fresh(rebuilt);
    rt.sheetName = "My job search";
    expect(call(rt, "renameSheet", { name: "Striker" })).toEqual({ ok: true, data: { renamed: false, name: "My job search", url: URL } });
    expect(rt.sheetName).toBe("My job search");
  });

  it("renames whatever the Sheet is called when asked from Settings (always), and picks up a rename done in Google Sheets", () => {
    const rt = fresh(rebuilt);
    expect(call(rt, "renameSheet", { name: "Striker – Sales", always: true })).toEqual({ ok: true, data: { renamed: true, name: "Striker – Sales", url: URL } });
    expect(rt.sheetName).toBe("Striker – Sales");
    expect(call(rt, "renameSheet", { name: "Striker – Sales", always: true }).data.renamed).toBe(false); // already so named
    rt.sheetName = "Renamed in Sheets"; // File → Rename
    expect(call(rt, "getStatus").data.sheetName).toBe("Renamed in Sheets");
  });

  it.each([[""], ["   "], ["x".repeat(101)], ["bad\u0001name"], [42]])("refuses the name %j", (name) => {
    const rt = fresh(rebuilt);
    rt.sheetName = "Copy of Striker";
    expect(call(rt, "renameSheet", { name })).toEqual({ ok: false, error: "invalid_sheet_name" });
    expect(rt.sheetName).toBe("Copy of Striker");
  });
});

describe("1.17.0: Set up helps with the Apps Script API setting", () => {
  const MON = Date.UTC(2026, 10, 16, 15, 0);
  const fresh = (code: string) => new GasRuntime(code, { startMs: MON, seed: 17 });
  const setting = (rt: GasRuntime, key: string) => rt.sheet("Settings")!.data.find((r) => r[0] === key)?.[1];
  const retry = (rt: GasRuntime) => (rt.call("strikerRetryDeploy") as { result: { code?: string; error?: string } }).result;

  it("with the setting off, the dialog offers Open the setting and Try again, with deploying by hand one click away", () => {
    const rt = fresh(rebuilt);
    rt.call("strikerSetup");
    const html = rt.dialogs.at(-1)!.html;
    expect(html).toContain("One Google setting is off");
    expect(html).toContain('href="https://script.google.com/home/usersettings"');
    expect(html).toContain("strikerRetryDeploy");
    expect(html).toContain("Deploy by hand instead");
    expect(html).toContain('"api":true');
    // Other problems go straight to deploying by hand.
    const blocked = fresh(rebuilt);
    blocked.scriptApi.enabled = true;
    blocked.scriptApi.failures.push({ status: 403, text: "forbidden" });
    blocked.call("strikerSetup");
    expect(blocked.dialogs.at(-1)!.html).toContain('"api":false');
  });

  it("Try again deploys once the setting is on and creates the secret once; 1.16.0 had no Try again", () => {
    const rt = fresh(rebuilt);
    rt.call("strikerSetup");
    expect(retry(rt).error).toContain("still looks off");
    expect(rt.props.has("SECRET")).toBe(false);
    rt.scriptApi.enabled = true;
    const ok = retry(rt);
    const url = setting(rt, "WEBAPP_URL")!;
    expect(url).toMatch(/AKfycbApiDeployment\d+\/exec$/);
    expect(parseConnectionCode(ok.code!)).toEqual({ url, secret: rt.props.get("SECRET") });
    const secret = rt.props.get("SECRET");
    expect(retry(rt).error).toContain("already connected");
    expect(rt.props.get("SECRET")).toBe(secret);
    expect(rt.scriptApi.deployments).toHaveLength(1);
    expect(() => fresh(REFERENCE_RAW).call("strikerRetryDeploy")).toThrow("no global function");
  });

  it("the code view says Striker finishes by itself", () => {
    const html = setupDialogHtml({ kind: "code", code: "striker1.abc", sheetName: "Striker", deployed: true });
    expect(html).toContain("finishes setup by itself");
    expect(html).not.toContain("confirm");
  });
});

describe("1.18.0: time zone for unknown locations and the Test mode switch", () => {
  type Reply = { response: { ok: boolean; data?: any; error?: string } };
  const call = (rt: GasRuntime, action: string, payload?: unknown) => (api(rt, action, payload) as Reply).response;
  const fresh = (code: string) => {
    const rt = new GasRuntime(code, { startMs: Date.UTC(2026, 10, 16, 15, 0), seed: 18 });
    rt.setUp();
    return rt;
  };
  const setting = (rt: GasRuntime, key: string) => rt.sheet("Settings")!.data.find((r) => r[0] === key)?.[1];

  it("new Sheets use New York for unknown locations; 1.17.0 left it blank (the Sheet's zone)", () => {
    expect(setting(fresh(rebuilt), "FALLBACK_TZ")).toBe("America/New_York");
    expect(call(fresh(rebuilt), "getStatus").data.settings.sendWindow.fallbackTimeZone).toBe("America/New_York");
    expect(setting(fresh(REFERENCE_RAW), "FALLBACK_TZ")).toBe("");
  });

  it("an existing Sheet keeps its blank FALLBACK_TZ after Set up / repair", () => {
    const rt = fresh(rebuilt);
    rt.setSetting("FALLBACK_TZ", "");
    rt.call("strikerSetup");
    expect(setting(rt, "FALLBACK_TZ")).toBe("");
  });

  it("setTestMode switches DEV_MODE and nothing else; 1.17.0 didn't know it", () => {
    const rt = fresh(rebuilt);
    rt.setSetting("DEV_ALLOWLIST", "me@example.com");
    expect(call(rt, "setTestMode", { on: false })).toEqual({ ok: true, data: { devMode: false } });
    expect(setting(rt, "DEV_MODE")).toBe("FALSE");
    expect(call(rt, "getStatus").data.devMode).toBe(false);
    expect(call(rt, "setTestMode", { on: true })).toEqual({ ok: true, data: { devMode: true } });
    expect(setting(rt, "DEV_MODE")).toBe("TRUE");
    expect(setting(rt, "DEV_ALLOWLIST")).toBe("me@example.com");
    for (const bad of [undefined, {}, { on: "false" }, { on: 0 }]) expect(call(rt, "setTestMode", bad)).toEqual({ ok: false, error: "invalid_test_mode" });
    expect(setting(rt, "DEV_MODE")).toBe("TRUE");
    expect(call(fresh(REFERENCE_RAW), "setTestMode", { on: false })).toEqual({ ok: false, error: "unknown_action" });
  });

  it("setTestMode needs the secret like every action", () => {
    const rt = fresh(rebuilt);
    const r = rt.doPost({ secret: "wrong", action: "setTestMode", payload: { on: false } }) as Reply;
    expect(r.response.ok).toBe(false);
    expect(setting(rt, "DEV_MODE")).toBe("TRUE");
  });

  it("pushSettings still can't touch DEV_MODE", () => {
    const rt = fresh(rebuilt);
    call(rt, "pushSettings", { DEV_MODE: "FALSE", settings: { dailySends: 10 } });
    expect(setting(rt, "DEV_MODE")).toBe("TRUE");
  });
});
