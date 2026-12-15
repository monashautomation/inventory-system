import {
  router,
  userProcedure,
  adminProcedure,
  kioskProcedure,
} from "@/server/trpc";
import { logger as rootLogger } from "@/server/lib/logger";

const logger = rootLogger.child({ module: "router:print" });
import {
  type HmsErrorInfo,
  describeHmsErrors,
  hmsAttentionLevel,
  hmsErrorSummary,
} from "@/server/lib/hmsErrors";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isIP } from "node:net";
import { Prisma } from "@prisma/client";
import { prisma } from "@/server/lib/prisma";
import {
  buildPrintUploadFilename,
  hashBufferSha256,
  parsePrintUploadFilename,
  resolveStartedBy,
  resolveUniqueFilename,
  sanitizeFilename,
  validateGcodePayload,
} from "@/server/api/utils/print/print.utils";
import {
  uploadFile,
  downloadFile,
  presignDownload,
  buildPrintJobS3Key,
} from "@/server/lib/s3";
import {
  listBambuddyPrinters,
  getBambuddyPrinterStatus,
  resolveBambuddyPrinterId,
  uploadArchive as uploadBambuddyArchive,
  reprintArchive as reprintBambuddyArchive,
  pauseBambuddyPrint,
  resumeBambuddyPrint,
  clearBambuddyHmsErrors,
  stopBambuddyPrint,
  stopBambuddyCameraStream,
  clearBambuddyBuildPlate,
  configureAmsSlot,
  getInventoryAssignments,
  updateSpoolWeightUsed,
  listInventorySpools,
  listFilamentTypes,
  createInventorySpool,
  assignSpoolToSlot,
  unassignSpoolFromSlot,
  listQueue,
  type PrintQueueItemResponse,
  type AMSUnit,
  type AMSTray,
  type BambuddyPrinter,
  type HMSError,
} from "@/server/lib/bambuddy";
import {
  getAllCachedStatuses,
  refreshPrintCamCache,
} from "@/server/lib/printCamPoller";
import { getActiveProjects } from "@/server/lib/external-api";
import {
  getPrusaPrinterStatus,
  PrusaConnectError,
  sendPrusaJobCommand,
  sendPrusaPrint,
} from "@/server/lib/prusaConnect";
import {
  buildAmsSlots,
  buildExternalSlots,
} from "@/server/api/utils/print/amsMatching";

const printerTypeSchema = z.enum(["PRUSA", "BAMBU"]);

const printRatingTagSchema = z.enum([
  "GOOD",
  "FAILED",
  "STOPPED",
  "MECHANICAL_ISSUE",
  "FILAMENT_ISSUE",
  "WARPING",
  "STRINGING",
  "LAYER_SHIFT",
  "OTHER",
]);

const printRatingInput = z.object({
  bambuddyId: z.number().int().positive(),
  printerName: z.string().max(200).optional(),
  fileName: z.string().max(500).optional(),
  smiley: z.enum(["GOOD", "OKAY", "BAD"]),
  tags: z.array(printRatingTagSchema).default([]),
  notes: z.string().max(1000).optional(),
});

interface AmsTrayInfo {
  trayId: number;
  trayType: string;
  traySubBrands: string;
  trayColor: string;
  trayInfoIdx: string;
  remain: number;
  isEmpty: boolean;
}

const NO_AMS_TRAYS: AmsTrayInfo[] = [];

function hmsErrorMessage(errors: HMSError[]): string {
  return hmsErrorSummary(errors);
}

function prusaStateMessage(state: string, progressText = ""): string {
  switch (state.toUpperCase()) {
    case "PRINTING":
      return `Printing in progress${progressText}`;
    case "IDLE":
    case "READY":
    case "FINISHED":
      return "Ready";
    case "PAUSED":
      return "Paused";
    case "ATTENTION":
      return "Printer needs attention - check display";
    case "ERROR":
      return "Printer error - check display";
    case "STOPPED":
      return "Print stopped";
    case "BUSY":
      return "Printer is busy";
    default:
      return state;
  }
}
const isBlockedIp = (ip: string): boolean => {
  // Block loopback
  if (ip === "127.0.0.1" || ip === "::1" || ip.startsWith("127.")) return true;
  // Block IPv6 loopback/unspecified
  if (ip === "::" || ip === "0.0.0.0") return true;
  // Block cloud metadata endpoints (169.254.169.254)
  if (ip === "169.254.169.254") return true;
  // Block IPv6 link-local that maps to metadata
  if (ip.toLowerCase() === "fd00::a9fe:a9fe") return true;
  return false;
};

const ipAddressSchema = z
  .string()
  .refine((value) => isIP(value) !== 0, {
    message: "Invalid IP address",
  })
  .refine((value) => !isBlockedIp(value), {
    message: "This IP address is not allowed for printer connections.",
  });

const NULL_CHAR_RE = new RegExp(String.fromCharCode(0), "g");
const sanitizeDbText = (value: string, maxLength = 4000) =>
  value.replace(NULL_CHAR_RE, "").slice(0, maxLength);

const MAX_BAMBU_PRINT_FILE_SIZE_BYTES = 1024 * 1024 * 1024;

const printJobFilenameExists = async (candidate: string): Promise<boolean> => {
  const existing = await prisma.gcodePrintJob.findFirst({
    where: { originalFilename: candidate },
    select: { id: true },
  });
  return existing != null;
};

const validateUploadPayloadForPrinter = (
  printerType: "PRUSA" | "BAMBU",
  fileName: string,
  fileBuffer: Buffer,
) => {
  if (printerType === "PRUSA") {
    validateGcodePayload(fileName, fileBuffer);
    return;
  }

  if (!fileName.trim()) {
    throw new Error("File name is required.");
  }

  const lower = fileName.toLowerCase();
  if (!lower.endsWith(".3mf")) {
    throw new Error("Bambu printers currently support .3mf uploads only.");
  }

  if (fileBuffer.length === 0) {
    throw new Error(".3mf file cannot be empty.");
  }

  if (fileBuffer.length > MAX_BAMBU_PRINT_FILE_SIZE_BYTES) {
    throw new Error(".3mf file is too large. Max size is 1GB.");
  }
};

// Prusa Connect failures as tRPC errors: the printer's own refusal or a missing
// device is the caller's to fix (BAD_REQUEST / NOT_FOUND); anything else is ours.
const prusaTrpcError = (error: unknown, prefix: string) => {
  if (error instanceof TRPCError) return error;
  const message = `${prefix}: ${sanitizeDbText(error instanceof Error ? error.message : String(error), 500)}`;
  if (error instanceof PrusaConnectError) {
    if (error.status === 404)
      return new TRPCError({ code: "NOT_FOUND", message });
    if (error.status === undefined || error.status < 500)
      return new TRPCError({ code: "BAD_REQUEST", message });
  }
  logger.error({ err: error }, prefix);
  return new TRPCError({
    code: "INTERNAL_SERVER_ERROR",
    message: `${prefix}.`,
  });
};

// ─── Printer dispatch ────────────────────────────────────────────────────────

const dispatchToPrinter = async (params: {
  printerType: "PRUSA" | "BAMBU";
  printerName: string;
  ipAddress: string;
  fileBuffer?: Buffer;
  originalFilename: string;
  serialNumber?: string | null;
  mode?: "upload_only" | "start_only" | "upload_and_start";
  useAms?: boolean;
  amsMapping?: number[];
}) => {
  const {
    printerType,
    printerName,
    ipAddress,
    fileBuffer,
    originalFilename,
    serialNumber,
    mode = "upload_and_start",
    useAms,
    amsMapping,
  } = params;

  if (printerType === "PRUSA") {
    const printer = { name: printerName, serialNumber: serialNumber ?? null };
    if (mode !== "upload_only") {
      const status = await getPrusaPrinterStatus(printer).catch((error) => {
        throw prusaTrpcError(error, "Prusa status check failed");
      });
      if (!status.connected) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Printer is not connected to Prusa Connect.",
        });
      }
      const blockedStates = new Set([
        "PRINTING",
        "PAUSED",
        "BUSY",
        "ATTENTION",
      ]);
      if (blockedStates.has(status.state)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Printer is not ready to start a new job (state=${status.state}).`,
        });
      }
    }

    const printerPath = await sendPrusaPrint({
      printer,
      fileName: originalFilename,
      fileBuffer,
      mode,
    }).catch((error) => {
      throw prusaTrpcError(error, "Prusa dispatch failed");
    });

    return {
      dispatched: true,
      details:
        mode === "upload_only"
          ? `Sent file to the Prusa printer (${printerPath}) through Prusa Connect without starting it.`
          : `${mode === "start_only" ? "Start command sent to" : "File sent and print started on"} the Prusa printer through Prusa Connect (${printerPath}).`,
    };
  }

  // ─── Bambu dispatch via BambBuddy ──────────────────────────────────────────

  if (mode !== "upload_and_start") {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Separate upload/start flow is not supported for Bambu printers.",
    });
  }

  if (!fileBuffer) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "No file content provided for Bambu dispatch.",
    });
  }

  const bambuddyPrinterId = await resolveBambuddyPrinterId({
    ipAddress,
    serialNumber,
  });

  if (bambuddyPrinterId === null) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message:
        "Could not find this printer in BambuDuddy. Verify the printer is registered there.",
    });
  }

  // Check readiness via BambuDuddy
  try {
    const status = await getBambuddyPrinterStatus(bambuddyPrinterId);
    const state = status.state?.toUpperCase() ?? "";
    const blockedStates = new Set(["RUNNING", "PAUSE", "PREPARE", "PRINTING"]);
    if (blockedStates.has(state)) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Bambu printer is not ready to start a new job (state=${state}).`,
      });
    }
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    // Status check failure is non-fatal - proceed with dispatch
    logger.error({ err: error }, "BamBuddy status pre-check failed");
  }

  try {
    const archiveId = await uploadBambuddyArchive(originalFilename, fileBuffer);
    await reprintBambuddyArchive(archiveId, bambuddyPrinterId, {
      use_ams: useAms ?? true,
      ams_mapping: amsMapping ?? null,
      bed_levelling: true,
    });
  } catch (error) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Bambu dispatch via BambuDuddy failed: ${error instanceof Error ? error.message : "Unknown error"}`,
    });
  }

  return {
    dispatched: true,
    details: "File uploaded to Bambuddy and print dispatched.",
  };
};

// ─── Router ──────────────────────────────────────────────────────────────────

export const printRouter = router({
  getPrinters: userProcedure
    .meta({
      mcp: {
        name: "print_getPrinters",
        enabled: true,
        description: "List all configured 3D printers",
      },
    })
    .query(async ({ ctx }) => {
      // Never return the PrusaLink API key; the UI only needs to know one is set (INV-1).
      const printers = await ctx.prisma.printer.findMany({
        omit: { authToken: false },
        orderBy: { createdAt: "desc" },
      });
      return printers.map(({ authToken, ...printer }) => ({
        ...printer,
        hasAuthToken: Boolean(authToken),
      }));
    }),

  getProjects: userProcedure.query(async () => {
    return getActiveProjects();
  }),

  getPrinterStatus: userProcedure
    .meta({
      mcp: {
        name: "print_getPrinterStatus",
        enabled: true,
        description:
          "Get the current status of a printer by its IP address, including temperatures, print progress, and state",
      },
    })
    .input(
      z.object({
        printerIpAddress: ipAddressSchema,
      }),
    )
    .query(async ({ ctx, input }) => {
      const printer = await ctx.prisma.printer.findUnique({
        omit: { authToken: false },
        where: { ipAddress: input.printerIpAddress },
      });

      if (!printer) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Printer not found.",
        });
      }

      if (printer.type === "BAMBU") {
        try {
          const bambuddyId = await resolveBambuddyPrinterId({
            ipAddress: printer.ipAddress,
            serialNumber: printer.serialNumber,
          });

          if (bambuddyId === null) {
            return {
              state: "UNKNOWN",
              stateMessage:
                "Printer not found in Bambuddy. Verify it is registered there.",
              nozzleTemp: null,
              targetNozzleTemp: null,
              bedTemp: null,
              targetBedTemp: null,
              chamberTemp: null,
              progress: null,
              timeRemaining: null,
              timePrinting: null,
              fileName: null,
              filamentType: null,
              amsTrays: NO_AMS_TRAYS,
            };
          }

          const s = await getBambuddyPrinterStatus(bambuddyId);

          if (!s.connected) {
            return {
              state: "CONNECTING",
              stateMessage: "Connecting to Bambu printer\u2026",
              nozzleTemp: null,
              targetNozzleTemp: null,
              bedTemp: null,
              targetBedTemp: null,
              chamberTemp: null,
              progress: null,
              timeRemaining: null,
              timePrinting: null,
              fileName: null,
              filamentType: null,
              amsTrays: NO_AMS_TRAYS,
            };
          }

          const rawState = (s.state ?? "IDLE").toUpperCase();
          const progressText =
            s.progress != null ? ` (${Math.round(s.progress)}%)` : "";

          let state: string;
          let stateMessage: string;
          switch (rawState) {
            case "RUNNING":
            case "PRINTING":
              state = "PRINTING";
              stateMessage = `Printing in progress${progressText}`;
              break;
            case "PAUSE":
            case "PAUSED":
              state = "PAUSED";
              stateMessage = "Paused";
              break;
            case "FINISH":
            case "FINISHED":
              state = "FINISHED";
              stateMessage = "Finished";
              break;
            case "FAILED":
              state = "IDLE";
              stateMessage = "Last print failed";
              break;
            case "PREPARE":
              state = "BUSY";
              stateMessage = "Preparing";
              break;
            case "IDLE":
            default:
              state = rawState === "IDLE" ? "IDLE" : rawState;
              stateMessage = rawState === "IDLE" ? "Ready" : rawState;
              break;
          }

          const temps = s.temperatures ?? {};
          const amsTrays: AmsTrayInfo[] = (s.ams ?? []).flatMap((unit) =>
            unit.tray.map((tray) => ({
              trayId: unit.id * 4 + tray.id,
              trayType: tray.tray_type ?? "",
              traySubBrands: tray.tray_sub_brands ?? "",
              trayColor: tray.tray_color ?? "",
              trayInfoIdx: tray.tray_info_idx ?? "",
              remain: tray.remain,
              isEmpty:
                !tray.tray_type ||
                !tray.tray_color ||
                tray.tray_color === "00000000",
            })),
          );
          return {
            state,
            stateMessage,
            nozzleTemp: temps.nozzle ?? null,
            targetNozzleTemp: temps.target_nozzle ?? null,
            bedTemp: temps.bed ?? null,
            targetBedTemp: temps.target_bed ?? null,
            chamberTemp: temps.chamber ?? null,
            progress: s.progress ?? null,
            timeRemaining: s.remaining_time ?? null,
            timePrinting: null,
            fileName: s.subtask_name ?? s.current_print ?? s.gcode_file ?? null,
            filamentType: null,
            amsTrays,
          };
        } catch (error) {
          logger.error({ err: error }, "Bambuddy status check failed");
          return {
            state: "UNREACHABLE",
            stateMessage: "Could not reach Bambuddy.",
            nozzleTemp: null,
            targetNozzleTemp: null,
            bedTemp: null,
            targetBedTemp: null,
            chamberTemp: null,
            progress: null,
            timeRemaining: null,
            timePrinting: null,
            fileName: null,
            filamentType: null,
            amsTrays: NO_AMS_TRAYS,
          };
        }
      }

      try {
        const status = await getPrusaPrinterStatus(printer);
        const progressText =
          status.progress != null ? ` (${Math.round(status.progress)}%)` : "";
        return {
          state: status.state,
          stateMessage: status.connected
            ? prusaStateMessage(status.state, progressText)
            : "Printer is not connected to Prusa Connect.",
          nozzleTemp: status.nozzleTemp,
          targetNozzleTemp: status.targetNozzleTemp,
          bedTemp: status.bedTemp,
          targetBedTemp: status.targetBedTemp,
          progress: status.progress,
          timeRemaining:
            status.timeRemaining != null
              ? Math.ceil(status.timeRemaining / 60)
              : null,
          timePrinting: status.timePrinting,
          fileName: status.fileName,
          filamentType: status.filamentType,
          amsTrays: NO_AMS_TRAYS,
          chamberTemp: null,
        };
      } catch (error) {
        logger.error({ err: error }, "Prusa Connect status fetch failed");
        return {
          state: "UNREACHABLE",
          stateMessage:
            error instanceof PrusaConnectError && error.status === 404
              ? "Printer not found in Prusa Connect. Check its serial number."
              : "Could not reach Prusa Connect.",
          nozzleTemp: null,
          targetNozzleTemp: null,
          bedTemp: null,
          targetBedTemp: null,
          progress: null,
          timeRemaining: null,
          timePrinting: null,
          fileName: null,
          filamentType: null,
          amsTrays: NO_AMS_TRAYS,
          chamberTemp: null,
        };
      }
    }),

  pausePrint: userProcedure
    .input(z.object({ printerIpAddress: ipAddressSchema }))
    .mutation(async ({ ctx, input }) => {
      const printer = await ctx.prisma.printer.findUnique({
        omit: { authToken: false },
        where: { ipAddress: input.printerIpAddress },
      });
      if (!printer)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Printer not found.",
        });

      if (printer.type === "BAMBU") {
        const bambuddyId = await resolveBambuddyPrinterId({
          ipAddress: printer.ipAddress,
          serialNumber: printer.serialNumber,
        });
        if (bambuddyId === null)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Printer not found in Bambuddy.",
          });
        await pauseBambuddyPrint(bambuddyId).catch((err: unknown) => {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: `Pause failed: ${err instanceof Error ? err.message : String(err)}`,
          });
        });
        return { success: true, message: "Print paused." };
      }

      // Prusa: through Prusa Connect
      await sendPrusaJobCommand(printer, "pause_print").catch((error) => {
        throw prusaTrpcError(error, "Pause failed");
      });
      return { success: true, message: "Print paused." };
    }),

  resumePrint: userProcedure
    .input(z.object({ printerIpAddress: ipAddressSchema }))
    .mutation(async ({ ctx, input }) => {
      const printer = await ctx.prisma.printer.findUnique({
        omit: { authToken: false },
        where: { ipAddress: input.printerIpAddress },
      });
      if (!printer)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Printer not found.",
        });

      if (printer.type === "BAMBU") {
        const bambuddyId = await resolveBambuddyPrinterId({
          ipAddress: printer.ipAddress,
          serialNumber: printer.serialNumber,
        });
        if (bambuddyId === null)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Printer not found in Bambuddy.",
          });
        await resumeBambuddyPrint(bambuddyId).catch((err: unknown) => {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: `Resume failed: ${err instanceof Error ? err.message : String(err)}`,
          });
        });
        return { success: true, message: "Print resumed." };
      }

      // Prusa: through Prusa Connect
      await sendPrusaJobCommand(printer, "resume_print").catch((error) => {
        throw prusaTrpcError(error, "Resume failed");
      });
      return { success: true, message: "Print resumed." };
    }),

  cancelPrint: userProcedure
    .input(z.object({ printerIpAddress: ipAddressSchema }))
    .mutation(async ({ ctx, input }) => {
      const printer = await ctx.prisma.printer.findUnique({
        omit: { authToken: false },
        where: { ipAddress: input.printerIpAddress },
      });
      if (!printer)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Printer not found.",
        });

      if (printer.type === "BAMBU") {
        const bambuddyId = await resolveBambuddyPrinterId({
          ipAddress: printer.ipAddress,
          serialNumber: printer.serialNumber,
        });
        if (bambuddyId === null)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Printer not found in Bambuddy.",
          });
        await stopBambuddyPrint(bambuddyId).catch((err: unknown) => {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: `Cancel failed: ${err instanceof Error ? err.message : String(err)}`,
          });
        });
        return { success: true, message: "Print cancelled." };
      }

      // Prusa: through Prusa Connect
      await sendPrusaJobCommand(printer, "stop_print").catch((error) => {
        throw prusaTrpcError(error, "Cancel failed");
      });
      return { success: true, message: "Print cancelled." };
    }),

  stopCameraStream: userProcedure
    .input(z.object({ bambuddyId: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      await stopBambuddyCameraStream(input.bambuddyId);
      return { success: true };
    }),

  clearPrinterErrors: userProcedure
    .input(z.object({ bambuddyId: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      await clearBambuddyHmsErrors(input.bambuddyId);
      return { success: true, message: "Printer errors cleared." };
    }),

  clearBuildPlate: userProcedure
    .input(z.object({ bambuddyId: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      await clearBambuddyBuildPlate(input.bambuddyId);
      return { success: true, message: "Build plate marked as cleared." };
    }),

  submitPrintRating: userProcedure
    .input(printRatingInput)
    .mutation(async ({ input, ctx }) => {
      await ctx.prisma.printRating.create({
        data: { ...input, userId: ctx.user?.id ?? null },
      });
      return { success: true };
    }),

  configureAmsSlot: userProcedure
    .input(
      z.object({
        bambuddyId: z.number().int().positive(),
        amsId: z.number().int().min(0),
        trayId: z.number().int().min(0),
        trayInfoIdx: z.string(),
        trayType: z.string().min(1, "Filament type is required"),
        traySubBrands: z.string(),
        trayColor: z
          .string()
          .regex(/^[0-9A-Fa-f]{8}$/, "Color must be 8-char RRGGBBAA hex"),
        nozzleTempMin: z.number().int().min(0).max(500),
        nozzleTempMax: z.number().int().min(0).max(500),
        nozzleDiameter: z.string().optional(),
      }),
    )
    .mutation(async ({ input }) => {
      await configureAmsSlot(input.bambuddyId, {
        amsId: input.amsId,
        trayId: input.trayId,
        trayInfoIdx: input.trayInfoIdx,
        trayType: input.trayType,
        traySubBrands: input.traySubBrands,
        trayColor: input.trayColor,
        nozzleTempMin: input.nozzleTempMin,
        nozzleTempMax: input.nozzleTempMax,
        nozzleDiameter: input.nozzleDiameter,
      });
      return { message: "AMS slot configured." };
    }),

  updateFilamentRemain: userProcedure
    .input(
      z.object({
        bambuddyId: z.number().int().positive(),
        amsId: z.number().int().min(0),
        trayId: z.number().int().min(0),
        remainPercent: z.number().int().min(0).max(100),
      }),
    )
    .mutation(async ({ input }) => {
      const assignments = await getInventoryAssignments(input.bambuddyId);
      const assignment = assignments.find(
        (a) => a.ams_id === input.amsId && a.tray_id === input.trayId,
      );
      if (!assignment?.spool) {
        return {
          message:
            "No spool assigned to this slot - remaining not updated in inventory.",
          noSpool: true,
        };
      }
      const { label_weight } = assignment.spool;
      const weightUsed = label_weight * (1 - input.remainPercent / 100);
      await updateSpoolWeightUsed(assignment.spool_id, weightUsed);
      return {
        message: "Filament remaining updated in BamBuddy inventory.",
        noSpool: false,
      };
    }),

  listInventorySpools: userProcedure.query(async () => {
    return listInventorySpools();
  }),

  listFilamentTypes: userProcedure.query(async () => {
    return listFilamentTypes();
  }),

  getSlotAssignment: userProcedure
    .input(
      z.object({
        bambuddyId: z.number().int().positive(),
        amsId: z.number().int().min(0),
        trayId: z.number().int().min(0),
      }),
    )
    .query(async ({ input }) => {
      const assignments = await getInventoryAssignments(input.bambuddyId);
      return (
        assignments.find(
          (a) => a.ams_id === input.amsId && a.tray_id === input.trayId,
        ) ?? null
      );
    }),

  listSlotAssignments: userProcedure
    .input(z.object({ bambuddyId: z.number().int().positive() }))
    .query(async ({ input }) => {
      return getInventoryAssignments(input.bambuddyId);
    }),

  createAndAssignSpool: userProcedure
    .input(
      z.object({
        bambuddyId: z.number().int().positive(),
        amsId: z.number().int().min(0),
        trayId: z.number().int().min(0),
        material: z.string().min(1).max(50),
        brand: z.string().nullable().optional(),
        colorName: z.string().nullable().optional(),
        rgba: z
          .string()
          .regex(/^[0-9A-Fa-f]{8}$/)
          .nullable()
          .optional(),
        nozzleTempMin: z.number().int().nullable().optional(),
        nozzleTempMax: z.number().int().nullable().optional(),
        remainPercent: z.number().int().min(0).max(100).default(100),
      }),
    )
    .mutation(async ({ input }) => {
      const labelWeight = 1000;
      const weightUsed = labelWeight * (1 - input.remainPercent / 100);
      const spool = await createInventorySpool({
        material: input.material,
        brand: input.brand,
        color_name: input.colorName,
        rgba: input.rgba,
        nozzle_temp_min: input.nozzleTempMin,
        nozzle_temp_max: input.nozzleTempMax,
        label_weight: labelWeight,
        weight_used: weightUsed,
      });
      await assignSpoolToSlot({
        spoolId: spool.id,
        printerId: input.bambuddyId,
        amsId: input.amsId,
        trayId: input.trayId,
      });
      const label = [input.brand, input.material, input.colorName]
        .filter(Boolean)
        .join(" · ");
      return { spoolId: spool.id, label };
    }),

  assignSpool: userProcedure
    .input(
      z.object({
        bambuddyId: z.number().int().positive(),
        spoolId: z.number().int().positive(),
        amsId: z.number().int().min(0),
        trayId: z.number().int().min(0),
      }),
    )
    .mutation(async ({ input }) => {
      await assignSpoolToSlot({
        spoolId: input.spoolId,
        printerId: input.bambuddyId,
        amsId: input.amsId,
        trayId: input.trayId,
      });
      return { message: "Spool assigned to AMS slot." };
    }),

  unassignSpool: userProcedure
    .input(
      z.object({
        bambuddyId: z.number().int().positive(),
        amsId: z.number().int().min(0),
        trayId: z.number().int().min(0),
      }),
    )
    .mutation(async ({ input }) => {
      await unassignSpoolFromSlot({
        printerId: input.bambuddyId,
        amsId: input.amsId,
        trayId: input.trayId,
      });
      return { message: "Spool unassigned from AMS slot." };
    }),

  getPrinterMonitoringOptions: userProcedure
    .meta({
      mcp: {
        name: "print_getPrinterMonitoringOptions",
        enabled: true,
        description: "List all printers available for monitoring",
      },
    })
    .query(async ({ ctx }) => {
      return ctx.prisma.printer.findMany({
        orderBy: { createdAt: "desc" },
      });
    }),

  listMyPrintJobs: userProcedure
    .meta({
      mcp: {
        name: "print_listMyPrintJobs",
        enabled: true,
        description:
          "List the authenticated user's print jobs (up to 100 most recent), including printer info",
      },
    })
    .query(async ({ ctx }) => {
      return ctx.prisma.gcodePrintJob.findMany({
        where: { userId: ctx.user.id },
        include: { printer: true },
        orderBy: { createdAt: "desc" },
        take: 100,
      });
    }),

  getDownloadUrl: userProcedure
    .meta({
      mcp: {
        name: "print_getDownloadUrl",
        enabled: true,
        description:
          "Get a pre-signed download URL for a print job's file by its print job ID",
      },
    })
    .input(
      z.object({
        printJobId: z.string().uuid(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const printJob = await ctx.prisma.gcodePrintJob.findFirst({
        where: {
          id: input.printJobId,
          userId: ctx.user.id,
        },
      });

      if (!printJob) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Print job not found.",
        });
      }

      if (!printJob.s3Key) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message:
            "This print job was created before S3 storage was enabled. File is not available for download.",
        });
      }

      const url = presignDownload(printJob.s3Key, 3600);

      return {
        url,
        filename: printJob.originalFilename,
        expiresInSeconds: 3600,
      };
    }),

  getBambuddyPrinters: userProcedure.query(async () => {
    const printers = await listBambuddyPrinters();
    const statuses = await Promise.allSettled(
      printers.map((p) => getBambuddyPrinterStatus(p.id)),
    );
    return printers.map((p, i) => {
      const status = statuses[i];
      const s = status?.status === "fulfilled" ? status.value : null;
      return {
        id: p.id,
        name: p.name,
        serialNumber: p.serial_number,
        ipAddress: p.ip_address,
        isActive: p.is_active,
        connected: s?.connected ?? false,
        state: s?.state ?? null,
        progress: s?.progress ?? null,
        fileName: s?.subtask_name ?? s?.current_print ?? s?.gcode_file ?? null,
      };
    });
  }),

  createPrinter: adminProcedure
    .input(
      z.object({
        name: z.string().min(1),
        type: printerTypeSchema,
        ipAddress: ipAddressSchema,
        authToken: z.string().optional(),
        serialNumber: z.string().optional(),
        webcamUrl: z.string().url().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (input.type === "BAMBU") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "Bambu printers are managed via BamBuddy. Add them there, not here.",
        });
      }
      try {
        const result = await ctx.prisma.printer.create({
          data: {
            name: input.name,
            type: input.type,
            ipAddress: input.ipAddress,
            serialNumber: input.serialNumber,
            webcamUrl: input.webcamUrl,
            createdByUserId: ctx.user.id,
          },
        });
        return result;
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        ) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "A printer with this IP address already exists.",
          });
        }

        throw error;
      }
    }),

  deletePrinter: adminProcedure
    .input(
      z.object({
        printerId: z.string().uuid(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const printer = await ctx.prisma.printer.findUnique({
        omit: { authToken: false },
        where: { id: input.printerId },
        select: { id: true, _count: { select: { printJobs: true } } },
      });

      if (!printer) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Printer not found.",
        });
      }

      if (printer._count.printJobs > 0) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: `Cannot delete printer: it has ${printer._count.printJobs} associated print job(s). Remove them first.`,
        });
      }

      await ctx.prisma.printer.delete({
        where: { id: input.printerId },
      });

      return { deleted: true };
    }),

  updatePrinter: adminProcedure
    .input(
      z.object({
        printerId: z.string().uuid(),
        name: z.string().min(1).optional(),
        type: printerTypeSchema.optional(),
        ipAddress: ipAddressSchema.optional(),
        authToken: z.string().nullable().optional(),
        serialNumber: z.string().nullable().optional(),
        webcamUrl: z.string().url().nullable().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { printerId, ...data } = input;

      const existing = await ctx.prisma.printer.findUnique({
        omit: { authToken: false },
        where: { id: printerId },
      });

      if (!existing) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Printer not found.",
        });
      }

      if (existing.type === "BAMBU") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Bambu printers are managed via BamBuddy. Edit them there.",
        });
      }

      try {
        return ctx.prisma.printer.update({
          where: { id: printerId },
          data,
        });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        ) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "A printer with this IP address already exists.",
          });
        }

        throw error;
      }
    }),

  uploadAndStore: userProcedure
    .input(
      z.object({
        printerIpAddress: ipAddressSchema,
        fileName: z.string().min(1),
        fileContentBase64: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const printer = await ctx.prisma.printer.findUnique({
        omit: { authToken: false },
        where: { ipAddress: input.printerIpAddress },
      });

      if (!printer) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "No configured printer found for that IP address.",
        });
      }

      const fileBuffer = Buffer.from(input.fileContentBase64, "base64");
      const renamedFileName = await resolveUniqueFilename(
        buildPrintUploadFilename(ctx.user.name, "Personal", input.fileName),
        printJobFilenameExists,
      );

      try {
        validateUploadPayloadForPrinter(
          printer.type,
          renamedFileName,
          fileBuffer,
        );
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Invalid print file payload.",
        });
      }

      const sha256 = hashBufferSha256(fileBuffer);
      const safeName = sanitizeFilename(renamedFileName);
      const timestamp = Date.now();
      const storedName = `${timestamp}_${sha256.slice(0, 12)}_${safeName}`;
      const s3Key = buildPrintJobS3Key(
        ctx.user.id,
        timestamp,
        sha256.slice(0, 12),
        safeName,
      );

      // Upload to S3
      await uploadFile(s3Key, fileBuffer);

      const printJob = await ctx.prisma.gcodePrintJob.create({
        data: {
          userId: ctx.user.id,
          printerId: printer.id,
          originalFilename: renamedFileName,
          storedFilename: storedName,
          s3Key,
          fileHashSha256: sha256,
          fileSizeBytes: fileBuffer.length,
          status: "STORED",
        },
      });

      try {
        const uploadResult = await dispatchToPrinter({
          printerType: printer.type,
          printerName: printer.name,
          ipAddress: printer.ipAddress,
          fileBuffer,
          originalFilename: safeName,
          serialNumber: printer.serialNumber,
          mode: "upload_only",
        });

        return await ctx.prisma.gcodePrintJob.update({
          where: { id: printJob.id },
          data: {
            status: "STORED",
            dispatchResponse: uploadResult.details,
            dispatchError: null,
          },
        });
      } catch (error) {
        const message = sanitizeDbText(
          error instanceof Error ? error.message : "Unknown upload error",
        );
        await ctx.prisma.gcodePrintJob.update({
          where: { id: printJob.id },
          data: {
            status: "DISPATCH_FAILED",
            dispatchError: message,
          },
        });

        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Printer upload failed: ${message}`,
        });
      }
    }),

  startStoredPrint: userProcedure
    .input(
      z.object({
        printJobId: z.string().uuid(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const printJob = await ctx.prisma.gcodePrintJob.findFirst({
        where: {
          id: input.printJobId,
          userId: ctx.user.id,
        },
        include: {
          printer: { omit: { authToken: false } },
        },
      });

      if (!printJob) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Print job not found.",
        });
      }

      // Download file from S3 (fall back to legacy local path for old jobs)
      let fileBuffer: Buffer;
      if (printJob.s3Key) {
        try {
          const bytes = await downloadFile(printJob.s3Key);
          fileBuffer = Buffer.from(bytes);
        } catch (error) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message:
              error instanceof Error
                ? `S3 file not found: ${error.message}`
                : "S3 file not found.",
          });
        }
      } else {
        // Legacy fallback: try local filesystem for pre-S3 jobs
        const storedPath = join(
          process.cwd(),
          "uploads",
          "gcodes",
          printJob.storedFilename,
        );
        try {
          fileBuffer = await readFile(storedPath);
        } catch (error) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message:
              error instanceof Error
                ? `Stored file not found: ${error.message}`
                : "Stored file not found.",
          });
        }
      }

      try {
        const dispatchResult = await dispatchToPrinter({
          printerType: printJob.printer.type,
          printerName: printJob.printer.name,
          ipAddress: printJob.printer.ipAddress,
          fileBuffer,
          originalFilename: sanitizeFilename(printJob.originalFilename),
          serialNumber: printJob.printer.serialNumber,
          mode: "start_only",
        });

        return await ctx.prisma.gcodePrintJob.update({
          where: { id: printJob.id },
          data: {
            status: "DISPATCHED",
            dispatchResponse: dispatchResult.details,
            dispatchError: null,
          },
        });
      } catch (error) {
        const message = sanitizeDbText(
          error instanceof Error ? error.message : "Unknown dispatch error",
        );
        await ctx.prisma.gcodePrintJob.update({
          where: { id: printJob.id },
          data: {
            status: "DISPATCH_FAILED",
            dispatchError: message,
          },
        });

        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Dispatch failed: ${message}`,
        });
      }
    }),

  uploadAndPrint: userProcedure
    .input(
      z.object({
        printerIpAddress: ipAddressSchema,
        fileName: z.string().min(1),
        fileContentBase64: z.string().min(1),
        useAms: z.boolean().optional(),
        amsMapping: z.array(z.number().int().min(-1).max(255)).optional(),
        notionProjectId: z.string().min(1).nullable().optional(),
        notionProjectName: z.string().min(1).nullable().optional(),
        personalUse: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const printer = await ctx.prisma.printer.findUnique({
        omit: { authToken: false },
        where: { ipAddress: input.printerIpAddress },
      });

      if (!printer) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "No configured printer found for that IP address.",
        });
      }

      const fileBuffer = Buffer.from(input.fileContentBase64, "base64");
      const renamedFileName = await resolveUniqueFilename(
        buildPrintUploadFilename(
          ctx.user.name,
          input.personalUse
            ? "Personal"
            : (input.notionProjectName ?? "Personal"),
          input.fileName,
        ),
        printJobFilenameExists,
      );

      try {
        validateUploadPayloadForPrinter(
          printer.type,
          renamedFileName,
          fileBuffer,
        );
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Invalid print file payload.",
        });
      }

      const sha256 = hashBufferSha256(fileBuffer);
      const safeName = sanitizeFilename(renamedFileName);

      // Check if a file with the same hash already exists for this printer
      const existingJob = await ctx.prisma.gcodePrintJob.findFirst({
        where: {
          fileHashSha256: sha256,
          printerId: printer.id,
          s3Key: { not: null },
        },
        orderBy: { createdAt: "desc" },
      });

      if (existingJob) {
        // File already stored - just dispatch it
        const newJob = await ctx.prisma.gcodePrintJob.create({
          data: {
            userId: ctx.user.id,
            printerId: printer.id,
            originalFilename: renamedFileName,
            storedFilename: existingJob.storedFilename,
            s3Key: existingJob.s3Key,
            fileHashSha256: sha256,
            fileSizeBytes: fileBuffer.length,
            status: "STORED",
            notionProjectId: input.notionProjectId,
            notionProjectName: input.notionProjectName,
            personalUse: input.personalUse ?? false,
          },
        });

        try {
          const dispatchResult = await dispatchToPrinter({
            printerType: printer.type,
            printerName: printer.name,
            ipAddress: printer.ipAddress,
            fileBuffer,
            originalFilename: safeName,
            serialNumber: printer.serialNumber,
            useAms: input.useAms,
            amsMapping: input.amsMapping,
          });

          const reusedJob = await ctx.prisma.gcodePrintJob.update({
            where: { id: newJob.id },
            data: {
              status: "DISPATCHED",
              dispatchResponse:
                `Re-used existing file. ${dispatchResult.details ?? ""}`.trim(),
            },
          });
          return { ...reusedJob, s3Warning: false };
        } catch (error) {
          const message = sanitizeDbText(
            error instanceof Error ? error.message : "Unknown dispatch error",
          );
          await ctx.prisma.gcodePrintJob.update({
            where: { id: newJob.id },
            data: {
              status: "DISPATCH_FAILED",
              dispatchError: message,
            },
          });

          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Dispatch failed: ${message}`,
          });
        }
      }

      // New file - dispatch and S3 upload in parallel so a slow/unavailable S3
      // does not block the print job from starting.
      const timestamp = Date.now();
      const storedName = `${timestamp}_${sha256.slice(0, 12)}_${safeName}`;
      const s3Key = buildPrintJobS3Key(
        ctx.user.id,
        timestamp,
        sha256.slice(0, 12),
        safeName,
      );

      const S3_TIMEOUT_MS = 60_000;
      const s3UploadPromise = Promise.race([
        uploadFile(s3Key, fileBuffer),
        new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error("S3 upload timed out after 60s")),
            S3_TIMEOUT_MS,
          ),
        ),
      ]);

      const [s3Result, dispatchResult] = await Promise.allSettled([
        s3UploadPromise,
        dispatchToPrinter({
          printerType: printer.type,
          printerName: printer.name,
          ipAddress: printer.ipAddress,
          fileBuffer,
          originalFilename: safeName,
          serialNumber: printer.serialNumber,
          useAms: input.useAms,
          amsMapping: input.amsMapping,
        }),
      ]);

      const s3Succeeded = s3Result.status === "fulfilled";
      if (!s3Succeeded) {
        logger.error(
          { err: s3Result.reason },
          "S3 upload failed (print will proceed without reprint support)",
        );
      }

      if (dispatchResult.status === "rejected") {
        const message = sanitizeDbText(
          dispatchResult.reason instanceof Error
            ? dispatchResult.reason.message
            : "Unknown dispatch error",
        );
        logger.error(
          {
            userId: ctx.user.id,
            printer: printer.name,
            ip: printer.ipAddress,
            file: renamedFileName,
            message,
          },
          "DISPATCH_FAILED",
        );
        await ctx.prisma.gcodePrintJob.create({
          data: {
            userId: ctx.user.id,
            printerId: printer.id,
            originalFilename: renamedFileName,
            storedFilename: storedName,
            s3Key: s3Succeeded ? s3Key : null,
            fileHashSha256: sha256,
            fileSizeBytes: fileBuffer.length,
            status: "DISPATCH_FAILED",
            dispatchError: message,
            notionProjectId: input.notionProjectId,
            notionProjectName: input.notionProjectName,
            personalUse: input.personalUse ?? false,
          },
        });
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Dispatch failed: ${message}`,
        });
      }

      const job = await ctx.prisma.gcodePrintJob.create({
        data: {
          userId: ctx.user.id,
          printerId: printer.id,
          originalFilename: renamedFileName,
          storedFilename: storedName,
          s3Key: s3Succeeded ? s3Key : null,
          fileHashSha256: sha256,
          fileSizeBytes: fileBuffer.length,
          status: "DISPATCHED",
          dispatchResponse: dispatchResult.value.details,
          notionProjectId: input.notionProjectId,
          notionProjectName: input.notionProjectName,
          personalUse: input.personalUse ?? false,
        },
      });
      return { ...job, s3Warning: !s3Succeeded };
    }),

  reprintJob: userProcedure
    .input(
      z.object({
        printJobId: z.string().uuid(),
        printerIpAddress: ipAddressSchema,
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const originalJob = await ctx.prisma.gcodePrintJob.findFirst({
        where: {
          id: input.printJobId,
          userId: ctx.user.id,
        },
      });

      if (!originalJob) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Print job not found.",
        });
      }

      if (!originalJob.s3Key) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message:
            "This print job was created before S3 storage was enabled. File is not available for reprint.",
        });
      }

      const printer = await ctx.prisma.printer.findUnique({
        omit: { authToken: false },
        where: { ipAddress: input.printerIpAddress },
      });

      if (!printer) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "No configured printer found for that IP address.",
        });
      }

      let fileBuffer: Buffer;
      try {
        const bytes = await downloadFile(originalJob.s3Key);
        fileBuffer = Buffer.from(bytes);
      } catch (error) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message:
            error instanceof Error
              ? `S3 file not found: ${error.message}`
              : "S3 file not found.",
        });
      }

      // Rename to the person reprinting - keep the original project/file
      // segments, only the uploader segment changes.
      const parsedOriginalName = parsePrintUploadFilename(
        originalJob.originalFilename,
      );
      const projectSegment = originalJob.personalUse
        ? "Personal"
        : (originalJob.notionProjectName ??
          parsedOriginalName?.project ??
          "Personal");
      const fileSegment =
        parsedOriginalName?.file ?? originalJob.originalFilename;
      const renamedFileName = buildPrintUploadFilename(
        ctx.user.name,
        projectSegment,
        fileSegment,
      );

      try {
        validateUploadPayloadForPrinter(
          printer.type,
          renamedFileName,
          fileBuffer,
        );
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "File is not compatible with the target printer.",
        });
      }

      const newJob = await ctx.prisma.gcodePrintJob.create({
        data: {
          userId: ctx.user.id,
          printerId: printer.id,
          originalFilename: renamedFileName,
          storedFilename: originalJob.storedFilename,
          s3Key: originalJob.s3Key,
          fileHashSha256: originalJob.fileHashSha256,
          fileSizeBytes: originalJob.fileSizeBytes,
          status: "STORED",
          notionProjectId: originalJob.notionProjectId,
          notionProjectName: originalJob.notionProjectName,
          personalUse: originalJob.personalUse,
        },
      });

      try {
        const dispatchResult = await dispatchToPrinter({
          printerType: printer.type,
          printerName: printer.name,
          ipAddress: printer.ipAddress,
          fileBuffer,
          originalFilename: sanitizeFilename(renamedFileName),
          serialNumber: printer.serialNumber,
        });

        return await ctx.prisma.gcodePrintJob.update({
          where: { id: newJob.id },
          data: {
            status: "DISPATCHED",
            dispatchResponse: `Reprint. ${dispatchResult.details ?? ""}`.trim(),
          },
        });
      } catch (error) {
        const message = sanitizeDbText(
          error instanceof Error ? error.message : "Unknown dispatch error",
        );
        logger.error(
          {
            userId: ctx.user.id,
            printer: printer.name,
            ip: printer.ipAddress,
            file: originalJob.originalFilename,
            message,
          },
          "REPRINT_DISPATCH_FAILED",
        );
        await ctx.prisma.gcodePrintJob.update({
          where: { id: newJob.id },
          data: {
            status: "DISPATCH_FAILED",
            dispatchError: message,
          },
        });

        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Reprint failed: ${message}`,
        });
      }
    }),

  getActivePrints: userProcedure
    .meta({
      mcp: {
        name: "print_getActivePrints",
        enabled: true,
        description:
          "Get all printers that are currently printing or paused, including what they are printing, progress, and who started the print job",
      },
    })
    .query(async ({ ctx }) => {
      const printers = await ctx.prisma.printer.findMany({
        omit: { authToken: false },
      });

      interface ActivePrintEntry {
        printerName: string;
        printerType: string;
        ipAddress: string;
        state: string;
        fileName: string | null;
        progress: number | null;
        timeRemaining: number | null;
        startedBy: { name: string; email: string } | null;
        jobStartedAt: Date | null;
      }

      const activePrints: ActivePrintEntry[] = [];

      for (const printer of printers) {
        let state = "UNKNOWN";
        let fileName: string | null = null;
        let progress: number | null = null;
        let timeRemaining: number | null = null;

        if (printer.type === "BAMBU") {
          try {
            const bambuddyId = await resolveBambuddyPrinterId({
              ipAddress: printer.ipAddress,
              serialNumber: printer.serialNumber,
            });
            if (!bambuddyId) continue;
            const s = await getBambuddyPrinterStatus(bambuddyId);
            if (!s.connected || !s.state) continue;
            const rawState = s.state.toUpperCase();
            if (rawState === "RUNNING" || rawState === "PRINTING")
              state = "PRINTING";
            else if (rawState === "PAUSE" || rawState === "PAUSED")
              state = "PAUSED";
            else if (rawState === "PREPARE") state = "PREPARING";
            else continue;
            fileName =
              s.subtask_name ?? s.current_print ?? s.gcode_file ?? null;
            progress = s.progress ?? null;
            timeRemaining = s.remaining_time ?? null;
          } catch {
            continue;
          }
        } else {
          // Prusa, through Prusa Connect
          try {
            const status = await getPrusaPrinterStatus(printer);
            if (status.state === "PRINTING") state = "PRINTING";
            else if (status.state === "PAUSED") state = "PAUSED";
            else continue;
            fileName = status.fileName;
            progress = status.progress;
            timeRemaining =
              status.timeRemaining != null
                ? Math.ceil(status.timeRemaining / 60)
                : null;
          } catch {
            continue;
          }
        }

        // Find who started this print - most recent DISPATCHED job for this printer
        const recentJob = await ctx.prisma.gcodePrintJob.findFirst({
          where: { printerId: printer.id, status: "DISPATCHED" },
          orderBy: { createdAt: "desc" },
          include: { user: { select: { name: true, email: true } } },
        });

        activePrints.push({
          printerName: printer.name,
          printerType: printer.type,
          ipAddress: printer.ipAddress,
          state,
          fileName,
          progress,
          timeRemaining,
          startedBy: recentJob
            ? {
                name: recentJob.user.name,
                email: recentJob.user.email,
              }
            : null,
          jobStartedAt: recentJob?.createdAt ?? null,
        });
      }

      return activePrints;
    }),

  getAllPrintJobs: userProcedure
    .meta({
      mcp: {
        name: "print_getAllPrintJobs",
        enabled: true,
        description:
          "List all print jobs across all users with user attribution (who printed), printer info, and job status. Returns the most recent jobs. Use this to find out who printed what and when.",
      },
    })
    .input(
      z
        .object({
          limit: z.number().int().min(1).max(500).optional(),
        })
        .optional(),
    )
    .query(async ({ ctx, input }) => {
      const take = input?.limit ?? 100;
      return ctx.prisma.gcodePrintJob.findMany({
        include: {
          user: { select: { name: true, email: true } },
          printer: {
            select: { name: true, type: true, ipAddress: true },
          },
        },
        orderBy: { createdAt: "desc" },
        take,
      });
    }),

  // ─── PrintCam dashboard (server-side polling cache) ──────────────────────

  // Fully synchronous - reads only from in-memory cache, no DB or network calls.
  // Attribution (startedBy) is refreshed by the background poller.
  getPrintCamDashboard: userProcedure.query(() => {
    return getAllCachedStatuses();
  }),

  refreshPrintCamCache: userProcedure.mutation(async () => {
    await refreshPrintCamCache();
    return { ok: true };
  }),

  getLivePrinterStatuses: userProcedure.query(async ({ ctx }) => {
    // Fetch bambuddy printers + local DB printers in parallel
    const [bambuddyPrinters, localPrinters] = await Promise.all([
      listBambuddyPrinters().catch((): BambuddyPrinter[] => []),
      ctx.prisma.printer.findMany({
        omit: { authToken: false },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    // Fetch all bambu statuses in parallel - one list call, no per-printer resolution
    const bambuStatusResults = await Promise.allSettled(
      bambuddyPrinters.map((p) => getBambuddyPrinterStatus(p.id)),
    );

    // Local DB lookups for webcamUrl and job attribution
    const localBySerial = new Map<string, (typeof localPrinters)[number]>();
    const localByIp = new Map<string, (typeof localPrinters)[number]>();
    for (const p of localPrinters) {
      if (p.serialNumber) localBySerial.set(p.serialNumber, p);
      localByIp.set(p.ipAddress, p);
    }

    const findLocal = (bp: BambuddyPrinter) =>
      (bp.serial_number ? localBySerial.get(bp.serial_number) : undefined) ??
      localByIp.get(bp.ip_address) ??
      null;

    const prusaPrinters = localPrinters.filter((p) => p.type === "PRUSA");
    const prusaLocalIds = prusaPrinters.map((p) => p.id);

    // Prusa attribution: most recent DISPATCHED gcode job per printer
    const recentJobs = prusaLocalIds.length
      ? await ctx.prisma.gcodePrintJob.findMany({
          where: {
            printerId: { in: prusaLocalIds },
            status: "DISPATCHED",
          },
          orderBy: { createdAt: "desc" },
          include: { user: { select: { name: true, email: true } } },
          take: prusaLocalIds.length * 3,
        })
      : [];

    const jobByPrinter = new Map<string, (typeof recentJobs)[number]>();
    for (const job of recentJobs) {
      if (!jobByPrinter.has(job.printerId))
        jobByPrinter.set(job.printerId, job);
    }

    // Bambu attribution: active print via queue, completed job as fallback for FINISHED state
    const bambuddyPrinterIds = bambuddyPrinters.map((p) => p.id);

    const [activeQueueItems, completedQueueSubs] = await Promise.all([
      bambuddyPrinterIds.length > 0
        ? listQueue({ status: "printing" }).catch(
            (): PrintQueueItemResponse[] => [],
          )
        : Promise.resolve([] as PrintQueueItemResponse[]),
      bambuddyPrinterIds.length > 0
        ? ctx.prisma.printQueueSubmission.findMany({
            where: {
              capturedPrinterId: { in: bambuddyPrinterIds },
              capturedStatus: { not: null },
            },
            orderBy: { capturedStartedAt: "desc" },
            select: {
              capturedPrinterId: true,
              user: { select: { name: true, email: true } },
            },
            take: bambuddyPrinterIds.length * 3,
          })
        : Promise.resolve([]),
    ]);

    // Map: bambuddyPrinterId → active queue item ID (currently printing)
    const activePrinterToQueueItemId = new Map<number, number>();
    for (const item of activeQueueItems) {
      if (
        item.printer_id != null &&
        !activePrinterToQueueItemId.has(item.printer_id)
      ) {
        activePrinterToQueueItemId.set(item.printer_id, item.id);
      }
    }

    // Fetch our submissions for active queue items to get the releaser's identity
    const activeQueueItemIds = [...activePrinterToQueueItemId.values()];
    const activeSubmissions =
      activeQueueItemIds.length > 0
        ? await ctx.prisma.printQueueSubmission.findMany({
            where: { bambuddyQueueItemId: { in: activeQueueItemIds } },
            select: {
              bambuddyQueueItemId: true,
              user: { select: { name: true, email: true } },
            },
          })
        : [];

    const releaserByQueueItemId = new Map<
      number,
      { name: string; email: string }
    >();
    for (const sub of activeSubmissions) {
      releaserByQueueItemId.set(sub.bambuddyQueueItemId, sub.user);
    }

    // Fallback: most recent completed submission per printer (for FINISHED state)
    const completedUserByBambuPrinterId = new Map<
      number,
      { name: string; email: string }
    >();
    for (const sub of completedQueueSubs) {
      if (
        sub.capturedPrinterId !== null &&
        !completedUserByBambuPrinterId.has(sub.capturedPrinterId)
      ) {
        completedUserByBambuPrinterId.set(sub.capturedPrinterId, sub.user);
      }
    }

    // ── Bambu printers - status from bambuddy directly ──────────────────────
    const bambuResults = bambuddyPrinters.map((bambuPrinter, i) => {
      const settled = bambuStatusResults[i];
      const s = settled?.status === "fulfilled" ? settled.value : null;
      const local = findLocal(bambuPrinter);
      const localId = local?.id ?? `bambuddy-${bambuPrinter.id}`;

      let state = "UNKNOWN";
      let stateMessage = "Unknown";
      let hmsErrorList: HmsErrorInfo[] = [];
      let attentionLevel: "warning" | "error" = "error";
      let nozzleTemp: number | null = null;
      let targetNozzleTemp: number | null = null;
      let bedTemp: number | null = null;
      let targetBedTemp: number | null = null;
      let chamberTemp: number | null = null;
      let progress: number | null = null;
      let timeRemaining: number | null = null;
      let fileName: string | null = null;
      let layerNum: number | null = null;
      let totalLayers: number | null = null;
      let wifiSignal: number | null = null;
      let nozzles: { nozzle_type: string; nozzle_diameter: string }[] = [];
      let amsUnits: AMSUnit[] = [];
      let amsExists = false;
      let vtTray: AMSTray[] = [];
      let awaitingPlateClear = false;

      if (s === null) {
        state = "UNREACHABLE";
        stateMessage = "Could not reach BamBuddy.";
      } else if (!s.connected) {
        state = "CONNECTING";
        stateMessage = "Connecting to Bambu printer…";
      } else {
        const rawState = (s.state ?? "IDLE").toUpperCase();
        const pct = s.progress != null ? ` (${Math.round(s.progress)}%)` : "";
        switch (rawState) {
          case "RUNNING":
          case "PRINTING":
            state = "PRINTING";
            stateMessage = `Printing in progress${pct}`;
            break;
          case "PAUSE":
          case "PAUSED":
            state = "PAUSED";
            stateMessage = "Paused";
            break;
          case "FINISH":
          case "FINISHED":
            state = "FINISHED";
            stateMessage = "Finished";
            break;
          case "FAILED":
            state = "IDLE";
            stateMessage = "Last print failed";
            break;
          case "PREPARE":
            state = "BUSY";
            stateMessage = "Preparing";
            break;
          default:
            state = rawState === "IDLE" ? "IDLE" : rawState;
            stateMessage = rawState === "IDLE" ? "Ready" : rawState;
            break;
        }
        const temps = s.temperatures ?? {};
        nozzleTemp = temps.nozzle ?? null;
        targetNozzleTemp = temps.target_nozzle ?? null;
        bedTemp = temps.bed ?? null;
        targetBedTemp = temps.target_bed ?? null;
        chamberTemp = temps.chamber ?? null;
        progress = s.progress ?? null;
        timeRemaining = s.remaining_time ?? null;
        fileName = s.subtask_name ?? s.current_print ?? s.gcode_file ?? null;
        layerNum = s.layer_num ?? null;
        totalLayers = s.total_layers ?? null;
        wifiSignal = s.wifi_signal ?? null;
        nozzles = s.nozzles ?? [];
        amsUnits = s.ams ?? [];
        amsExists = s.ams_exists ?? false;
        vtTray = s.vt_tray ?? [];
        awaitingPlateClear = s.awaiting_plate_clear ?? false;
        const hmsErrors = s.hms_errors ?? [];
        if (hmsErrors.length > 0) {
          state = "ATTENTION";
          stateMessage = hmsErrorMessage(hmsErrors);
          hmsErrorList = describeHmsErrors(hmsErrors);
          attentionLevel = hmsAttentionLevel(hmsErrorList);
        }
      }

      const bambuActive = [
        "PRINTING",
        "PAUSED",
        "BUSY",
        "FINISHED",
        "ATTENTION",
      ].includes(state);

      let startedBy: { name: string; email: string } | null = null;
      if (bambuActive) {
        const activeQueueItemId = activePrinterToQueueItemId.get(
          bambuPrinter.id,
        );
        const activeUser =
          activeQueueItemId !== undefined
            ? (releaserByQueueItemId.get(activeQueueItemId) ?? null)
            : null;
        startedBy = resolveStartedBy(
          activeUser ??
            completedUserByBambuPrinterId.get(bambuPrinter.id) ??
            null,
          fileName,
        );
      }

      return {
        printerId: localId,
        bambuddyId: bambuPrinter.id,
        printerName: bambuPrinter.name,
        printerType: "BAMBU" as const,
        ipAddress: bambuPrinter.ip_address,
        webcamUrl: local?.webcamUrl ?? null,
        state,
        stateMessage,
        hmsErrors: hmsErrorList,
        attentionLevel,
        nozzleTemp,
        targetNozzleTemp,
        bedTemp,
        targetBedTemp,
        chamberTemp,
        progress,
        timeRemaining,
        filamentType: null as string | null,
        fileName,
        layerNum,
        totalLayers,
        wifiSignal,
        nozzles,
        ams: amsUnits,
        amsExists,
        vtTray,
        awaitingPlateClear,
        startedBy,
        jobStartedAt: null,
        updatedAt: Date.now(),
      };
    });

    // ── Prusa printers - status from Prusa Connect ────────────────────────────
    const prusaResults = await Promise.allSettled(
      prusaPrinters.map(async (printer) => {
        let state = "UNKNOWN";
        let stateMessage = "Unknown";
        let nozzleTemp: number | null = null;
        let targetNozzleTemp: number | null = null;
        let bedTemp: number | null = null;
        let targetBedTemp: number | null = null;
        let progress: number | null = null;
        let timeRemaining: number | null = null;
        let fileName: string | null = null;
        let filamentType: string | null = null;

        try {
          const st = await getPrusaPrinterStatus(printer);
          state = st.state;
          stateMessage = st.connected
            ? prusaStateMessage(
                st.state,
                st.progress != null ? ` (${Math.round(st.progress)}%)` : "",
              )
            : "Printer is not connected to Prusa Connect.";
          nozzleTemp = st.nozzleTemp;
          targetNozzleTemp = st.targetNozzleTemp;
          bedTemp = st.bedTemp;
          targetBedTemp = st.targetBedTemp;
          filamentType = st.filamentType;
          progress = st.progress;
          timeRemaining = st.timeRemaining;
          fileName = st.fileName;
        } catch (error) {
          state = "UNREACHABLE";
          stateMessage =
            error instanceof PrusaConnectError && error.status === 404
              ? "Printer not found in Prusa Connect."
              : "Could not reach Prusa Connect.";
        }

        const job = jobByPrinter.get(printer.id);
        return {
          printerId: printer.id,
          bambuddyId: null as number | null,
          printerName: printer.name,
          printerType: "PRUSA" as const,
          ipAddress: printer.ipAddress,
          webcamUrl: printer.webcamUrl ?? null,
          state,
          stateMessage,
          hmsErrors: [] as HmsErrorInfo[],
          attentionLevel: "error" as "warning" | "error",
          nozzleTemp,
          targetNozzleTemp,
          bedTemp,
          targetBedTemp,
          chamberTemp: null as number | null,
          progress,
          timeRemaining,
          filamentType,
          fileName,
          layerNum: null as number | null,
          totalLayers: null as number | null,
          wifiSignal: null as number | null,
          nozzles: [] as {
            nozzle_type: string;
            nozzle_diameter: string;
          }[],
          ams: [] as AMSUnit[],
          amsExists: false,
          vtTray: [] as AMSTray[],
          awaitingPlateClear: false,
          startedBy: resolveStartedBy(
            job ? { name: job.user.name, email: job.user.email } : null,
            fileName,
          ),
          jobStartedAt: job?.createdAt ?? null,
          updatedAt: Date.now(),
        };
      }),
    );

    return [
      ...bambuResults,
      ...prusaResults.flatMap((r) =>
        r.status === "fulfilled" ? [r.value] : [],
      ),
    ];
  }),

  getKioskPrinterStatuses: kioskProcedure.query(async ({ ctx }) => {
    const [bambuddyPrinters, localPrinters] = await Promise.all([
      listBambuddyPrinters().catch((): BambuddyPrinter[] => []),
      ctx.prisma.printer.findMany({
        omit: { authToken: false },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    const bambuStatusResults = await Promise.allSettled(
      bambuddyPrinters.map((p) => getBambuddyPrinterStatus(p.id)),
    );

    // Same assignment-based colour resolution used on Printer Monitoring and
    // the print queue's filament picker — never the raw AMS metadata, which
    // just echoes the material for unlabelled trays.
    const assignmentResults = await Promise.allSettled(
      bambuddyPrinters.map((p) => getInventoryAssignments(p.id)),
    );

    const localBySerial = new Map<string, (typeof localPrinters)[number]>();
    const localByIp = new Map<string, (typeof localPrinters)[number]>();
    for (const p of localPrinters) {
      if (p.serialNumber) localBySerial.set(p.serialNumber, p);
      localByIp.set(p.ipAddress, p);
    }
    const findLocal = (bp: BambuddyPrinter) =>
      (bp.serial_number ? localBySerial.get(bp.serial_number) : undefined) ??
      localByIp.get(bp.ip_address) ??
      null;

    const bambuResults = bambuddyPrinters.map((bambuPrinter, i) => {
      const settled = bambuStatusResults[i];
      const s = settled?.status === "fulfilled" ? settled.value : null;
      const assignmentsSettled = assignmentResults[i];
      const assignments =
        assignmentsSettled?.status === "fulfilled"
          ? assignmentsSettled.value
          : [];
      const colorNameByKey = new Map<string, string | null>();
      for (const a of assignments) {
        if (a.spool)
          colorNameByKey.set(`${a.ams_id}:${a.tray_id}`, a.spool.color_name);
      }
      const local = findLocal(bambuPrinter);
      const localId = local?.id ?? `bambuddy-${bambuPrinter.id}`;

      let amsSlots: {
        amsId: number;
        trayId: number;
        type: string | null;
        colorHex: string | null;
        colorName: string | null;
      }[] = [];

      let state = "UNKNOWN";
      let stateMessage = "Unknown";
      let progress: number | null = null;
      let timeRemaining: number | null = null;
      let fileName: string | null = null;
      let hmsErrors: HmsErrorInfo[] = [];
      let attentionLevel: "warning" | "error" = "error";
      let awaitingPlateClear = false;

      if (s === null) {
        state = "UNREACHABLE";
        stateMessage = "Could not reach BamBuddy.";
      } else if (!s.connected) {
        state = "CONNECTING";
        stateMessage = "Connecting to Bambu printer…";
      } else {
        const rawState = (s.state ?? "IDLE").toUpperCase();
        const pct = s.progress != null ? ` (${Math.round(s.progress)}%)` : "";
        switch (rawState) {
          case "RUNNING":
          case "PRINTING":
            state = "PRINTING";
            stateMessage = `Printing in progress${pct}`;
            break;
          case "PAUSE":
          case "PAUSED":
            state = "PAUSED";
            stateMessage = "Paused";
            break;
          case "FINISH":
          case "FINISHED":
            state = "FINISHED";
            stateMessage = "Finished";
            break;
          case "FAILED":
            state = "IDLE";
            stateMessage = "Last print failed";
            break;
          case "PREPARE":
            state = "BUSY";
            stateMessage = "Preparing";
            break;
          default:
            state = rawState === "IDLE" ? "IDLE" : rawState;
            stateMessage = rawState === "IDLE" ? "Ready" : rawState;
            break;
        }
        if ((s.hms_errors ?? []).length > 0) {
          state = "ATTENTION";
          stateMessage = hmsErrorMessage(s.hms_errors);
          hmsErrors = describeHmsErrors(s.hms_errors);
          attentionLevel = hmsAttentionLevel(hmsErrors);
        }
        progress = s.progress ?? null;
        timeRemaining = s.remaining_time ?? null;
        fileName = s.subtask_name ?? s.current_print ?? s.gcode_file ?? null;
        awaitingPlateClear = s.awaiting_plate_clear ?? false;

        const rawSlots = [
          ...buildAmsSlots(s.ams),
          ...buildExternalSlots(s.vt_tray),
        ];
        amsSlots = rawSlots
          .filter((slot) => slot.trayType != null)
          .map((slot) => ({
            amsId: slot.amsId,
            trayId: slot.trayId,
            type: slot.trayType,
            colorHex: slot.trayColor,
            colorName:
              colorNameByKey.get(`${slot.amsId}:${slot.trayId}`) ?? null,
          }));
      }

      return {
        printerId: localId,
        bambuddyId: bambuPrinter.id as number | null,
        printerName: bambuPrinter.name,
        printerModel: bambuPrinter.model,
        printerType: "BAMBU" as const,
        state,
        stateMessage,
        hmsErrors,
        attentionLevel,
        amsSlots,
        progress,
        timeRemaining,
        fileName,
        awaitingPlateClear,
      };
    });

    const prusaPrinters = localPrinters.filter((p) => p.type === "PRUSA");
    const prusaResults = await Promise.allSettled(
      prusaPrinters.map(async (printer) => {
        let state = "UNKNOWN";
        let stateMessage = "Unknown";
        let progress: number | null = null;
        let timeRemaining: number | null = null;
        let fileName: string | null = null;

        try {
          const st = await getPrusaPrinterStatus(printer);
          state = st.state;
          stateMessage = st.connected
            ? prusaStateMessage(
                st.state,
                st.progress != null ? ` (${Math.round(st.progress)}%)` : "",
              )
            : "Printer is not connected to Prusa Connect.";
          progress = st.progress;
          timeRemaining = st.timeRemaining;
          fileName = st.fileName;
        } catch (error) {
          state = "UNREACHABLE";
          stateMessage =
            error instanceof PrusaConnectError && error.status === 404
              ? "Printer not found in Prusa Connect."
              : "Could not reach Prusa Connect.";
        }

        return {
          printerId: printer.id,
          bambuddyId: null as number | null,
          printerName: printer.name,
          printerModel: null as string | null,
          printerType: "PRUSA" as const,
          state,
          stateMessage,
          hmsErrors: [] as HmsErrorInfo[],
          attentionLevel: "error" as "warning" | "error",
          amsSlots: [] as {
            amsId: number;
            trayId: number;
            type: string | null;
            colorHex: string | null;
            colorName: string | null;
          }[],
          progress,
          timeRemaining,
          fileName,
          awaitingPlateClear: false,
        };
      }),
    );

    return [
      ...bambuResults,
      ...prusaResults.flatMap((r) =>
        r.status === "fulfilled" ? [r.value] : [],
      ),
    ];
  }),

  clearKioskBuildPlate: kioskProcedure
    .input(z.object({ bambuddyId: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      const knownPrinters = await listBambuddyPrinters().catch(
        (): BambuddyPrinter[] => [],
      );
      const isKnown = knownPrinters.some((p) => p.id === input.bambuddyId);
      if (!isKnown) {
        throw new TRPCError({ code: "FORBIDDEN" });
      }
      await clearBambuddyBuildPlate(input.bambuddyId);
      return { success: true };
    }),

  submitKioskPrintRating: kioskProcedure
    .input(printRatingInput)
    .mutation(async ({ input, ctx }) => {
      await ctx.prisma.printRating.create({
        data: { ...input, userId: null },
      });
      return { success: true };
    }),
});
