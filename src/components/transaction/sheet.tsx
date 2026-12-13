import React from "react";
import { Link } from "react-router-dom";
import { History, MapPin } from "lucide-react";
import type { inferProcedureOutput } from "@trpc/server";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@monashautomation/ui/sheet";
import { Button } from "@monashautomation/ui/button";
import { StatusBadge } from "@monashautomation/ui/status-badge";
import { UserAvatar } from "@/components/user/UserAvatar";
import { ItemLink } from "@/components/item-link";
import type { AppRouter } from "@/server/api/routers/_app";
import {
  formatDateTime,
  MOVEMENT_LABEL,
  MOVEMENT_TONE,
  movementKind,
} from "@/lib/format";

type GetItemRecordsOutput = inferProcedureOutput<
  AppRouter["itemRecord"]["get"]
>;

interface Props {
  isSidebarOpen: boolean;
  setIsSidebarOpen: React.Dispatch<React.SetStateAction<boolean>>;
  selectedRow: GetItemRecordsOutput;
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words">{children}</dd>
    </div>
  );
}

function Person({ name, image }: { name: string; image?: string | null }) {
  return (
    <span className="flex items-center gap-2">
      <UserAvatar name={name} image={image} size="sm" />
      {name}
    </span>
  );
}

/** One borrow, return or take: what, which unit, who, when, and where to go next. */
export default function TransactionDetailsSheet({
  isSidebarOpen,
  setIsSidebarOpen,
  selectedRow,
}: Props) {
  if (!selectedRow) return null;
  const kind = movementKind(selectedRow);
  const item = selectedRow.item;
  const isConsumable = !!item?.consumable;

  return (
    <Sheet open={isSidebarOpen} onOpenChange={setIsSidebarOpen}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="gap-2 border-b border-border p-4">
          <div className="flex items-center gap-2">
            <StatusBadge tone={MOVEMENT_TONE[kind]}>
              {MOVEMENT_LABEL[kind]}
            </StatusBadge>
            <span className="text-sm text-muted-foreground">
              {formatDateTime(selectedRow.createdAt)}
            </span>
          </div>
          <SheetTitle className="text-xl break-words">
            {item?.name ?? "Unknown item"}
          </SheetTitle>
          <SheetDescription>
            {kind === "borrowed"
              ? `${selectedRow.actionBy?.name ?? "Someone"} borrowed this unit.`
              : kind === "returned"
                ? `${selectedRow.actionBy?.name ?? "Someone"} returned this unit.`
                : `${selectedRow.actionBy?.name ?? "Someone"} took ${selectedRow.quantity} from stock.`}
          </SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Item">
              {item ? <ItemLink id={item.id} name={item.name} /> : "Unknown"}
            </Field>
            <Field label="Serial">
              <span className="font-mono">{item?.serial ?? "Unknown"}</span>
            </Field>
            <Field label="Kept at">
              <span className="inline-flex items-start gap-1">
                <MapPin
                  className="mt-1 size-3.5 shrink-0 text-muted-foreground"
                  aria-hidden
                />
                {item?.location?.name ?? "No location"}
              </span>
            </Field>
            {isConsumable ? (
              <Field label="Quantity">{selectedRow.quantity}</Field>
            ) : null}
            <Field
              label={
                kind === "borrowed"
                  ? "Borrowed by"
                  : kind === "returned"
                    ? "Returned by"
                    : "Taken by"
              }
            >
              {selectedRow.actionBy ? (
                <Person
                  name={selectedRow.actionBy.name}
                  image={selectedRow.actionBy.image}
                />
              ) : (
                "Unknown"
              )}
            </Field>
            {selectedRow.performedBy ? (
              <Field
                label={
                  kind === "borrowed"
                    ? "Lent by (admin)"
                    : "Recorded by (admin)"
                }
              >
                <Person
                  name={selectedRow.performedBy.name}
                  image={selectedRow.performedBy.image}
                />
              </Field>
            ) : null}
          </dl>

          <div className="mt-6">
            <h3 className="text-sm text-muted-foreground">Note</h3>
            <p className="mt-1 whitespace-pre-wrap break-words">
              {selectedRow.notes ?? (
                <span className="text-muted-foreground">No note.</span>
              )}
            </p>
          </div>
        </div>

        {item ? (
          <div className="flex flex-wrap gap-2 border-t border-border p-4">
            <Button asChild>
              <Link to={`/item/${item.id}`}>Open item</Link>
            </Button>
            <Button variant="outline" asChild>
              <Link
                to={`/activity?item=${item.id}`}
                onClick={() => setIsSidebarOpen(false)}
              >
                <History aria-hidden />
                Item history
              </Link>
            </Button>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
