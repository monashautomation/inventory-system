import { router, userProcedure, adminProcedure } from "@/server/trpc";
import { prisma } from "@/server/lib/prisma";
import { z } from "zod";
import {
  itemRecordUpdateInput,
  itemRecordInput,
} from "@/server/schema/itemRecord.schema";
import { resolveAvatarUrl } from "@/server/lib/avatar";
import { currentLoans } from "@/server/api/utils/itemRecord/currentLoans";
import {
  activityWhere,
  isAdmin,
  visibleItemRecords,
} from "@/server/lib/recordPrivacy";
import { TRPCError } from "@trpc/server";

function resolveUser<T extends { id: string; image: string | null }>(
  user: T,
): T {
  return { ...user, image: resolveAvatarUrl(user.id, user.image) };
}

function resolveRecordUsers<
  T extends {
    actionBy: { id: string; image: string | null };
    performedBy: { id: string; image: string | null } | null;
  },
>(record: T): T {
  return {
    ...record,
    actionBy: resolveUser(record.actionBy),
    performedBy: record.performedBy ? resolveUser(record.performedBy) : null,
  };
}

export const itemRecordRouter = router({
  create: adminProcedure.input(itemRecordInput).mutation(async ({ input }) => {
    return prisma.itemRecord.create({
      data: input,
      include: { actionBy: true, item: true },
    });
  }),

  get: userProcedure
    .meta({
      mcp: {
        name: "itemRecord_get",
        enabled: true,
        description:
          "Get a single transaction record by its ID, including the user and item details",
      },
    })
    .input(z.object({ id: z.uuid() }))
    .query(async ({ input, ctx }) => {
      const record = await prisma.itemRecord.findUnique({
        where: { id: input.id },
        include: {
          actionBy: true,
          performedBy: true,
          item: { include: { location: true, consumable: true } },
        },
      });
      if (!record) return null;
      // Members may only open their own records.
      if (!isAdmin(ctx.user) && record.actionByUserId !== ctx.user.id) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "No such record.",
        });
      }
      return resolveRecordUsers(record);
    }),

  update: adminProcedure
    .input(
      z.object({
        id: z.uuid(),
        data: itemRecordUpdateInput,
      }),
    )
    .mutation(async ({ input }) => {
      return prisma.itemRecord.update({
        where: { id: input.id },
        data: input.data,
        include: { actionBy: true, item: true },
      });
    }),

  delete: adminProcedure
    .input(z.object({ id: z.uuid() }))
    .mutation(async ({ input }) => {
      return prisma.itemRecord.delete({
        where: { id: input.id },
      });
    }),

  list: userProcedure
    .meta({
      mcp: {
        name: "itemRecord_list",
        enabled: true,
        description:
          "List transaction records with pagination, newest first. Admins see everyone's records and can filter by itemId and userId; members only ever get their own records. Max page size is 100, starting from page 0.",
      },
    })
    .input(
      z.object({
        itemId: z.uuid().optional(),
        userId: z.string().optional(),
        page: z.number().min(0).default(0), // Add page input
        pageSize: z.number().min(1).max(100).default(10), // Add pageSize input
      }),
    )
    .query(async ({ input, ctx }) => {
      const { page, pageSize } = input;
      // Admins see everyone; members only ever see their own records, whatever they ask.
      const where = activityWhere(ctx.user, input);
      const [rawTransactions, totalCount] = await Promise.all([
        prisma.itemRecord.findMany({
          where,
          include: {
            actionBy: true,
            performedBy: true,
            item: { include: { location: true, consumable: true } },
          },
          orderBy: { createdAt: "desc" },
          skip: page * pageSize,
          take: pageSize,
        }),
        prisma.itemRecord.count({ where }),
      ]);
      return {
        transactions: rawTransactions.map(resolveRecordUsers),
        totalCount,
        page,
        pageSize,
        pageCount: Math.ceil(totalCount / pageSize),
      };
    }),

  getAuditTrail: userProcedure
    .meta({
      mcp: {
        name: "itemRecord_getAuditTrail",
        enabled: true,
        description:
          "Get the transaction records for a specific item by its ID. Admins get the full trail; members get their own records and the current holder.",
      },
    })
    .input(z.object({ itemId: z.uuid() }))
    .query(async ({ input, ctx }) => {
      const records = await prisma.itemRecord.findMany({
        where: { itemId: input.itemId },
        include: { actionBy: true },
      });
      return visibleItemRecords(records, ctx.user);
    }),

  getUserLoanedItems: userProcedure
    .meta({
      mcp: {
        name: "itemRecord_getUserLoanedItems",
        enabled: true,
        description:
          "Get all items currently loaned by the authenticated user, with their loaned quantities",
      },
    })
    .query(({ ctx }) => currentLoans(ctx.prisma, ctx.user.id)),
});
