import type { StatusTone } from "@monashautomation/ui/status-badge";
import type { RequestStatusType } from "@/server/schema/consumableRequest.schema";

/** One set of words and colours for a restock request, wherever it shows. */
export const REQUEST_STATUS: Record<
  RequestStatusType,
  { label: string; tone: StatusTone }
> = {
  PENDING: { label: "Pending", tone: "warning" },
  ORDERED: { label: "Ordered", tone: "info" },
  RECEIVED: { label: "Received", tone: "success" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};
