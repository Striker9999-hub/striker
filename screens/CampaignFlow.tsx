/** A campaign as 4 steps (M9 §4). The stepper's ticks come from the batch's state (U3). */
import { useEffect, useState } from "react";
import { Stepper, type StepInfo } from "@/components/ui";
import { ROUTES, type CampaignStep } from "@/utils/appNav";
import { campaignStep } from "@/utils/campaignPlan";
import { loadCurrentBatch, type DraftBatch } from "@/utils/draftStore";
import { DraftsApp } from "@/entrypoints/drafts/DraftsApp";
import { CampaignApp } from "@/entrypoints/campaign/CampaignApp";
import { ContactsStep } from "./campaign/ContactsStep";
import { PrepareStep } from "./campaign/PrepareStep";

const STEPS: { id: CampaignStep; title: string; hint: string }[] = [
  { id: "contacts", title: "Contacts", hint: "Who gets an email" },
  { id: "prepare", title: "Prepare", hint: "Research + drafts" },
  { id: "review", title: "Review", hint: "One by one" },
  { id: "send", title: "Send & track", hint: "Progress, replies" },
];

export function stepStates(viewing: CampaignStep, reached: CampaignStep): StepInfo["state"][] {
  const r = STEPS.findIndex((s) => s.id === reached);
  return STEPS.map((s, i) => (s.id === viewing ? "current" : i < r ? "done" : "todo"));
}

export function CampaignFlow({ id, step }: { id: string; step: string }) {
  const [batch, setBatch] = useState<DraftBatch | null | undefined>(undefined);
  useEffect(() => {
    void loadCurrentBatch().then(setBatch);
  }, [step]);
  if (batch === undefined) return <main aria-busy="true">Loading…</main>;
  const reached = campaignStep(batch);
  const viewing = STEPS.find((s) => s.id === step)?.id ?? reached;
  const states = stepStates(viewing, reached);
  const steps: StepInfo[] = STEPS.map((s, i) => ({ title: s.title, hint: s.hint, href: `#${ROUTES.campaign(id, s.id)}`, state: states[i]! }));
  return (
    <main>
      <h1>Campaign</h1>
      <p className="sub">Four steps; nothing is sent until you approve.</p>
      <Stepper steps={steps} />
      {viewing === "contacts" && <ContactsStep />}
      {viewing === "prepare" && <PrepareStep />}
      {viewing === "review" && <DraftsApp />}
      {viewing === "send" && <CampaignApp />}
    </main>
  );
}
