import type { AppRouter } from "@/server/api/routers/_app";
import type { inferProcedureOutput } from "@trpc/server";
import { useState } from "react";
import { MapPin, Package } from "lucide-react";
import { Checkbox } from "@monashautomation/ui/checkbox";
import { ItemLink } from "@/components/item-link";
import { formatDate, formatDaysAgo } from "@/lib/format";
import { cn } from "@/lib/utils";

type GetItemRecordType = NonNullable<
  inferProcedureOutput<AppRouter["itemRecord"]["get"]>
>;

interface CheckinItemProps {
  record: GetItemRecordType & { loanedQty: number };
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

/** One thing you have: what, which unit, since when, and where it goes back. */
export default function CheckinItem({
  record,
  checked,
  onCheckedChange,
}: CheckinItemProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const checkboxId = `return-${record.itemId}`;
  const showImage = !!record.item.image && !imageFailed;

  return (
    <li
      className={cn(
        "flex items-start gap-3 rounded-lg border bg-card p-3 sm:items-center sm:gap-4 sm:p-4",
        checked ? "border-primary ring-2 ring-primary/20" : "border-border",
      )}
    >
      <Checkbox
        id={checkboxId}
        checked={checked}
        onCheckedChange={(value) => onCheckedChange(value === true)}
        aria-label={`Return ${record.item.name} (${record.item.serial})`}
        className="mt-1 size-5 sm:mt-0"
      />

      <div className="relative hidden size-14 shrink-0 overflow-hidden rounded-md border bg-muted sm:block">
        {showImage ? (
          <img
            loading="lazy"
            src={`/api/items/${record.itemId}/image`}
            alt=""
            width={56}
            height={56}
            className="size-full object-cover"
            onError={() => setImageFailed(true)}
          />
        ) : (
          <div className="flex size-full items-center justify-center text-muted-foreground">
            <Package className="size-6" aria-hidden />
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h3 className="min-w-0 break-words">
          <ItemLink id={record.itemId} name={record.item.name} />
        </h3>
        <p className="text-sm text-muted-foreground">
          <span className="font-mono">{record.item.serial}</span>
          {" · "}
          <span title={formatDate(record.createdAt)}>
            Borrowed {formatDaysAgo(record.createdAt)}
          </span>
          {record.performedBy ? ` · lent by ${record.performedBy.name}` : null}
        </p>
        <p className="flex items-start gap-1 text-sm text-muted-foreground">
          <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">
            Goes back to {record.item.location?.name ?? "its usual place"}
          </span>
        </p>
        {record.notes ? (
          <p className="text-sm break-words">Note: {record.notes}</p>
        ) : null}
      </div>
    </li>
  );
}
