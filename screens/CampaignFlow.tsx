/** A campaign as 4 steps (M9 §4). The stepper's ticks come from the batch's state (U3). */
import { useEffect, useState } from "react";
import { DeleteDialog } from "@/components/DeleteDialog";
import { PageHeader, Stepper, type StepInfo } from "@/components/ui";
import { campaignStepOf, ROUTES, type CampaignStep } from "@/utils/appNav";
import { campaignStep } from "@/utils/campaignPlan";
import { deleteBatch, loadCurrentBatch, type DraftBatch } from "@/utils/draftStore";
import { ReviewStep } from "./campaign/ReviewStep";
import { ContactsStep } from "./campaign/ContactsStep";
import { PrepareStep } from "./campaign/PrepareStep";
import { SendStep } from "./campaign/SendStep";

/** Each step's title, and the one sentence saying what to do now (UX redesign §1). */
const STEPS: { id: CampaignStep; title: string; hint: string }[] = [
  { id: "recipients", title: "Recipients", hint: "Choose who gets this campaign." },
  { id: "write", title: "Write", hint: "Write the emails: your template with a personal line for each company." },
  { id: "review", title: "Review", hint: "Approve each email, or edit it first. Nothing is sent until you approve." },
  { id: "send", title: "Send & track", hint: "Send the approved emails and follow their progress." },
];

export function stepStates(viewing: CampaignStep, reached: CampaignStep): StepInfo["state"][] {
  const r = STEPS.findIndex((s) => s.id === reached);
  return STEPS.map((s, i) => (s.id === viewing ? "current" : i < r ? "done" : "todo"));
}

export function CampaignFlow({ id, step }: { id: string; step: string }) {
  const [batch, setBatch] = useState<DraftBatch | null | undefined>(undefined);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    void loadCurrentBatch().then(setBatch);
  }, [step]);
  if (batch === undefined) return <main aria-busy="true">Loading…</main>;
  // A queued campaign (its own id) is past the first three steps; only Send & track is open.
  const current = id === "current";
  const reached = current ? campaignStep(batch) : "send";
  const viewing = current ? (campaignStepOf(step) ?? reached) : "send";
  const states = stepStates(viewing, reached);
  const steps: StepInfo[] = STEPS.map((s, i) => ({ title: s.title, hint: "", ...(current || s.id === "send" ? { href: `#${ROUTES.campaign(id, s.id)}` } : {}), state: states[i]! }));
  return (
    <main>
      <PageHeader
        title="Campaign"
        hint={STEPS.find((s) => s.id === viewing)!.hint}
        action={
          current &&
          batch && (
            <button type="button" className="danger" onClick={() => setDeleting(true)}>
              Delete campaign
            </button>
          )
        }
      />
      {deleting && batch && (
        <DeleteDialog
          details={<p>Its drafts are deleted. Nothing has been sent, so no record is kept.</p>}
          onConfirm={() =>
            void deleteBatch(batch.id).then(() => {
              setDeleting(false);
              setBatch(null);
              location.hash = `#${ROUTES.campaigns}`;
            })
          }
          onClose={() => setDeleting(false)}
        />
      )}
      <Stepper steps={steps} />
      {viewing === "recipients" && <ContactsStep />}
      {viewing === "write" && <PrepareStep />}
      {viewing === "review" && <ReviewStep />}
      {viewing === "send" && <SendStep id={id} />}
    </main>
  );
}
