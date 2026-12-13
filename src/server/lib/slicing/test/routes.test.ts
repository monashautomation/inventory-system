// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type { SliceJob } from "@prisma/client";
import { mountSliceRoutes, type SliceDeps, type SliceUser } from "../routes";
import type {
  BambuddyPipeline,
  BambuddySliceJob,
  SlicerClient,
} from "@/server/lib/bambuddySlicing";
import { BambuddyError } from "@/server/lib/bambuddy";

// ─── Fakes ───────────────────────────────────────────────────────────────────

const sam: SliceUser = { id: "user-sam", name: "Sam Tester", role: "user" };
const jordan: SliceUser = {
  id: "user-jordan",
  name: "Jordan Example",
  role: "user",
};
const admin: SliceUser = {
  id: "user-admin",
  name: "Test Admin",
  role: "admin",
};

const pipeline: BambuddyPipeline = {
  id: 7,
  name: "P1S PLA standard",
  description: "Everyday PLA parts",
  printer_preset: { source: "standard", id: "Bambu Lab P1S 0.4 nozzle" },
  process_preset: { source: "local", id: "12" },
  filament_presets: [{ source: "standard", id: "Bambu PLA Basic @BBL X1C" }],
  bed_type: "Textured PEI Plate",
  target_kind: "printer_class",
  target_printer_id: null,
  target_model_class: "P1S",
};

/** A tiny in-memory SliceJob table with the calls the routes make. */
function fakeDb() {
  const rows = new Map<string, SliceJob>();
  let n = 0;
  const matches = (row: SliceJob, where: Record<string, unknown>) =>
    Object.entries(where).every(([k, v]) => row[k as keyof SliceJob] === v);
  const sliceJob = {
    create: vi.fn(({ data }: { data: Partial<SliceJob> }) => {
      n += 1;
      const id = `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
      const row = {
        id,
        status: "UPLOADING",
        progress: null,
        stage: null,
        error: null,
        bambuddyFileId: null,
        bambuddySliceJobId: null,
        bambuddySlicedFileId: null,
        archiveId: null,
        printTimeSeconds: null,
        filamentGrams: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...data,
      } as SliceJob;
      rows.set(id, row);
      return Promise.resolve(row);
    }),
    update: vi.fn(
      ({ where, data }: { where: { id: string }; data: Partial<SliceJob> }) => {
        const row = { ...rows.get(where.id)!, ...data } as SliceJob;
        rows.set(where.id, row);
        return Promise.resolve(row);
      },
    ),
    updateMany: vi.fn(
      ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: Partial<SliceJob>;
      }) => {
        let count = 0;
        for (const row of rows.values()) {
          if (matches(row, where)) {
            rows.set(row.id, { ...row, ...data } as SliceJob);
            count += 1;
          }
        }
        return Promise.resolve({ count });
      },
    ),
    findFirst: vi.fn(({ where }: { where: Record<string, unknown> }) => {
      return Promise.resolve(
        [...rows.values()].find((r) => matches(r, where)) ?? null,
      );
    }),
  };
  return { rows, sliceJob };
}

function fakeSlicer(job: Partial<BambuddySliceJob> = {}): SlicerClient & {
  remote: BambuddySliceJob;
} {
  const remote: BambuddySliceJob = {
    job_id: 501,
    status: "running",
    progress: { stage: "Generating G-code", total_percent: 42 },
    ...job,
  };
  return {
    remote,
    listPipelines: vi.fn(() => Promise.resolve([pipeline])),
    getPipeline: vi.fn((id: number) =>
      Promise.resolve(id === pipeline.id ? pipeline : null),
    ),
    listPresets: vi.fn(() =>
      Promise.resolve({
        local: {
          printer: [],
          process: [
            {
              id: "12",
              name: "0.20mm Standard @BBL P1S",
              source: "local" as const,
            },
          ],
          filament: [],
        },
      }),
    ),
    uploadModel: vi.fn(() => Promise.resolve(301)),
    startSlice: vi.fn(() => Promise.resolve(501)),
    getSliceJob: vi.fn(() => Promise.resolve(remote)),
    downloadFile: vi.fn(() => Promise.resolve(Buffer.from("PK\x03\x04sliced"))),
    deleteFile: vi.fn(() => Promise.resolve(undefined)),
  };
}

// A valid binary STL: 80-byte header, count 1, one 50-byte triangle.
function binaryStl(): Uint8Array {
  const bytes = new Uint8Array(134);
  new DataView(bytes.buffer).setUint32(80, 1, true);
  return bytes;
}

function setup(user: SliceUser | null, slicer = fakeSlicer()) {
  const db = fakeDb();
  const pending: Promise<void>[] = [];
  const deps: SliceDeps = {
    getUser: () => Promise.resolve(user),
    prisma: db as unknown as SliceDeps["prisma"],
    slicer,
    uploadArchive: vi.fn(() => Promise.resolve(9001)),
    archiveNameTaken: vi.fn(() => Promise.resolve(false)),
    recipesAdminUrl:
      "https://bambuddy.example.test/settings?tab=queue&sub=pipelines",
    background: (work) => {
      pending.push(work());
    },
  };
  const app = new Hono();
  mountSliceRoutes(app, deps);
  const settle = async () => {
    while (pending.length) await pending.shift();
  };
  const as = (who: SliceUser | null) => {
    deps.getUser = () => Promise.resolve(who);
  };
  return { app, db, deps, slicer, settle, as };
}

function upload(
  name = "bracket.stl",
  bytes: Uint8Array = binaryStl(),
  pipelineId = "7",
) {
  const form = new FormData();
  form.append("file", new File([new Uint8Array(bytes)], name));
  form.append("pipelineId", pipelineId);
  form.append("projectName", "Rover arm");
  form.append("personalUse", "false");
  return new Request("http://localhost/api/print-queue/slice", {
    method: "POST",
    body: form,
  });
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("slice routes: signed out", () => {
  it("refuses every route", async () => {
    const { app } = setup(null);
    expect((await app.request("/api/print-queue/slice-recipes")).status).toBe(
      401,
    );
    expect((await app.request(upload())).status).toBe(401);
    expect(
      (
        await app.request(
          "/api/print-queue/slice/00000000-0000-4000-8000-000000000001",
        )
      ).status,
    ).toBe(401);
  });
});

describe("GET /api/print-queue/slice-recipes", () => {
  it("lists recipes in plain words, with the admin link only for admins", async () => {
    const { app, as } = setup(sam);
    const res = await app.request("/api/print-queue/slice-recipes");
    const body = (await res.json()) as {
      recipes: {
        name: string;
        printer: string;
        filament: string;
        quality: string;
        bed: string;
      }[];
      adminUrl: string | null;
    };
    expect(res.status).toBe(200);
    expect(body.recipes[0]).toMatchObject({
      name: "P1S PLA standard",
      printer: "P1S printers (Bambu Lab P1S 0.4 nozzle)",
      filament: "Bambu PLA Basic @BBL X1C",
      quality: "0.20mm Standard @BBL P1S",
      bed: "Textured PEI plate",
    });
    expect(body.adminUrl).toBeNull();

    as(admin);
    const asAdmin = (await (
      await app.request("/api/print-queue/slice-recipes")
    ).json()) as {
      adminUrl: string | null;
    };
    expect(asAdmin.adminUrl).toContain("sub=pipelines");
  });

  it("says so when Bambuddy can't be reached, without leaking its address", async () => {
    const slicer = fakeSlicer();
    slicer.listPipelines = vi.fn(() =>
      Promise.reject(new Error("connect ECONNREFUSED 10.0.0.5:8000")),
    );
    const { app } = setup(sam, slicer);
    const res = await app.request("/api/print-queue/slice-recipes");
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("10.0.0.5");
  });
});

describe("POST /api/print-queue/slice: validation", () => {
  it.each([
    ["notes.txt", new Uint8Array(200), 400],
    [
      "part.gcode.3mf",
      new Uint8Array([0x50, 0x4b, 3, 4, ...new Array<number>(100).fill(0)]),
      400,
    ],
    ["fake.3mf", new Uint8Array(200), 400],
    ["fake.stl", new Uint8Array(200).fill(65), 400],
    ["empty.stl", new Uint8Array(10), 400],
  ])("rejects %s", async (name, bytes, status) => {
    const { app, db } = setup(sam);
    const res = await app.request(upload(name, bytes));
    expect(res.status).toBe(status);
    expect(db.sliceJob.create).not.toHaveBeenCalled();
  });

  it("rejects a missing or unknown recipe", async () => {
    const { app } = setup(sam);
    expect(
      (await app.request(upload("a.stl", binaryStl(), "abc"))).status,
    ).toBe(400);
    expect((await app.request(upload("a.stl", binaryStl(), "99"))).status).toBe(
      400,
    );
  });

  it("rejects a request without a file", async () => {
    const { app } = setup(sam);
    const form = new FormData();
    form.append("pipelineId", "7");
    const res = await app.request(
      new Request("http://localhost/api/print-queue/slice", {
        method: "POST",
        body: form,
      }),
    );
    expect(res.status).toBe(400);
  });
});

describe("slicing a model end to end (mocked Bambuddy)", () => {
  let ctx: ReturnType<typeof setup>;
  let id: string;

  beforeEach(async () => {
    ctx = setup(sam);
    const res = await ctx.app.request(upload("My bracket v2!.stl"));
    expect(res.status).toBe(202);
    id = ((await res.json()) as { id: string }).id;
    await ctx.settle();
  });

  it("uploads to the library and slices with the recipe's presets", () => {
    expect(ctx.slicer.uploadModel).toHaveBeenCalledWith(
      "My bracket v2.stl",
      expect.any(Buffer),
    );
    expect(ctx.slicer.startSlice).toHaveBeenCalledWith(301, pipeline);
    const row = ctx.db.rows.get(id)!;
    expect(row).toMatchObject({
      userId: sam.id,
      status: "SLICING",
      bambuddyFileId: 301,
      bambuddySliceJobId: 501,
      projectName: "Rover arm",
    });
  });

  it("shows progress while slicing, without Bambuddy's ids", async () => {
    const res = await ctx.app.request(`/api/print-queue/slice/${id}`);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      status: "slicing",
      progress: 42,
      stage: "Generating G-code",
    });
    expect(JSON.stringify(body)).not.toMatch(/301|501/);
  });

  it("hides the job from another member (404, not 403)", async () => {
    ctx.as(jordan);
    const res = await ctx.app.request(`/api/print-queue/slice/${id}`);
    expect(res.status).toBe(404);
    expect(ctx.slicer.getSliceJob).not.toHaveBeenCalled();
  });

  it("404s an unknown or malformed id", async () => {
    expect(
      (await ctx.app.request("/api/print-queue/slice/not-a-uuid")).status,
    ).toBe(404);
    expect(
      (
        await ctx.app.request(
          "/api/print-queue/slice/00000000-0000-4000-8000-999999999999",
        )
      ).status,
    ).toBe(404);
  });

  it("when done, sends the sliced file to the queue's archive once and reports estimates", async () => {
    Object.assign(ctx.slicer.remote, {
      status: "completed",
      result: {
        library_file_id: 302,
        name: "bracket.gcode.3mf",
        print_time_seconds: 5432.4,
        filament_used_g: 12.345,
      },
    });
    // Two polls at once must not upload twice.
    await Promise.all([
      ctx.app.request(`/api/print-queue/slice/${id}`),
      ctx.app.request(`/api/print-queue/slice/${id}`),
    ]);
    await ctx.settle();
    expect(ctx.deps.uploadArchive).toHaveBeenCalledTimes(1);
    const [filename] = (ctx.deps.uploadArchive as ReturnType<typeof vi.fn>).mock
      .calls[0] as [string];
    expect(filename).toMatch(/^Sam-Tester_Rover-arm_.*\.gcode\.3mf$/);

    const res = await ctx.app.request(`/api/print-queue/slice/${id}`);
    expect(await res.json()).toMatchObject({
      status: "done",
      archiveId: 9001,
      printTimeSeconds: 5432,
      filamentGrams: 12.3,
    });
    // Library copies are tidied away once the archive exists.
    expect(ctx.slicer.deleteFile).toHaveBeenCalledWith(301);
    expect(ctx.slicer.deleteFile).toHaveBeenCalledWith(302);
  });

  it("explains a failed slice in plain words and suggests another recipe", async () => {
    Object.assign(ctx.slicer.remote, {
      status: "failed",
      error_status: 400,
      error_detail: "Model is outside the printable area",
    });
    const res = await ctx.app.request(`/api/print-queue/slice/${id}`);
    const body = (await res.json()) as { status: string; error: string };
    expect(body.status).toBe("failed");
    expect(body.error).toContain("outside the printable area");
    expect(body.error).toContain("Try another recipe");
    expect(ctx.slicer.deleteFile).toHaveBeenCalledWith(301);
  });

  it("fails clearly if the slicer forgot the job", async () => {
    ctx.slicer.getSliceJob = vi.fn(() =>
      Promise.reject(
        new BambuddyError(
          404,
          null,
          '{"detail":"Slice job not found or expired"}',
          "slice job",
        ),
      ),
    );
    const body = (await (
      await ctx.app.request(`/api/print-queue/slice/${id}`)
    ).json()) as {
      status: string;
      error: string;
    };
    expect(body).toMatchObject({ status: "failed" });
    expect(body.error).toMatch(/Start the slice again/);
  });
});

describe("a slice that can't start", () => {
  it("records Bambuddy's reason, not its HTTP dump", async () => {
    const slicer = fakeSlicer();
    slicer.startSlice = vi.fn(() =>
      Promise.reject(
        new BambuddyError(
          400,
          null,
          '{"detail":"STEP files cannot be sliced."}',
          "start slice",
        ),
      ),
    );
    const ctx = setup(sam, slicer);
    const { id } = (await (await ctx.app.request(upload())).json()) as {
      id: string;
    };
    await ctx.settle();
    const row = ctx.db.rows.get(id)!;
    expect(row.status).toBe("FAILED");
    expect(row.error).toContain("STEP files cannot be sliced.");
    expect(row.error).not.toContain("HTTP");
    expect(slicer.deleteFile).toHaveBeenCalledWith(301);
  });
});
