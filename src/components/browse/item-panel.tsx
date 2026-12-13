import { Button } from "@monashautomation/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@monashautomation/ui/sheet";
import { ArrowLeft, Info } from "lucide-react";
import { useState } from "react";
import { Route, Routes } from "react-router-dom";
import { ItemRowActions } from "@/components/data-table/item-row-actions";
import { ItemStatusBadge } from "@/components/data-table/item-status-badge";
import {
  locationText,
  type GroupableItem,
  type ItemGroup,
} from "@/lib/item-groups";
import ItemDetails from "@/pages/ItemDetails";
import { AvailabilityBadge, ItemThumb, TagChips } from "./item-bits";

/**
 * Everything about one item: each unit (serial, where it is, who has it) with its own
 * actions, and the full details page for a unit one tap away.
 */
export function ItemPanel<T extends GroupableItem>({
  group,
  onClose,
  itemInCart,
  onAddToCart,
  onModify,
  onDelete,
  isAdmin,
  isDeleting,
  onChanged,
}: {
  group: ItemGroup<T> | null;
  onClose: () => void;
  itemInCart: (id: string) => boolean;
  onAddToCart: (item: T) => void;
  onModify: (item: T) => void;
  onDelete: (item: T) => void;
  isAdmin: boolean;
  isDeleting?: boolean;
  onChanged?: () => void;
}) {
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const close = () => {
    setDetailsId(null);
    onClose();
  };

  return (
    <Sheet
      open={group !== null}
      onOpenChange={(open) => (!open ? close() : null)}
    >
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-xl">
        {group ? (
          detailsId ? (
            <>
              <SheetHeader className="border-b border-border p-4">
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-fit"
                  onClick={() => setDetailsId(null)}
                >
                  <ArrowLeft className="size-4" aria-hidden />
                  Back to {group.name}
                </Button>
                <SheetTitle className="sr-only">Item details</SheetTitle>
                <SheetDescription className="sr-only">
                  Full details of one {group.name}.
                </SheetDescription>
              </SheetHeader>
              <div className="min-h-0 flex-1 overflow-y-auto p-4">
                <Routes>
                  <Route
                    path="*"
                    element={
                      <ItemDetails passedId={detailsId} callback={onChanged} />
                    }
                  />
                </Routes>
              </div>
            </>
          ) : (
            <>
              <SheetHeader className="gap-3 border-b border-border p-4">
                <div className="flex items-start gap-3">
                  <ItemThumb group={group} />
                  <div className="min-w-0 flex-1">
                    <SheetTitle className="text-xl">{group.name}</SheetTitle>
                    <SheetDescription>{locationText(group)}</SheetDescription>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <AvailabilityBadge group={group} />
                  <TagChips group={group} max={8} />
                </div>
              </SheetHeader>
              <ul className="min-h-0 flex-1 divide-y divide-border overflow-y-auto">
                {group.units.map(({ item, state, heldByMe }) => (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-2 p-4"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-mono text-sm">
                        {item.serial}
                      </p>
                      <p className="text-sm break-words text-muted-foreground">
                        {item.location?.name ?? "No location"}
                        {item.consumable
                          ? ` · ${item.consumable.available} of ${item.consumable.total} in stock`
                          : null}
                      </p>
                    </div>
                    {item.consumable ? null : (
                      <ItemStatusBadge state={state} heldByMe={heldByMe} />
                    )}
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setDetailsId(item.id)}
                        aria-label={`Details for ${item.serial}`}
                      >
                        <Info className="size-4" aria-hidden />
                        Details
                      </Button>
                      <ItemRowActions
                        consumable={item.consumable !== null}
                        loanState={state}
                        heldByMe={heldByMe}
                        inCart={itemInCart(item.id)}
                        isAdmin={isAdmin}
                        isDeleting={isDeleting}
                        onAddToCart={() => onAddToCart(item)}
                        onModify={() => onModify(item)}
                        onDelete={() => onDelete(item)}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
