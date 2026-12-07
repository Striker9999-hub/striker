/** A campaign as 4 steps (M9 §4). The stepper's ticks come from the batch's state (U3). */
import { useEffect, useState } from "react";
import { DeleteDialog } from "@/components/DeleteDialog";
import { Stepper, type StepInfo } from "@/components/ui";
import { ROUTES, type CampaignStep } from "@/utils/appNav";
import { campaignStep } from "@/utils/campaignPlan";
import { deleteBatch, loadCurrentBatch, type DraftBatch } from "@/utils/draftStore";
import { ReviewStep } from "./campaign/ReviewStep";
import { ContactsStep } from "./campaign/ContactsStep";
import { PrepareStep } from "./campaign/PrepareStep";
import { SendStep } from "./campaign/SendStep";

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
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    void loadCurrentBatch().then(setBatch);
  }, [step]);
  if (batch === undefined) return <main aria-busy="true">Loading…</main>;
  // A queued campaign (its own id) is past the first three steps; only Send & track is open.
  const current = id === "current";
  const reached = current ? campaignStep(batch) : "send";
  const viewing = current ? (STEPS.find((s) => s.id === step)?.id ?? reached) : "send";
  const states = stepStates(viewing, reached);
  const steps: StepInfo[] = STEPS.map((s, i) => ({ title: s.title, hint: s.hint, ...(current || s.id === "send" ? { href: `#${ROUTES.campaign(id, s.id)}` } : {}), state: states[i]! }));
  return (
    <main>
      <div className="hstack">
        <h1 style={{ flex: 1 }}>Campaign</h1>
        {current && batch && (
          <button type="button" className="danger" onClick={() => setDeleting(true)}>
            Delete campaign
          </button>
        )}
      </div>
      <p className="sub">Four steps; nothing is sent until you approve.</p>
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
      {viewing === "contacts" && <ContactsStep />}
      {viewing === "prepare" && <PrepareStep />}
      {viewing === "review" && <ReviewStep />}
      {viewing === "send" && <SendStep id={id} />}
    </main>
  );
}
