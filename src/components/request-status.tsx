import { StatusBadge } from "@monashautomation/ui/status-badge";
import type { RequestStatusType } from "@/server/schema/consumableRequest.schema";
import { REQUEST_STATUS } from "@/lib/request-status";

export function RequestStatus({ status }: { status: RequestStatusType }) {
  const v = REQUEST_STATUS[status];
  return <StatusBadge tone={v.tone}>{v.label}</StatusBadge>;
}
