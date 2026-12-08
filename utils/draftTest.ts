/**
 * Review's "Send a test to myself" (UX redesign §5.3, sender 1.11.0): the
 * finished email, exactly as it would go out, sent only to the account that
 * owns the sender, as "[Test] <subject>". It is never approved by this and
 * never touches the queue. Older senders ignore the email and send their
 * fixed test, so the version is checked first.
 */
import { senderCall } from "./campaign";
import { checkSender, isSenderVersionSupported } from "./connection";

export const DRAFT_TEST_VERSION = "1.11.0";

export type DraftTestResult = { ok: true; to: string } | { ok: false; message: string; update?: true };

export async function sendDraftTest(subject: string, body: string, optOutLine: string): Promise<DraftTestResult> {
  const status = await checkSender();
  if (!status) return { ok: false, message: "Connect your sender in Settings first." };
  if (!status.ok) return { ok: false, message: status.error.message };
  if (!isSenderVersionSupported(status.data.version, DRAFT_TEST_VERSION)) return { ok: false, message: "Your sender needs an update to send a test of this email.", update: true };
  const r = await senderCall("sendTestEmail", { subject, body, optOutLine });
  return r.ok ? { ok: true, to: r.data.to } : { ok: false, message: r.error.message };
}
