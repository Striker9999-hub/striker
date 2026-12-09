/**
 * M11: the connection code handed over by the Set up dialog in the user's
 * Sheet (externally_connectable). The background keeps it here, unsaved, and
 * opens the wizard; the wizard asks "Connect to the sender in '…'?" before
 * connecting. Any Apps Script dialog shares the googleusercontent.com origin,
 * so nothing is saved without that confirmation.
 */
import { storage } from "wxt/utils/storage";
import { parseConnectionCode } from "@/shared/connection";
import { isHandoffMessage } from "@/shared/setupHandoff";
import { ROUTES, appUrl } from "./appNav";

export interface PendingConnection {
  code: string;
  sheetName: string;
  receivedAt: string;
}

export const pendingConnectionItem = storage.defineItem<PendingConnection | null>("local:pendingConnection", { fallback: null });

/** A handed-over code waits this long for the user's confirmation. */
export const HANDOFF_TTL_MS = 30 * 60_000;

/** The wizard answers this, so the background doesn't open a second tab. */
export const WIZARD_PING = "striker-wizard-ping";

export function isFromAppsScript(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname.endsWith(".googleusercontent.com");
  } catch {
    return false;
  }
}

export type HandoffReply = { ok: true } | { ok: false; error: "refused" | "invalid_code" };

/** Background: onMessageExternal. Stores the code for confirmation, then shows the wizard. */
export async function receiveHandoff(message: unknown, sender: { url?: string }, now = new Date()): Promise<HandoffReply> {
  if (!isFromAppsScript(sender.url) || !isHandoffMessage(message)) return { ok: false, error: "refused" };
  const code = message.code.trim();
  if (!parseConnectionCode(code)) return { ok: false, error: "invalid_code" };
  await pendingConnectionItem.setValue({ code, sheetName: message.sheetName.trim() || "your Sheet", receivedAt: now.toISOString() });
  if (!(await wizardIsOpen())) await browser.tabs.create({ url: appUrl(ROUTES.setup) });
  return { ok: true };
}

async function wizardIsOpen(): Promise<boolean> {
  try {
    return (await browser.runtime.sendMessage({ type: WIZARD_PING })) === true;
  } catch {
    return false;
  }
}

/** The code waiting for confirmation; an expired one is dropped. */
export async function loadPendingConnection(now = new Date()): Promise<PendingConnection | null> {
  const p = await pendingConnectionItem.getValue();
  if (!p) return null;
  const age = now.getTime() - Date.parse(p.receivedAt);
  if (!(age >= 0 && age < HANDOFF_TTL_MS)) {
    await pendingConnectionItem.setValue(null);
    return null;
  }
  return p;
}

export async function clearPendingConnection(): Promise<void> {
  await pendingConnectionItem.setValue(null);
}
