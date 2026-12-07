import type { Prisma } from "@prisma/client";

/** At most this many words count; the rest of a long query is ignored. */
const MAX_TERMS = 8;

/** Words from a search box: trimmed, de-duplicated, lower-cased. Pure. */
export function searchTerms(query: string | undefined | null): string[] {
  if (!query) return [];
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 0);
  return [...new Set(words)].slice(0, MAX_TERMS);
}

/**
 * Item search: every word must match somewhere (name, serial, notes, a tag's name or type,
 * or the location's name), so "m3 drawer" finds M3 screws kept in a drawer. Pure.
 */
export function itemSearchWhere(
  query: string | undefined | null,
): Prisma.ItemWhereInput {
  const terms = searchTerms(query);
  if (terms.length === 0) return {};
  const contains = (value: string) => ({
    contains: value,
    mode: "insensitive" as const,
  });
  return {
    AND: terms.map((term) => ({
      OR: [
        { name: contains(term) },
        { serial: contains(term) },
        { notes: contains(term) },
        { location: { name: contains(term) } },
        {
          tags: {
            some: { OR: [{ name: contains(term) }, { type: contains(term) }] },
          },
        },
      ],
    })),
  };
}
