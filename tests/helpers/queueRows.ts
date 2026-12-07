/** A queue row as listQueue returns it. */
import type { QueueItemView } from "@/shared/types";

export const row = (over: Partial<QueueItemView>): QueueItemView => ({
  id: "x",
  campaignId: "c1",
  batchId: "c1",
  approvedAt: "2026-12-07T01:00:00.000Z",
  to: "a@x.co",
  recipientTimeZone: "",
  subject: "Hello",
  status: "queued",
  statusReason: "",
  attempts: "0",
  scheduledAt: "",
  sentAt: "",
  updatedAt: "2026-12-07T01:00:00.000Z",
  ...over,
});
