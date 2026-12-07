/** Loads what the next-step rule needs (M9 §6) and recomputes when storage changes. */
import { useEffect, useState } from "react";
import type { SenderStatus } from "@/shared/types";
import { campaignStep, isUndrafted } from "@/utils/campaignPlan";
import { loadSender } from "@/utils/connection";
import { isApproved, loadCurrentBatch } from "@/utils/draftStore";
import { nextStep, type NextStep, type NextStepInput } from "@/utils/nextStep";
import { isSetupComplete, loadSetupProgress } from "@/utils/setup";
import { loadCampaignData, routedContacts } from "@/screens/campaign/campaignData";

export async function loadNextStepInput(status: SenderStatus | null): Promise<NextStepInput> {
  const [progress, sender, batch] = await Promise.all([loadSetupProgress(), loadSender(), loadCurrentBatch()]);
  const setup = isSetupComplete(progress) ? "done" : progress.completed.length ? "started" : "not_started";
  let toPrepare = 0;
  if (setup === "done" && !batch) {
    const d = await loadCampaignData();
    toPrepare = Math.min(d.limit, routedContacts(d).filter((c) => c.route.kind !== "left_out" || c.route.reason === "not_researched").length);
  }
  const campaign = batch
    ? {
        step: campaignStep(batch),
        toReview: batch.drafts.filter((d) => d.state === "drafted" && !isApproved(d)).length,
        approved: batch.drafts.filter(isApproved).length,
        undrafted: batch.drafts.filter(isUndrafted).length,
      }
    : null;
  return { setup, connected: !!sender, status, campaign, toPrepare };
}

export function useNextStep(status: SenderStatus | null): NextStep | null {
  const [step, setStep] = useState<NextStep | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const onChange = () => setTick((t) => t + 1);
    browser.storage.onChanged.addListener(onChange);
    return () => browser.storage.onChanged.removeListener(onChange);
  }, []);
  useEffect(() => {
    let live = true;
    void loadNextStepInput(status).then((i) => live && setStep(nextStep(i)));
    return () => {
      live = false;
    };
  }, [status, tick]);
  return step;
}
