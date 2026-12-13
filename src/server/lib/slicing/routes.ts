/**
 * /api/print-queue/slice*: slice an STL or 3MF in Bambuddy for the signed-in member.
 *
 *   GET  /api/print-queue/slice-recipes   the recipes (Bambuddy pipelines), in plain words
 *   POST /api/print-queue/slice           upload a model and start slicing it; returns our job id
 *   GET  /api/print-queue/slice/:id       follow the job; when done, the sliced file is an
 *                                         archive ready for the normal queue and approval
 *
 * Members only ever see their own jobs (checked in our database, never by trusting a
 * Bambuddy id). Bambuddy's credentials and URLs stay on the server.
 */
import type { Hono } from "hono";
import type { prisma as appPrisma } from "@/server/lib/prisma";
import { logger } from "@/server/lib/logger";
import { BambuddyError } from "@/server/lib/bambuddy";
import {
  safeModelFilename,
  type SlicerClient,
} from "@/server/lib/bambuddySlicing";
import {
  buildPrintUploadFilename,
  resolveUniqueFilename,
} from "@/server/api/utils/print/print.utils";
import {
  checkModelUpload,
  describePipeline,
  plainSliceError,
  sliceFormSchema,
  sliceJobIdSchema,
  slicedFilename,
  toView,
} from "./slicing";

export interface SliceUser {
  id: string;
  name: string;
  role?: string | null;
}

export interface SliceDeps {
  getUser: (req: Request) => Promise<SliceUser | null>;
  prisma: Pick<typeof appPrisma, "sliceJob">;
  slicer: SlicerClient;
  /** The existing .gcode.3mf path: put the sliced file in Bambuddy's archives. */
  uploadArchive: (filename: string, bytes: Buffer) => Promise<number>;
  archiveNameTaken: (filename: string) => Promise<boolean>;
  /** Where admins create recipes, if a public Bambuddy URL is configured. */
  recipesAdminUrl?: string | null;
  /** Run work after the response; tests can await it. */
  background?: (work: () => Promise<void>) => void;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const fail = (status: number, message: string) => json(status, { message });

/** Bambuddy answers errors as {"detail": "..."}; show that sentence, not the HTTP dump. */
export function bambuddyDetail(err: BambuddyError): string {
  const raw = err.message.replace(/^BamBuddy .*?\(HTTP \d+\): /, "");
  try {
    const parsed = JSON.parse(raw) as { detail?: unknown };
    if (typeof parsed.detail === "string") return parsed.detail;
  } catch {
    // not JSON
  }
  return raw === "<empty>" ? "" : raw;
}

function friendly(err: unknown): string {
  if (err instanceof BambuddyError) {
    return plainSliceError(err.status, bambuddyDetail(err));
  }
  return "Couldn't reach the slicer. Try again in a minute.";
}

export function mountSliceRoutes(app: Hono, deps: SliceDeps): void {
  const background =
    deps.background ??
    ((work: () => Promise<void>) => {
      void Promise.resolve().then(work);
    });

  const bestEffortDelete = async (fileId: number | null | undefined) => {
    if (!fileId) return;
    try {
      await deps.slicer.deleteFile(fileId);
    } catch (err) {
      logger.warn({ err, fileId }, "Could not tidy a Bambuddy library file");
    }
  };

  // ── Recipes ──────────────────────────────────────────────────────────────
  app.get("/api/print-queue/slice-recipes", async (c) => {
    const user = await deps.getUser(c.req.raw);
    if (!user) return fail(401, "Sign in to slice models.");
    try {
      const pipelines = await deps.slicer.listPipelines();
      // Names make recipes readable; without them we still show something.
      const catalogue = pipelines.length
        ? await deps.slicer.listPresets().catch((err: unknown) => {
            logger.warn({ err }, "Could not read Bambuddy preset names");
            return {};
          })
        : {};
      return json(200, {
        recipes: pipelines.map((p) => describePipeline(p, catalogue)),
        adminUrl: user.role === "admin" ? (deps.recipesAdminUrl ?? null) : null,
      });
    } catch (err) {
      logger.error({ err }, "Could not list Bambuddy pipelines");
      return fail(
        502,
        "Couldn't load slicing recipes from the slicer. Try again in a minute.",
      );
    }
  });

  // ── Start ────────────────────────────────────────────────────────────────
  app.post("/api/print-queue/slice", async (c) => {
    const user = await deps.getUser(c.req.raw);
    if (!user) return fail(401, "Sign in to slice models.");

    let form: Awaited<ReturnType<typeof c.req.formData>>;
    try {
      form = await c.req.formData();
    } catch {
      return fail(400, "Send the model as a file upload.");
    }
    const file = form.get("file");
    if (!(file instanceof File))
      return fail(400, "Choose a model file to slice.");

    const fields = sliceFormSchema.safeParse({
      pipelineId: form.get("pipelineId") ?? undefined,
      projectName: form.get("projectName") ?? undefined,
      personalUse: form.get("personalUse") ?? undefined,
    });
    if (!fields.success) return fail(400, "Choose a slicing recipe.");

    const bytes = new Uint8Array(await file.arrayBuffer());
    const check = checkModelUpload(file.name, bytes);
    if (!check.ok) return fail(check.status, check.message);

    let pipeline;
    try {
      pipeline = await deps.slicer.getPipeline(fields.data.pipelineId);
    } catch (err) {
      logger.error({ err }, "Could not read Bambuddy pipeline");
      return fail(502, "Couldn't reach the slicer. Try again in a minute.");
    }
    if (!pipeline)
      return fail(400, "That recipe no longer exists. Pick another one.");

    const projectName =
      fields.data.personalUse === "true" || !fields.data.projectName
        ? "Personal"
        : fields.data.projectName;
    const sourceName = safeModelFilename(file.name);

    const job = await deps.prisma.sliceJob.create({
      data: {
        userId: user.id,
        sourceName,
        projectName,
        pipelineId: pipeline.id,
        pipelineName: pipeline.name,
        status: "UPLOADING",
      },
    });

    background(async () => {
      let fileId: number | null = null;
      try {
        fileId = await deps.slicer.uploadModel(sourceName, Buffer.from(bytes));
        await deps.prisma.sliceJob.update({
          where: { id: job.id },
          data: { bambuddyFileId: fileId, status: "SLICING", progress: 0 },
        });
        const sliceJobId = await deps.slicer.startSlice(fileId, pipeline);
        await deps.prisma.sliceJob.update({
          where: { id: job.id },
          data: { bambuddySliceJobId: sliceJobId },
        });
      } catch (err) {
        logger.error({ err, sliceJob: job.id }, "Could not start slicing");
        await deps.prisma.sliceJob.update({
          where: { id: job.id },
          data: { status: "FAILED", error: friendly(err) },
        });
        await bestEffortDelete(fileId);
      }
    });

    return json(202, { id: job.id });
  });

  // ── Follow ───────────────────────────────────────────────────────────────
  app.get("/api/print-queue/slice/:id", async (c) => {
    const user = await deps.getUser(c.req.raw);
    if (!user) return fail(401, "Sign in to slice models.");
    const id = sliceJobIdSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail(404, "Slice job not found.");

    // Someone else's job is "not found", so ids can't be probed.
    let job = await deps.prisma.sliceJob.findFirst({
      where: { id: id.data, userId: user.id },
    });
    if (!job) return fail(404, "Slice job not found.");

    if (job.status === "SLICING" && job.bambuddySliceJobId) {
      try {
        const remote = await deps.slicer.getSliceJob(job.bambuddySliceJobId);
        if (remote.status === "failed") {
          job = await deps.prisma.sliceJob.update({
            where: { id: job.id },
            data: {
              status: "FAILED",
              error: plainSliceError(remote.error_status, remote.error_detail),
            },
          });
          await bestEffortDelete(job.bambuddyFileId);
        } else if (remote.status === "completed" && remote.result) {
          const result = remote.result;
          // Only one poll may move it on, so the file is sent to the queue once.
          const moved = await deps.prisma.sliceJob.updateMany({
            where: { id: job.id, status: "SLICING" },
            data: {
              status: "FINISHING",
              progress: 100,
              stage: "Preparing the print",
              bambuddySlicedFileId: result.library_file_id,
              printTimeSeconds: Math.round(result.print_time_seconds),
              filamentGrams: Math.round(result.filament_used_g * 10) / 10,
            },
          });
          if (moved.count === 1) {
            const current = job;
            background(async () => {
              try {
                const bytes = await deps.slicer.downloadFile(
                  result.library_file_id,
                );
                const filename = await resolveUniqueFilename(
                  buildPrintUploadFilename(
                    user.name,
                    current.projectName,
                    slicedFilename(current.sourceName),
                  ),
                  deps.archiveNameTaken,
                );
                const archiveId = await deps.uploadArchive(filename, bytes);
                await deps.prisma.sliceJob.update({
                  where: { id: current.id },
                  data: { status: "DONE", archiveId, stage: null },
                });
                await bestEffortDelete(current.bambuddyFileId);
                await bestEffortDelete(result.library_file_id);
              } catch (err) {
                logger.error(
                  { err, sliceJob: current.id },
                  "Could not hand the sliced file to the queue",
                );
                await deps.prisma.sliceJob.update({
                  where: { id: current.id },
                  data: {
                    status: "FAILED",
                    error:
                      "It sliced, but the file couldn't be added to the print queue. Try again.",
                  },
                });
              }
            });
          }
          job =
            (await deps.prisma.sliceJob.findFirst({ where: { id: job.id } })) ??
            job;
        } else {
          const percent = remote.progress?.total_percent;
          job = await deps.prisma.sliceJob.update({
            where: { id: job.id },
            data: {
              progress:
                typeof percent === "number"
                  ? Math.max(0, Math.min(99, Math.round(percent)))
                  : job.progress,
              stage: remote.progress?.stage?.slice(0, 80) ?? job.stage,
            },
          });
        }
      } catch (err) {
        // A missed poll is fine; say so only if the slicer has forgotten the job.
        if (err instanceof BambuddyError && err.status === 404) {
          job = await deps.prisma.sliceJob.update({
            where: { id: job.id },
            data: {
              status: "FAILED",
              error:
                "The slicer restarted and lost this job. Start the slice again.",
            },
          });
        } else {
          logger.warn({ err, sliceJob: job.id }, "Slice job poll failed");
        }
      }
    }

    return json(200, toView(job));
  });
}
