/**
 * Server-side slicing: the rules, kept pure so they can be tested on their own.
 * The routes in ./routes.ts do the I/O.
 */
import { z } from "zod";
import type { SliceJob } from "@prisma/client";
import type {
  BambuddyPipeline,
  PresetCatalogue,
  PresetRef,
} from "../bambuddySlicing";

/** Models are smaller than sliced files; Bambuddy's sidecar is the real limit. */
export const MAX_MODEL_BYTES = 200 * 1024 * 1024;

export const sliceFormSchema = z.object({
  pipelineId: z.coerce.number().int().positive(),
  projectName: z.string().trim().max(100).default(""),
  personalUse: z.enum(["true", "false"]).default("false"),
});

export const sliceJobIdSchema = z.uuid();

type UploadCheck =
  | { ok: true; kind: "stl" | "3mf" }
  | { ok: false; status: 400 | 413; message: string };

/**
 * Is this a model Bambuddy can slice? STL or plain 3MF, within the size limit, and the
 * bytes look like what the name says. Already-sliced .gcode.3mf files go through the
 * normal upload instead.
 */
export function checkModelUpload(name: string, bytes: Uint8Array): UploadCheck {
  const lower = name.toLowerCase().trim();
  if (lower.endsWith(".gcode.3mf")) {
    return {
      ok: false,
      status: 400,
      message:
        'This file is already sliced (.gcode.3mf). Choose "Already sliced" to upload it as it is.',
    };
  }
  const kind = lower.endsWith(".stl")
    ? "stl"
    : lower.endsWith(".3mf")
      ? "3mf"
      : null;
  if (!kind) {
    return {
      ok: false,
      status: 400,
      message:
        "Only STL and 3MF models can be sliced. Export your model as one of those.",
    };
  }
  if (bytes.byteLength > MAX_MODEL_BYTES) {
    return {
      ok: false,
      status: 413,
      message:
        "That model is over 200 MB. Simplify it or split it, then try again.",
    };
  }
  if (bytes.byteLength < 84) {
    return {
      ok: false,
      status: 400,
      message: "That file is empty or too small to be a model.",
    };
  }
  if (kind === "3mf") {
    // A 3MF is a zip archive.
    const zip =
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      bytes[2] === 0x03 &&
      bytes[3] === 0x04;
    if (!zip) {
      return {
        ok: false,
        status: 400,
        message: "That file isn't a valid 3MF.",
      };
    }
  } else {
    // Text STL starts with "solid"; binary STL is an 80-byte header, a triangle
    // count, then 50 bytes per triangle.
    const head = new TextDecoder().decode(bytes.subarray(0, 5)).toLowerCase();
    const count = new DataView(
      bytes.buffer,
      bytes.byteOffset + 80,
      4,
    ).getUint32(0, true);
    const binaryMatches = 84 + count * 50 === bytes.byteLength;
    if (head !== "solid" && !binaryMatches) {
      return {
        ok: false,
        status: 400,
        message: "That file isn't a valid STL.",
      };
    }
  }
  return { ok: true, kind };
}

// ─── Recipes (pipelines) in plain words ──────────────────────────────────────

export interface RecipeView {
  id: number;
  name: string;
  description: string | null;
  /** e.g. "Bambu Lab P1S 0.4 nozzle" or "X1C printers" */
  printer: string;
  /** e.g. "Bambu PLA Basic" or "Bambu PLA Basic + PETG HF" */
  filament: string;
  /** e.g. "0.20mm Standard" */
  quality: string;
  bed: string | null;
  /** Bambu model code to pre-select when queueing, if the recipe targets one. */
  modelClass: string | null;
}

/** A preset's display name: its catalogue name, else a standard preset's id (which is its name). */
export function presetName(
  ref: PresetRef,
  slot: "printer" | "process" | "filament",
  catalogue: PresetCatalogue,
): string {
  const found = catalogue[ref.source]?.[slot]?.find((p) => p.id === ref.id);
  if (found?.name) return found.name;
  return ref.source === "standard" ? ref.id : `${slot} preset ${ref.id}`;
}

const BED_NAMES: Record<string, string> = {
  "Cool Plate": "Cool plate",
  "Engineering Plate": "Engineering plate",
  "High Temp Plate": "High-temp plate",
  "Textured PEI Plate": "Textured PEI plate",
  "Supertack Plate": "SuperTack plate",
};

export function describePipeline(
  p: BambuddyPipeline,
  catalogue: PresetCatalogue,
): RecipeView {
  const printerName = presetName(p.printer_preset, "printer", catalogue);
  const filaments = [
    ...new Set(
      p.filament_presets.map((f) => presetName(f, "filament", catalogue)),
    ),
  ];
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    printer:
      p.target_kind === "printer_class" && p.target_model_class
        ? `${p.target_model_class} printers (${printerName})`
        : printerName,
    filament: filaments.join(" + ") || "Not set",
    quality: presetName(p.process_preset, "process", catalogue),
    bed: p.bed_type ? (BED_NAMES[p.bed_type] ?? p.bed_type) : null,
    modelClass: p.target_model_class,
  };
}

// ─── Errors in plain words ───────────────────────────────────────────────────

/** Bambuddy's slice failure, cut to something a member can read, with what to do next. */
export function plainSliceError(
  status: number | null | undefined,
  detail: string | null | undefined,
): string {
  const text = (detail ?? "")
    .replace(/\s+/g, " ")
    .replace(/https?:\/\/\S+/g, "")
    .trim();
  const short = text.length > 240 ? `${text.slice(0, 237)}…` : text;
  if (status === 404)
    return "The recipe's printer or filament settings are missing in Bambuddy. Try another recipe, or ask an admin to fix this one.";
  if (!short)
    return "The slicer couldn't slice this model. Try another recipe.";
  return `The slicer couldn't slice this model: ${short} Try another recipe.`;
}

// ─── What the browser sees ───────────────────────────────────────────────────

export interface SliceJobView {
  id: string;
  status: "uploading" | "slicing" | "finishing" | "done" | "failed";
  sourceName: string;
  recipe: string;
  progress: number | null;
  stage: string | null;
  error: string | null;
  printTimeSeconds: number | null;
  filamentGrams: number | null;
  /** Only once done: the sliced file, ready for the normal queue. */
  archiveId: number | null;
}

/** No Bambuddy library or slice-job ids leave the server. */
export function toView(job: SliceJob): SliceJobView {
  const done = job.status === "DONE";
  return {
    id: job.id,
    status: job.status.toLowerCase() as SliceJobView["status"],
    sourceName: job.sourceName,
    recipe: job.pipelineName,
    progress: job.progress,
    stage: job.stage,
    error: job.status === "FAILED" ? job.error : null,
    printTimeSeconds: job.printTimeSeconds,
    filamentGrams: job.filamentGrams,
    archiveId: done ? job.archiveId : null,
  };
}

/** "model.stl" -> "model.gcode.3mf" */
export function slicedFilename(sourceName: string): string {
  return `${sourceName.replace(/\.(stl|3mf)$/i, "")}.gcode.3mf`;
}
