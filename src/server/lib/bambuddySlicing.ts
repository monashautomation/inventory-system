/**
 * Bambuddy's slicer, as Inventory uses it: list the slicing recipes ("pipelines"),
 * put a model in Bambuddy's library, slice it with a recipe's presets, follow the job,
 * and fetch the sliced file back. Printing is not started here: the sliced file goes
 * through Inventory's own queue and approval like any uploaded .gcode.3mf.
 *
 * Every call goes to BAMBUDDY_ENDPOINT only, signed in as Inventory's own Bambuddy
 * account (BAMBUDDY_USERNAME / BAMBUDDY_PASSWORD). Nothing here is sent to the browser.
 */
import { BambuddyError, checkResponse, loginForBearer } from "./bambuddy";

// ─── Bambuddy shapes (v1.3.2) ────────────────────────────────────────────────

export type PresetSource = "orca_cloud" | "cloud" | "local" | "standard";

export interface PresetRef {
  source: PresetSource;
  id: string;
}

export interface BambuddyPipeline {
  id: number;
  name: string;
  description: string | null;
  printer_preset: PresetRef;
  process_preset: PresetRef;
  filament_presets: PresetRef[];
  bed_type: string | null;
  target_kind: "specific_printer" | "printer_class";
  target_printer_id: number | null;
  target_model_class: string | null;
}

interface UnifiedPreset {
  id: string;
  name: string;
  source: PresetSource;
  filament_type?: string | null;
}

interface PresetsBySlot {
  printer: UnifiedPreset[];
  process: UnifiedPreset[];
  filament: UnifiedPreset[];
}

export type PresetCatalogue = Partial<Record<PresetSource, PresetsBySlot>>;

export interface BambuddySliceJob {
  job_id: number;
  status: "pending" | "running" | "completed" | "failed";
  progress: { stage?: string; total_percent?: number } | null;
  result?: {
    library_file_id: number;
    name: string;
    print_time_seconds: number;
    filament_used_g: number;
  };
  error_status?: number | null;
  error_detail?: string | null;
}

/** What Inventory needs from Bambuddy to slice. Swappable in tests. */
export interface SlicerClient {
  listPipelines: () => Promise<BambuddyPipeline[]>;
  getPipeline: (id: number) => Promise<BambuddyPipeline | null>;
  listPresets: () => Promise<PresetCatalogue>;
  uploadModel: (filename: string, bytes: Buffer) => Promise<number>;
  startSlice: (fileId: number, pipeline: BambuddyPipeline) => Promise<number>;
  getSliceJob: (jobId: number) => Promise<BambuddySliceJob>;
  downloadFile: (fileId: number) => Promise<Buffer>;
  deleteFile: (fileId: number) => Promise<void>;
}

// ─── HTTP plumbing ───────────────────────────────────────────────────────────

function endpoint(): string {
  const value = process.env.BAMBUDDY_ENDPOINT?.replace(/\/$/, "");
  if (!value) throw new Error("BAMBUDDY_ENDPOINT must be set.");
  return value;
}

const TOKEN_TTL_MS = 10 * 60 * 1000;
let cachedToken: { value: string; expiresAt: number } | null = null;

async function bearer(force = false): Promise<string> {
  if (!force && cachedToken && cachedToken.expiresAt > Date.now()) {
    return cachedToken.value;
  }
  const value = await loginForBearer();
  cachedToken = { value, expiresAt: Date.now() + TOKEN_TTL_MS };
  return value;
}

/** Only relative API paths are accepted, so a call can never leave BAMBUDDY_ENDPOINT. */
async function call(
  path: string,
  init: RequestInit & { timeoutMs?: number } = {},
  context = path,
): Promise<Response> {
  if (!path.startsWith("/api/v1/") || path.includes("..")) {
    throw new Error(`Refusing Bambuddy path ${path}`);
  }
  const send = async (token: string) =>
    fetch(`${endpoint()}${path}`, {
      ...init,
      headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(init.timeoutMs ?? 30_000),
    });
  let res = await send(await bearer());
  if (res.status === 401) res = await send(await bearer(true));
  await checkResponse(res, context);
  return res;
}

/** A filename Bambuddy (and a FAT32 SD card) accepts: letters, digits, - _ . ( ) and spaces. */
export function safeModelFilename(original: string): string {
  const lower = original.toLowerCase();
  const ext = lower.endsWith(".stl") ? ".stl" : ".3mf";
  const base = original
    .slice(0, original.length - ext.length)
    .replace(/[^\w.\- ()]+/g, "-")
    .replace(/^[-. ]+|[-. ]+$/g, "")
    .slice(0, 80);
  return `${base || "model"}${ext}`;
}

// ─── The real client ─────────────────────────────────────────────────────────

export const bambuddySlicer: SlicerClient = {
  async listPipelines() {
    const res = await call("/api/v1/slicer-pipelines/", {}, "list pipelines");
    const data = (await res.json()) as { pipelines?: BambuddyPipeline[] };
    return data.pipelines ?? [];
  },

  async getPipeline(id) {
    try {
      const res = await call(
        `/api/v1/slicer-pipelines/${id}`,
        {},
        "get pipeline",
      );
      return (await res.json()) as BambuddyPipeline;
    } catch (err) {
      if (err instanceof BambuddyError && err.status === 404) return null;
      throw err;
    }
  },

  async listPresets() {
    const res = await call(
      "/api/v1/slicer/presets",
      { timeoutMs: 20_000 },
      "list presets",
    );
    return (await res.json()) as PresetCatalogue;
  },

  async uploadModel(filename, bytes) {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(bytes)]), filename);
    const res = await call(
      "/api/v1/library/files/?generate_stl_thumbnails=false",
      { method: "POST", body: form, timeoutMs: 85_000 },
      "upload model",
    );
    const data = (await res.json()) as { id?: number };
    if (typeof data.id !== "number") {
      throw new Error("Bambuddy upload response had no file id");
    }
    return data.id;
  },

  async startSlice(fileId, pipeline) {
    const res = await call(
      `/api/v1/library/files/${fileId}/slice`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          printer_preset: pipeline.printer_preset,
          process_preset: pipeline.process_preset,
          filament_presets: pipeline.filament_presets,
          bed_type: pipeline.bed_type,
          export_3mf: true,
        }),
      },
      "start slice",
    );
    const data = (await res.json()) as { job_id?: number };
    if (typeof data.job_id !== "number") {
      throw new Error("Bambuddy slice response had no job id");
    }
    return data.job_id;
  },

  async getSliceJob(jobId) {
    const res = await call(`/api/v1/slice-jobs/${jobId}`, {}, "slice job");
    return (await res.json()) as BambuddySliceJob;
  },

  async downloadFile(fileId) {
    const res = await call(
      `/api/v1/library/files/${fileId}/download`,
      { timeoutMs: 85_000 },
      "download sliced file",
    );
    return Buffer.from(await res.arrayBuffer());
  },

  async deleteFile(fileId) {
    await call(
      `/api/v1/library/files/${fileId}`,
      { method: "DELETE" },
      "delete library file",
    );
  },
};
