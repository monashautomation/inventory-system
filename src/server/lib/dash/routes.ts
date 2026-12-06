import type { Hono } from "hono";
import { prisma } from "@/server/lib/prisma";
import { logger as rootLogger } from "@/server/lib/logger";
import {
  bearerToken,
  personTokenConfig,
  verifyPersonToken,
} from "./personToken";
import { dashSummary } from "./summary";

const logger = rootLogger.child({ module: "dash-api" });

/**
 * Data for the Automation Dashboard, for the person whose token it is (never anyone else):
 *   GET /api/dash/v1/summary → { loans, prints }
 * 401 without a valid person token, 503 when PERSON_TOKEN_* isn't configured. A person who has
 * never signed in to Inventory has nothing here, so they get empty lists.
 */
export function mountDashRoutes(app: Hono): void {
  app.get("/api/dash/v1/summary", async (c) => {
    c.header("Cache-Control", "no-store");
    const config = personTokenConfig();
    if (!config) return c.json({ error: "not configured" }, 503);

    const token = bearerToken(c.req.header("authorization"));
    const sub = token ? await verifyPersonToken(token, config) : null;
    if (!sub) return c.json({ error: "unauthorized" }, 401);

    const account = await prisma.account.findFirst({
      where: { providerId: "authentik", accountId: sub },
      select: { user: { select: { id: true, banned: true } } },
    });
    if (!account) return c.json({ loans: [], prints: [] });
    if (account.user.banned) return c.json({ error: "forbidden" }, 403);

    try {
      return c.json(await dashSummary(prisma, account.user.id));
    } catch (err) {
      logger.error({ err, userId: account.user.id }, "dash summary failed");
      return c.json({ error: "unavailable" }, 500);
    }
  });
}
