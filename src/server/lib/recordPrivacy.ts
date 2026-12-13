/**
 * Who may see whose loan records.
 *
 * Admins see everything. A member sees their own records, and on an item they may also
 * see who has it right now (the current holder), because the item page has to say
 * "on loan" and to whom. Anyone else's history, including who returned an item last,
 * stays with admins.
 */

export interface Viewer {
  id: string;
  role?: string | null;
}

export const isAdmin = (viewer: Viewer) => viewer.role === "admin";

interface RecordLike {
  loaned: boolean;
  createdAt: Date | string;
  actionByUserId: string;
}

const newestFirst = <T extends RecordLike>(a: T, b: T) =>
  new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();

/**
 * The latest record with the person stripped out: enough to tell the item is back in
 * storage, nothing about who had it.
 */
function anonymise<T extends RecordLike>(record: T): T {
  const copy = { ...record } as Record<string, unknown>;
  copy.actionByUserId = "";
  if ("actionBy" in copy)
    copy.actionBy = { id: "", name: "A member", email: "" };
  if ("performedByUserId" in copy) copy.performedByUserId = null;
  if ("performedBy" in copy) copy.performedBy = null;
  if ("notes" in copy) copy.notes = null;
  return copy as T;
}

/**
 * One item's records as this viewer may see them, newest first. Pure.
 *
 * Members get their own records, the current holder's loan record, and otherwise the
 * latest record anonymised so the item's state (in storage / on loan) stays correct.
 */
export function visibleItemRecords<T extends RecordLike>(
  records: T[],
  viewer: Viewer,
): T[] {
  const sorted = [...records].sort(newestFirst);
  if (isAdmin(viewer)) return sorted;

  const latest = sorted[0];
  return sorted.flatMap((record) => {
    if (record.actionByUserId === viewer.id) return [record];
    if (record !== latest) return [];
    // The latest record decides the item's state; keep it.
    if (record.loaned) {
      // The current holder may be shown, but not the note on the loan.
      const holder = { ...record } as Record<string, unknown>;
      if ("notes" in holder) holder.notes = null;
      return [holder as T];
    }
    return [anonymise(record)];
  });
}

/** Apply visibleItemRecords to every item in a list. */
export function withVisibleRecords<
  I extends { ItemRecords: R[] },
  R extends RecordLike,
>(items: I[], viewer: Viewer): I[] {
  if (isAdmin(viewer)) return items;
  return items.map((item) => ({
    ...item,
    ItemRecords: visibleItemRecords(item.ItemRecords, viewer),
  }));
}

/**
 * The record filter for listing activity: admins may filter by anyone, members only
 * ever get their own records, whatever userId they ask for.
 */
export function activityWhere(
  viewer: Viewer,
  input: { itemId?: string; userId?: string },
) {
  const userId = isAdmin(viewer) ? input.userId : viewer.id;
  return {
    ...(input.itemId ? { itemId: input.itemId } : {}),
    ...(userId ? { actionByUserId: userId } : {}),
  };
}
