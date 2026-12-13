import { router, userProcedure } from "@/server/trpc";
import { prisma } from "@/server/lib/prisma";
import { z } from "zod";
import { buildQrUrl, getQrBaseUrl } from "@/server/lib/qrUrl";
import { visibleItemRecords } from "@/server/lib/recordPrivacy";
import { logger as rootLogger } from "@/server/lib/logger";

const logger = rootLogger.child({ module: "router:qr" });

export const qrRouter = router({
  generateUrl: userProcedure
    .meta({
      mcp: {
        name: "qr_generateUrl",
        enabled: true,
        description: "Generate a QR code URL for an item by its ID",
      },
    })
    .input(z.object({ id: z.uuid() }))
    .query(async ({ input }) => {
      //TODO: Make this generate location qr codes
      const item = await prisma.item.findUnique({ where: { id: input.id } });
      if (item) return buildQrUrl(getQrBaseUrl(), item.id);
      else
        return {
          ok: false as const,
          error: `Item not found`,
        };
    }),
  translatePath: userProcedure
    .meta({
      mcp: {
        name: "qr_translatePath",
        enabled: true,
        description: "Translate a QR code path segment into an item page URL",
      },
    })
    .input(z.object({ path: z.string() }))
    .query(({ input }) => {
      //TODO: Make this handle location qr codes
      return `/item/${input.path.split("/")[0]}`;
    }),

  scan: userProcedure
    .meta({
      mcp: {
        name: "qr_scan",
        enabled: true,
        description:
          "Look up an item by its QR code URL. Returns full item details including location, tags, consumable info, and transaction records",
      },
    })
    .input(z.object({ url: z.string() }))
    .query(async ({ input, ctx }) => {
      const arr = input.url.split("/");
      const item = await prisma.item.findUnique({
        where: { id: arr[arr.length - 1] },
        include: {
          location: true,
          tags: true,
          consumable: true,
          ItemRecords: true,
        },
      });
      if (item) {
        logger.debug({ itemId: item.id }, "Item found");
        return {
          ...item,
          ItemRecords: visibleItemRecords(item.ItemRecords, ctx.user),
        };
      } else
        return {
          ok: false as const,
          error: `Item not found`,
        };
    }),
});
