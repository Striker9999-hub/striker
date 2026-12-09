/**
 * "Finish setup" (moved out of the wizard): what's still to do after the
 * sender is connected. Home lists it until every part is done or hidden.
 */
import { storage } from "wxt/utils/storage";
import type { SenderStatus } from "@/shared/types";
import { loadPreferences } from "./profileStore";
import { loadGeminiKey } from "./settings";

/** The user said the test email arrived. */
export const testEmailConfirmedItem = storage.defineItem<boolean>("local:testEmailConfirmed", { fallback: false });
/** "Hide" on Home's Finish setup card. */
export const finishSetupHiddenItem = storage.defineItem<boolean>("local:finishSetupHidden", { fallback: false });

export interface FinishChecklist {
  ai: boolean;
  you: boolean;
  test: boolean;
}

export async function loadFinishChecklist(status: Pick<SenderStatus, "lastTestEmailAt"> | null): Promise<FinishChecklist> {
  const [key, prefs, confirmed] = await Promise.all([loadGeminiKey(), loadPreferences(), testEmailConfirmedItem.getValue()]);
  return {
    ai: key.trim() !== "",
    you: Boolean(prefs?.yourName.trim() && prefs.signature.trim()),
    test: confirmed || Boolean(status?.lastTestEmailAt),
  };
}

export const isFinished = (c: FinishChecklist) => c.ai && c.you && c.test;
