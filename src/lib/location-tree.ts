export interface FlatLocation {
  id: string;
  name: string;
  parentId: string | null;
  assets: number;
  consumables: number;
}

export interface LocationNode {
  id: string;
  name: string;
  /** Items of the kind being browsed here and in every place inside it. */
  count: number;
  children: LocationNode[];
}

/**
 * Flat locations to a tree for one kind of item, children sorted by name. Places with
 * nothing of that kind (here or inside them) are left out, except `keepId` and its
 * ancestors, so the place being browsed never disappears. Pure.
 */
export function buildLocationTree(
  locations: FlatLocation[],
  kind: "assets" | "consumables",
  keepId?: string | null,
): LocationNode[] {
  const byParent = new Map<string | null, FlatLocation[]>();
  for (const l of locations) {
    const key = l.parentId ?? null;
    byParent.set(key, [...(byParent.get(key) ?? []), l]);
  }
  const keep = new Set(keepId ? locationPath(locations, keepId) : []);
  const seen = new Set<string>();

  const build = (parentId: string | null): LocationNode[] =>
    (byParent.get(parentId) ?? [])
      .filter((l) => !seen.has(l.id))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((l) => {
        seen.add(l.id); // guards against a cycle in bad data
        const children = build(l.id);
        const count = l[kind] + children.reduce((n, c) => n + c.count, 0);
        return { id: l.id, name: l.name, count, children };
      })
      .filter((n) => n.count > 0 || keep.has(n.id));

  return build(null);
}

/** Ids from the top-level place down to `id`, inclusive. Pure. */
export function locationPath(locations: FlatLocation[], id: string): string[] {
  const byId = new Map(locations.map((l) => [l.id, l]));
  const path: string[] = [];
  let current = byId.get(id);
  while (current && !path.includes(current.id)) {
    path.unshift(current.id);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return path;
}
