import type { prisma as appPrisma } from "@/server/lib/prisma";

type Db = typeof appPrisma;

/**
 * Items a person has borrowed and not returned, with how many. Shared by the app's own
 * "Check in" page (itemRecord.getUserLoanedItems) and the dashboard summary.
 *
 * Assets: the person's latest record for the item says loaned. Consumables: loans minus returns.
 */
export async function currentLoans(prisma: Db, userId: string) {
  const itemIds = await prisma.itemRecord.findMany({
    where: {
      actionByUserId: userId,
      loaned: true,
      item: { consumable: { is: null } },
    },
    select: { itemId: true },
    distinct: ["itemId"],
  });

  const loans = await Promise.all(
    itemIds.map(async ({ itemId }) => {
      const records = await prisma.itemRecord.findMany({
        where: { actionByUserId: userId, itemId },
        orderBy: { createdAt: "desc" },
        include: {
          item: { include: { location: true, consumable: true } },
          actionBy: true,
          performedBy: true,
        },
      });
      const latest = records[0];
      if (!latest) return undefined;
      if (!latest.item.consumable) {
        return latest.loaned
          ? { ...latest, loanedQty: latest.quantity }
          : undefined;
      }
      const loanedQty = records.reduce(
        (n, r) => n + (r.loaned ? r.quantity : -r.quantity),
        0,
      );
      return loanedQty === 0 ? undefined : { ...latest, loanedQty };
    }),
  );
  return loans.filter((l) => l !== undefined);
}
