import { type PlanInput, planTick } from "./plan";
import type { QueueRow } from "./rows";

const MIN = 60_000;
/** 1.10.0: the most time between two full runs of the 1-minute trigger. */
export const MAX_WAKE_MS = 15 * MIN;
/** Trigger runs drift by a few seconds; waking a little early keeps sends on their minute. */
export const WAKE_SLACK_MS = 30_000;

/**
 * 1.10.0 lighter idle check: after a full run that sent nothing, when the
 * next full run is needed. Idle trigger runs before then only read one
 * property. Pure: replays the same decision (`planTick`) one minute ahead at
 * a time on the rows and log already read, and wakes at the first minute
 * that would send or skip something: the gap ending, the window opening, a
 * place freeing under the cap, Google's hold ending. A row stuck "sending"
 * wakes when the stuck check would pick it up. Never later than
 * MAX_WAKE_MS, so edits made directly in the Sheet are seen within 15
 * minutes; actions from the extension clear the wake time.
 */
export function nextWakeMs(
  input: PlanInput,
  capFor: (at: Date) => number,
  stuck: { rows: readonly QueueRow[]; afterMs: number },
): number {
  const start = input.now.getTime();
  let wake = start + MAX_WAKE_MS;
  for (const row of stuck.rows) {
    if (row.status !== "sending") continue;
    const since = Date.parse(row.updatedAt);
    wake = Math.min(wake, Number.isNaN(since) ? start + MIN : since + stuck.afterMs + MIN);
  }
  for (let at = start + MIN; at < wake; at += MIN) {
    const when = new Date(at);
    const plan = planTick({ ...input, now: when, dailyCap: capFor(when) });
    if (plan.send !== null || plan.skips.length > 0) {
      wake = at;
      break;
    }
  }
  return Math.max(start + MIN, wake) - WAKE_SLACK_MS;
}
