import type { prisma as appPrisma } from "@/server/lib/prisma";
import { currentLoans } from "@/server/api/utils/itemRecord/currentLoans";

type Db = typeof appPrisma;

/** Prints finished longer ago than this drop off the dashboard. */
const RECENT_PRINT_MS = 7 * 86_400_000;

export type PrintState = "waiting" | "finished" | "failed" | "cancelled";

export interface DashSummary {
  loans: {
    id: string;
    itemId: string;
    name: string;
    serial: string;
    quantity: number;
    since: string;
    location: string | null;
    path: string;
  }[];
  prints: {
    id: string;
    name: string;
    state: PrintState;
    printer: string | null;
    createdAt: string;
    endedAt: string | null;
    path: string;
  }[];
}

/** Bambuddy's terminal statuses (see printQueuePoller) folded into what a person cares about. */
export function printState(captured: string | null): PrintState {
  if (captured === null) return "waiting";
  if (captured === "completed") return "finished";
  if (captured === "cancelled" || captured === "skipped") return "cancelled";
  return "failed";
}

/** This person's loans and recent prints, as data for the dashboard. Paths are relative to this app. */
export async function dashSummary(
  prisma: Db,
  userId: string,
  now = new Date(),
): Promise<DashSummary> {
  const [loans, prints] = await Promise.all([
    currentLoans(prisma, userId),
    prisma.printQueueSubmission.findMany({
      where: {
        userId,
        OR: [
          { capturedStatus: null },
          { capturedAt: { gte: new Date(now.getTime() - RECENT_PRINT_MS) } },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        archiveName: true,
        createdAt: true,
        capturedStatus: true,
        capturedCompletedAt: true,
        capturedAt: true,
        capturedPrinterName: true,
      },
    }),
  ]);

  return {
    loans: loans
      .map((l) => ({
        id: l.id,
        itemId: l.item.id,
        name: l.item.name,
        serial: l.item.serial,
        quantity: l.loanedQty,
        since: l.createdAt.toISOString(),
        location: l.item.location?.name ?? null,
        path: `/item/${encodeURIComponent(l.item.id)}`,
      }))
      .sort((a, b) => a.since.localeCompare(b.since)),
    prints: prints.map((p) => ({
      id: p.id,
      name: p.archiveName ?? "Print",
      state: printState(p.capturedStatus),
      printer: p.capturedPrinterName,
      createdAt: p.createdAt.toISOString(),
      endedAt: (p.capturedCompletedAt ?? p.capturedAt)?.toISOString() ?? null,
      path: "/printing/my-prints",
    })),
  };
}
