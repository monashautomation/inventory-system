import { ChevronRight, MapPin } from "lucide-react";
import {
  locationText,
  type GroupableItem,
  type ItemGroup,
} from "@/lib/item-groups";
import {
  AvailabilityBadge,
  ItemThumb,
  QuickAction,
  TagChips,
} from "./item-bits";

/**
 * One row per item: photo, name, tags, where it's kept and whether you can take one.
 * The row opens the side panel with every unit; the button does the common thing.
 */
export function ItemList<T extends GroupableItem>({
  groups,
  itemInCart,
  onAddToCart,
  onOpen,
}: {
  groups: ItemGroup<T>[];
  itemInCart: (id: string) => boolean;
  onAddToCart: (item: T) => void;
  onOpen: (group: ItemGroup<T>) => void;
}) {
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
      {groups.map((group) => (
        <li
          key={group.name}
          className="flex items-center gap-3 p-2 pr-3 hover:bg-accent/40"
        >
          <button
            type="button"
            onClick={() => onOpen(group)}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ItemThumb group={group} />
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="truncate font-semibold">{group.name}</span>
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                <span className="inline-flex min-w-0 items-center gap-1">
                  <MapPin className="size-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{locationText(group)}</span>
                </span>
                <span className="sm:hidden">
                  <AvailabilityBadge group={group} />
                </span>
                <TagChips group={group} />
              </span>
            </span>
            <span className="hidden shrink-0 sm:block">
              <AvailabilityBadge group={group} />
            </span>
          </button>
          <QuickAction
            group={group}
            itemInCart={itemInCart}
            onAddToCart={onAddToCart}
            className="hidden sm:inline-flex"
          />
          <ChevronRight
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden
          />
        </li>
      ))}
    </ul>
  );
}
