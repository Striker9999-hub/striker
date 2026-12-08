/**
 * Why Review has nothing to approve (bug fix 9 Dec 2026): "0 of 0 approved"
 * told the user nothing. Each reason says how many emails, why, and what
 * to do about it, most fixable first.
 */
import type { Draft } from "./draftStore";
import { TEMPLATE_FIELD_LABELS } from "./template";

export type EmptyFix = "fix_below" | "hello_all" | "write" | "prepare" | "include_again" | "send";

export interface EmptyReason {
  count: number;
  /** "3 emails have no first name in your list." */
  why: string;
  /** "Type each name below, or start them with “Hello,”." */
  fix: string;
  action: EmptyFix;
}

const emails = (n: number) => `${n} ${n === 1 ? "email" : "emails"}`;
const has = (n: number) => (n === 1 ? "has" : "have");

export function emptyReviewReasons(drafts: readonly Draft[]): EmptyReason[] {
  const out: EmptyReason[] = [];
  const count = (p: (d: Draft) => boolean) => drafts.filter(p).length;

  const noFirst = count((d) => d.state === "skipped" && d.missing === "first_name");
  if (noFirst) out.push({ count: noFirst, why: `${emails(noFirst)} ${has(noFirst)} no first name in your list, and your template greets by name.`, fix: "Type each name below, or start them with “Hello,”.", action: "hello_all" });

  const otherMissing = drafts.filter((d) => d.state === "skipped" && d.missing && d.missing !== "first_name");
  for (const field of [...new Set(otherMissing.map((d) => d.missing!))]) {
    const n = otherMissing.filter((d) => d.missing === field).length;
    out.push({ count: n, why: `${emails(n)} ${has(n)} no ${TEMPLATE_FIELD_LABELS[field]} in your list, and your template uses it.`, fix: `Type the ${TEMPLATE_FIELD_LABELS[field]} on each email below.`, action: "fix_below" });
  }

  const needsTemplate = count((d) => d.state === "needs_template");
  if (needsTemplate) out.push({ count: needsTemplate, why: `${emails(needsTemplate)} need an email template, and none is saved.`, fix: "Write your template, then come back.", action: "write" });

  const notDrafted = count((d) => d.state === "pending" || d.state === "failed");
  if (notDrafted) out.push({ count: notDrafted, why: `${emails(notDrafted)} ${notDrafted === 1 ? "isn't" : "aren't"} written yet.`, fix: "Go back to Write and create them.", action: "prepare" });

  const byYou = count((d) => d.state === "skipped" && !d.missing);
  if (byYou) out.push({ count: byYou, why: `You skipped ${emails(byYou)}.`, fix: "Open one below and choose Include again.", action: "include_again" });

  const later = count((d) => d.state === "research_later");
  if (later) out.push({ count: later, why: `${emails(later)} ${later === 1 ? "is" : "are"} set to research later.`, fix: "Open one below and choose Include again.", action: "include_again" });

  const queued = count((d) => d.state === "queued");
  if (queued) out.push({ count: queued, why: `${emails(queued)} ${queued === 1 ? "is" : "are"} already queued to send.`, fix: "Nothing to do here: follow them in Send & track.", action: "send" });

  return out;
}
