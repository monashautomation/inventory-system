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

/** Catalogue cards: photo first, for browsing (and phones). */
export function ItemCards<T extends GroupableItem>({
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
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
      {groups.map((group) => (
        <li
          key={group.name}
          className="flex flex-col overflow-hidden rounded-xl border border-border bg-card"
        >
          <button
            type="button"
            onClick={() => onOpen(group)}
            className="flex flex-1 flex-col gap-2 p-2 text-left outline-none hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <ItemThumb group={group} size="lg" />
            <span className="line-clamp-2 font-semibold leading-snug">
              {group.name}
            </span>
            <span className="truncate text-sm text-muted-foreground">
              {locationText(group)}
            </span>
            <AvailabilityBadge group={group} />
            <TagChips group={group} max={2} />
          </button>
          <div className="px-2 pb-2">
            <QuickAction
              group={group}
              itemInCart={itemInCart}
              onAddToCart={onAddToCart}
              className="w-full"
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
