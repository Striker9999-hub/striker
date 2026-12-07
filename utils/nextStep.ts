/**
 * The one next step on Home and in the side panel (M9 §6): the first rule
 * that applies, in order. Pure.
 */
import type { SenderStatus } from "@/shared/types";
import { ROUTES, type CampaignStep } from "./appNav";

export interface NextStepInput {
  setup: "not_started" | "started" | "done";
  /** null: no sender connected in this browser. */
  connected: boolean;
  status: Pick<SenderStatus, "paused" | "pauseReason" | "counts"> | null;
  /** The campaign in preparation (the current batch), or null. */
  campaign: { step: CampaignStep; toReview: number; approved: number; undrafted: number } | null;
  /** Emails a new campaign would prepare now (no batch yet). */
  toPrepare: number;
  /** From M8 (U13); 0 until then. */
  newReplies?: number;
  followUpsDue?: number;
}

export interface NextStep {
  label: string;
  route: string;
}

const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;

export function nextStep(i: NextStepInput): NextStep {
  if (i.setup !== "done") return { label: i.setup === "not_started" ? "Start setup" : "Finish setup", route: ROUTES.setup };
  if (!i.connected) return { label: "Connect your sender", route: ROUTES.settings };
  if (i.status?.paused && i.status.pauseReason && i.status.pauseReason !== "user") return { label: "See why sending paused", route: ROUTES.allCampaigns };
  const check = (i.status?.counts.uncertain ?? 0) + (i.status?.counts.failed ?? 0);
  if (check > 0) return { label: `Check ${n(check, "email")}`, route: ROUTES.allCampaigns };
  if (i.campaign?.step === "review") {
    return i.campaign.toReview > 0 ? { label: `Review ${n(i.campaign.toReview, "email")}`, route: ROUTES.current("review") } : { label: `Queue ${n(i.campaign.approved, "approved email")}`, route: ROUTES.current("send") };
  }
  if (i.campaign?.step === "prepare") return { label: `Prepare ${n(i.campaign.undrafted, "email")}`, route: ROUTES.current("prepare") };
  if (!i.campaign && i.toPrepare > 0) return { label: `Prepare ${n(i.toPrepare, "email")}`, route: ROUTES.current("contacts") };
  if (i.newReplies) return { label: `See ${n(i.newReplies, "new reply", "new replies")}`, route: ROUTES.allCampaigns };
  if (i.followUpsDue) return { label: `Draft ${n(i.followUpsDue, "follow-up")}`, route: ROUTES.campaigns };
  return { label: "Start a campaign", route: ROUTES.current("contacts") };
}
