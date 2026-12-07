/** A campaign as 4 steps (M9 §4). First version: the stepper over the existing screens. */
import { Stepper, type StepInfo } from "@/components/ui";
import { ROUTES, type CampaignStep } from "@/utils/appNav";
import { ContactsApp } from "@/entrypoints/contacts/ContactsApp";
import { ResearchApp } from "@/entrypoints/research/ResearchApp";
import { DraftsApp } from "@/entrypoints/drafts/DraftsApp";
import { CampaignApp } from "@/entrypoints/campaign/CampaignApp";

const STEPS: { id: CampaignStep; title: string; hint: string }[] = [
  { id: "contacts", title: "Contacts", hint: "Who gets an email" },
  { id: "prepare", title: "Prepare", hint: "Research + drafts" },
  { id: "review", title: "Review", hint: "One by one" },
  { id: "send", title: "Send & track", hint: "Progress, replies" },
];

export function CampaignFlow({ id, step }: { id: string; step: string }) {
  const current = (STEPS.find((s) => s.id === step) ?? STEPS[0]!).id;
  const at = STEPS.findIndex((s) => s.id === current);
  const steps: StepInfo[] = STEPS.map((s, i) => ({ title: s.title, hint: s.hint, href: `#${ROUTES.campaign(id, s.id)}`, state: i < at ? "done" : i === at ? "current" : "todo" }));
  return (
    <main>
      <h1>Campaign</h1>
      <p className="sub">Four steps; nothing is sent until you approve.</p>
      <Stepper steps={steps} />
      {current === "contacts" && <ContactsApp />}
      {current === "prepare" && <ResearchApp />}
      {current === "review" && <DraftsApp />}
      {current === "send" && <CampaignApp />}
    </main>
  );
}
