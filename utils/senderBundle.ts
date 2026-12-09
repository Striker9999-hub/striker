/**
 * M11 one-click updates: the sender this extension ships (public/sender/,
 * written by build:gas) and the calls that install or undo it. Never runs on
 * its own: only when the user clicks Update or Undo update.
 */
import type { Connection } from "@/shared/connection";
import { bundleDigestInput } from "@/shared/setupHandoff";
import type { UpdateSenderInput } from "@/shared/types";
import { LATEST_SENDER_VERSION } from "./connection";
import { type SenderResult, callSender } from "./sender";

/**
 * SHA-256 of bundleDigestInput(sender-code.txt, appsscript.json). The sender
 * refuses the update unless the code it receives has this hash.
 * tests/utils/senderBundle.test.ts fails until it matches the build.
 */
export const SENDER_BUNDLE_SHA256 = "62c841a8cbfdb79874094b686b49e182191dcbc412b53b1b69921e5dddd41415";

export const SENDER_BUNDLE_FILES = { code: "/sender/sender-code.txt", manifest: "/sender/appsscript.json" } as const;

export async function sha256Hex(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The shipped sender, or null when its files are missing or don't match the pinned hash. */
export async function loadSenderBundle(read: (path: string) => Promise<string> = readPackaged): Promise<UpdateSenderInput | null> {
  try {
    const [code, manifest] = await Promise.all([read(SENDER_BUNDLE_FILES.code), read(SENDER_BUNDLE_FILES.manifest)]);
    const sha256 = await sha256Hex(bundleDigestInput(code, manifest));
    if (sha256 !== SENDER_BUNDLE_SHA256) return null;
    return { code, manifest, sha256, version: LATEST_SENDER_VERSION };
  } catch {
    return null;
  }
}

async function readPackaged(path: string): Promise<string> {
  const res = await fetch(browser.runtime.getURL(path as "/sender/sender-code.txt"));
  if (!res.ok) throw new Error("missing");
  return res.text();
}

export async function installSenderUpdate(sender: Connection, read?: (path: string) => Promise<string>): Promise<SenderResult<{ from: string; to: string }>> {
  const bundle = await loadSenderBundle(read);
  if (!bundle) {
    return {
      ok: false,
      error: {
        kind: "update_refused",
        message: "The update didn't pass its safety check, so nothing was changed. Reinstall the Striker extension, then try again.",
        detail: "bundle_mismatch",
      },
    };
  }
  return callSender(sender, "updateSender", bundle);
}

export async function undoSenderUpdate(sender: Connection): Promise<SenderResult<{ restored: string }>> {
  return callSender(sender, "undoSenderUpdate");
}
