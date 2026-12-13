import { describe, expect, it } from "vitest";
import type { SliceJob } from "@prisma/client";
import {
  checkModelUpload,
  MAX_MODEL_BYTES,
  plainSliceError,
  presetName,
  slicedFilename,
  toView,
} from "../slicing";
import { safeModelFilename } from "@/server/lib/bambuddySlicing";

describe("checkModelUpload", () => {
  const binaryStl = () => {
    const b = new Uint8Array(84 + 50 * 2);
    new DataView(b.buffer).setUint32(80, 2, true);
    return b;
  };

  it("accepts a binary STL whose size matches its triangle count", () => {
    expect(checkModelUpload("part.STL", binaryStl())).toEqual({
      ok: true,
      kind: "stl",
    });
  });

  it("accepts a text STL", () => {
    const text = new TextEncoder().encode(
      `solid part\n${" ".repeat(100)}\nendsolid`,
    );
    expect(checkModelUpload("part.stl", text)).toEqual({
      ok: true,
      kind: "stl",
    });
  });

  it("accepts a 3MF (zip)", () => {
    const zip = new Uint8Array(200);
    zip.set([0x50, 0x4b, 0x03, 0x04]);
    expect(checkModelUpload("part.3mf", zip)).toEqual({
      ok: true,
      kind: "3mf",
    });
  });

  it("sends already-sliced files to the normal upload", () => {
    const res = checkModelUpload("part.gcode.3mf", new Uint8Array(200));
    expect(res).toMatchObject({ ok: false, status: 400 });
  });

  it("rejects other types, fakes and oversize files", () => {
    expect(checkModelUpload("part.step", new Uint8Array(200))).toMatchObject({
      ok: false,
    });
    expect(checkModelUpload("part.3mf", new Uint8Array(200))).toMatchObject({
      ok: false,
    });
    expect(
      checkModelUpload("part.stl", new Uint8Array(200).fill(1)),
    ).toMatchObject({ ok: false });
    const huge = { byteLength: MAX_MODEL_BYTES + 1 } as Uint8Array;
    expect(checkModelUpload("part.stl", huge)).toMatchObject({
      ok: false,
      status: 413,
    });
  });
});

describe("plainSliceError", () => {
  it("keeps Bambuddy's reason, drops URLs, and suggests another recipe", () => {
    const msg = plainSliceError(
      400,
      "Bad preset; see https://example.test/x for help",
    );
    expect(msg).toContain("Bad preset");
    expect(msg).not.toContain("https://");
    expect(msg).toMatch(/Try another recipe\.$/);
  });

  it("has a fallback when there is no detail", () => {
    expect(plainSliceError(500, "")).toMatch(/Try another recipe/);
  });

  it("explains missing presets", () => {
    expect(plainSliceError(404, "Preset not found")).toMatch(
      /missing in Bambuddy/,
    );
  });
});

describe("presetName", () => {
  it("uses the catalogue name, else the standard preset's id, else a label", () => {
    const catalogue = {
      local: {
        printer: [],
        process: [{ id: "3", name: "Fine", source: "local" as const }],
        filament: [],
      },
    };
    expect(presetName({ source: "local", id: "3" }, "process", catalogue)).toBe(
      "Fine",
    );
    expect(
      presetName({ source: "standard", id: "Bambu PLA Basic" }, "filament", {}),
    ).toBe("Bambu PLA Basic");
    expect(presetName({ source: "cloud", id: "PFUS1" }, "filament", {})).toBe(
      "filament preset PFUS1",
    );
  });
});

describe("filenames", () => {
  it("makes a model name Bambuddy and SD cards accept", () => {
    expect(safeModelFilename("Robot arm: v2/final?.STL")).toBe(
      "Robot arm- v2-final.stl",
    );
    expect(safeModelFilename("../../etc/passwd.3mf")).toBe("etc-passwd.3mf");
    expect(safeModelFilename("???.stl")).toBe("model.stl");
  });

  it("names the sliced file after the model", () => {
    expect(slicedFilename("bracket.stl")).toBe("bracket.gcode.3mf");
    expect(slicedFilename("bracket.3MF")).toBe("bracket.gcode.3mf");
  });
});

describe("toView", () => {
  it("never includes Bambuddy's library or slice-job ids, and the archive only when done", () => {
    const base = {
      id: "j1",
      userId: "u",
      status: "SLICING",
      sourceName: "a.stl",
      projectName: "P",
      pipelineId: 7,
      pipelineName: "Recipe",
      progress: 10,
      stage: "Slicing",
      error: null,
      bambuddyFileId: 111,
      bambuddySliceJobId: 222,
      bambuddySlicedFileId: 333,
      archiveId: 444,
      printTimeSeconds: null,
      filamentGrams: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as SliceJob;
    const slicing = JSON.stringify(toView(base));
    expect(slicing).not.toMatch(/111|222|333|444/);
    expect(toView({ ...base, status: "DONE" }).archiveId).toBe(444);
  });
});
