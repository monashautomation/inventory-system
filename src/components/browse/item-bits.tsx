import { Badge } from "@monashautomation/ui/badge";
import { Button } from "@monashautomation/ui/button";
import { PackagePlus, ShoppingCart } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  availabilityText,
  firstAvailable,
  type GroupableItem,
  type ItemGroup,
} from "@/lib/item-groups";

/** The item's photo (from any unit that has one), or its first letter. */
export function ItemThumb({
  group,
  size = "sm",
}: {
  group: ItemGroup<GroupableItem>;
  size?: "sm" | "lg";
}) {
  const box =
    size === "lg" ? "aspect-[4/3] w-full rounded-lg" : "size-12 rounded-md";
  if (group.imageItemId) {
    return (
      <img
        src={`/api/items/${group.imageItemId}/image`}
        alt=""
        loading="lazy"
        className={cn(box, "shrink-0 bg-muted object-cover")}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={cn(
        box,
        "grid shrink-0 place-items-center bg-muted font-semibold text-muted-foreground",
        size === "lg" ? "text-3xl" : "text-lg",
      )}
    >
      {group.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

/** Availability as a calm chip: green when you can take one, blue when all are out. */
export function AvailabilityBadge({
  group,
}: {
  group: ItemGroup<GroupableItem>;
}) {
  const text = availabilityText(group);
  if (group.consumable) {
    return (
      <Badge variant={group.lowStock ? "warning" : "success"}>{text}</Badge>
    );
  }
  if (group.available > 0) return <Badge variant="success">{text}</Badge>;
  if (group.units.every((u) => u.state === "lab"))
    return <Badge variant="secondary">{text}</Badge>;
  return <Badge variant="info">{text}</Badge>;
}

export function TagChips({
  group,
  max = 3,
}: {
  group: ItemGroup<GroupableItem>;
  max?: number;
}) {
  if (group.tags.length === 0) return null;
  const shown = group.tags.slice(0, max);
  return (
    <span className="flex flex-wrap gap-1">
      {shown.map((tag) => (
        <Badge key={tag.id} variant="outline" className="font-normal">
          {tag.name}
        </Badge>
      ))}
      {group.tags.length > max ? (
        <Badge variant="outline" className="font-normal">
          +{group.tags.length - max}
        </Badge>
      ) : null}
    </span>
  );
}

/**
 * The one thing you'd do from the list: put an available unit in the cart (assets) or ask
 * for more (consumables). Nothing when none can be taken; the panel explains why.
 */
export function QuickAction<T extends GroupableItem>({
  group,
  itemInCart,
  onAddToCart,
  className,
}: {
  group: ItemGroup<T>;
  itemInCart: (id: string) => boolean;
  onAddToCart: (item: T) => void;
  className?: string;
}) {
  if (group.consumable) {
    const item = group.units[0]?.item;
    if (!item) return null;
    return (
      <Button
        size="sm"
        variant="outline"
        className={className}
        onClick={() => onAddToCart(item)}
      >
        <PackagePlus className="size-4" aria-hidden />
        Request more
      </Button>
    );
  }
  const unit = firstAvailable(group, itemInCart);
  if (!unit) {
    const allInCart = group.units.some((u) => u.state === "stored");
    return allInCart ? (
      <Button size="sm" variant="outline" className={className} disabled>
        In cart
      </Button>
    ) : null;
  }
  return (
    <Button size="sm" className={className} onClick={() => onAddToCart(unit)}>
      <ShoppingCart className="size-4" aria-hidden />
      Add to cart
    </Button>
  );
}
