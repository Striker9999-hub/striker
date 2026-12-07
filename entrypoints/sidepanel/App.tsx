/**
 * Side panel (M9 §5, U7): a small dashboard. Status, sent today, next send
 * time, replies; ONE next-step button; Open Striker and Pause. Warnings only
 * when you need to act.
 */
import { NextStepCard, SendingCard, useQueueOverview } from "@/components/HomeCards";
import { SignalMark } from "@/components/Signal";
import { Icon } from "@/components/ui";
import { useNextStep } from "@/hooks/useNextStep";
import { useSenderConnection } from "@/hooks/useSenderConnection";
import { openApp, ROUTES } from "@/utils/appNav";
import { outcomeMap, stats } from "@/utils/campaign";

export function App() {
  const conn = useSenderConnection();
  const status = conn.status ?? null;
  const step = useNextStep(status);
  const queue = useQueueOverview(status);
  const replied = queue ? stats(queue.items, outcomeMap(queue.outcomes)).replied : null;
  return (
    <main className="panel">
      <h1 className="brand-h">
        <SignalMark size={26} /> Striker
      </h1>
      <NextStepCard step={step} compact />
      {step?.route !== ROUTES.setup && (
        <SendingCard conn={conn} extra={replied !== null && <p className="muted">Replies: {replied} (what you marked)</p>} />
      )}
      <button type="button" className="block" onClick={() => void openApp(ROUTES.home)}>
        <Icon name="home" /> Open Striker
      </button>
    </main>
  );
}
