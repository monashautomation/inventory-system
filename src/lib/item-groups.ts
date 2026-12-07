import { getLoanState, type LoanState } from "@/lib/loan";

interface TagLike {
  id: string;
  name: string;
  type: string;
  colour: string;
}

export interface GroupableItem {
  id: string;
  name: string;
  serial: string;
  image: string | null;
  stored: boolean;
  location: { id: string; name: string } | null;
  tags: TagLike[];
  consumable: { available: number; total: number; minStock: number } | null;
  ItemRecords?: {
    loaned: boolean;
    createdAt: Date | string;
    actionByUserId?: string | null;
  }[];
}

export interface Unit<T extends GroupableItem> {
  item: T;
  state: LoanState;
  heldByMe: boolean;
}

/** Every unit of one item name, as one row or card. */
export interface ItemGroup<T extends GroupableItem> {
  name: string;
  units: Unit<T>[];
  /** A unit with a photo, for the thumbnail. */
  imageItemId: string | null;
  tags: TagLike[];
  locations: string[];
  /** Assets: units in storage. Consumables: stock available. */
  available: number;
  /** Assets: units. Consumables: total stock. */
  total: number;
  /** Units the signed-in person has on loan. */
  heldByMe: number;
  /** Consumables at or under their minimum stock. */
  lowStock: boolean;
  consumable: boolean;
}

/** Items (already sorted by name) to one group per name, keeping that order. Pure. */
export function groupItems<T extends GroupableItem>(
  items: T[],
  currentUserId?: string | null,
): ItemGroup<T>[] {
  const groups = new Map<string, ItemGroup<T>>();
  for (const item of items) {
    let group = groups.get(item.name);
    if (!group) {
      group = {
        name: item.name,
        units: [],
        imageItemId: null,
        tags: [],
        locations: [],
        available: 0,
        total: 0,
        heldByMe: 0,
        lowStock: false,
        consumable: item.consumable !== null,
      };
      groups.set(item.name, group);
    }
    const { state, heldByMe } = getLoanState(item, currentUserId);
    group.units.push({ item, state, heldByMe });
    if (!group.imageItemId && item.image) group.imageItemId = item.id;
    for (const tag of item.tags) {
      if (!group.tags.some((t) => t.id === tag.id)) group.tags.push(tag);
    }
    const where = item.location?.name;
    if (where && !group.locations.includes(where)) group.locations.push(where);
    if (item.consumable) {
      group.available += item.consumable.available;
      group.total += item.consumable.total;
      if (item.consumable.available <= item.consumable.minStock)
        group.lowStock = true;
    } else {
      group.total += 1;
      if (state === "stored") group.available += 1;
      if (heldByMe) group.heldByMe += 1;
    }
  }
  return [...groups.values()];
}

/** "3 of 5 available", "In storage", "On loan", "12 in stock"… Pure. */
export function availabilityText<T extends GroupableItem>(
  group: ItemGroup<T>,
): string {
  if (group.consumable) return `${group.available} of ${group.total} in stock`;
  if (group.total === 1) {
    const unit = group.units[0];
    if (!unit) return "";
    if (unit.state === "lab") return "Lab use";
    if (unit.state === "loaned")
      return unit.heldByMe ? "On loan to you" : "On loan";
    return "Available";
  }
  return `${group.available} of ${group.total} available`;
}

/** Where a type is kept: one place, or "3 places". Pure. */
export function locationText<T extends GroupableItem>(
  group: ItemGroup<T>,
): string {
  if (group.locations.length === 0) return "No location";
  if (group.locations.length === 1) return group.locations[0] ?? "";
  return `${group.locations.length} places`;
}

/** The first unit that can go straight into the cart, if any. Pure. */
export function firstAvailable<T extends GroupableItem>(
  group: ItemGroup<T>,
  inCart: (id: string) => boolean,
): T | null {
  return (
    group.units.find((u) => u.state === "stored" && !inCart(u.item.id))?.item ??
    null
  );
}
