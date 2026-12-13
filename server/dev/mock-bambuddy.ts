/**
 * A fake Bambuddy for trying Inventory's print queue and slicing locally, with no
 * printers, slicer or real Bambuddy. Local development and tests only.
 *
 *   bun server/dev/mock-bambuddy.ts            # listens on :8765
 *   BAMBUDDY_ENDPOINT=http://localhost:8765 BAMBUDDY_API_KEY=x \
 *   BAMBUDDY_USERNAME=x BAMBUDDY_PASSWORD=x bun run dev
 *
 * MOCK_BAMBUDDY_NO_PIPELINES=1 starts it with no slicing recipes.
 * The recipe named "... (fails)" always fails to slice, to see the error state.
 */
const port = Number(process.env.MOCK_BAMBUDDY_PORT ?? 8765);
const noPipelines = process.env.MOCK_BAMBUDDY_NO_PIPELINES === "1";

const now = () => new Date().toISOString();
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const printers = [
  { id: 1, name: "P1S Workshop", serial_number: "MOCKP1S0001", ip_address: "127.0.0.1", is_active: true, model: "P1S", location: "Workshop" },
  { id: 2, name: "X1C Robotics lab", serial_number: "MOCKX1C0002", ip_address: "127.0.0.2", is_active: true, model: "X1C", location: "Robotics lab" },
];

const tray = (id: number, type: string, color: string, name: string) => ({
  id, tray_color: color, tray_type: type, tray_sub_brands: name, tray_id_name: name, tray_info_idx: "GFA00",
  remain: 80, k: null, cali_idx: null, tag_uid: null, tray_uuid: null, nozzle_temp_min: 190, nozzle_temp_max: 230,
  drying_temp: null, drying_time: null, state: 11,
});

const status = (p: (typeof printers)[number]) => ({
  id: p.id, name: p.name, connected: true, state: "IDLE", current_print: null, subtask_name: null, gcode_file: null,
  progress: null, remaining_time: null, layer_num: null, total_layers: null,
  temperatures: { nozzle: 25, bed: 24 }, hms_errors: [],
  ams: [{ id: 0, humidity: 3, temp: 24, is_ams_ht: false, serial_number: "AMS0", sw_ver: "1", dry_time: 0, dry_status: 0, module_type: "ams",
    tray: [tray(0, "PLA", "FFFFFFFF", "PLA Basic"), tray(1, "PLA", "000000FF", "PLA Basic"), tray(2, "PETG", "1393FFFF", "PETG HF"), tray(3, "PLA", "F59E0BFF", "PLA Matte")] }],
  ams_exists: true, vt_tray: [], wifi_signal: -50, sdcard: true,
  nozzles: [{ nozzle_type: "hardened_steel", nozzle_diameter: "0.4" }], awaiting_plate_clear: false,
});

const pipelines = noPipelines
  ? []
  : [
      {
        id: 1, name: "P1S everyday PLA", description: "Good for most club parts.",
        printer_preset: { source: "standard", id: "Bambu Lab P1S 0.4 nozzle" },
        process_preset: { source: "local", id: "11" },
        filament_presets: [{ source: "standard", id: "Bambu PLA Basic @BBL P1S" }],
        bed_type: "Textured PEI Plate", target_kind: "printer_class", target_printer_id: null, target_model_class: "P1S",
        fanout_strategy: "max_parallel", created_by: 1, created_at: now(), updated_at: now(),
      },
      {
        id: 2, name: "X1C strong PETG", description: "Thicker walls for brackets and mounts.",
        printer_preset: { source: "standard", id: "Bambu Lab X1 Carbon 0.4 nozzle" },
        process_preset: { source: "local", id: "12" },
        filament_presets: [{ source: "standard", id: "Bambu PETG HF @BBL X1C" }],
        bed_type: "Engineering Plate", target_kind: "printer_class", target_printer_id: null, target_model_class: "X1C",
        fanout_strategy: "max_parallel", created_by: 1, created_at: now(), updated_at: now(),
      },
      {
        id: 3, name: "P1S extra fine (fails)", description: "Always fails, to try the error state.",
        printer_preset: { source: "standard", id: "Bambu Lab P1S 0.4 nozzle" },
        process_preset: { source: "local", id: "13" },
        filament_presets: [{ source: "standard", id: "Bambu PLA Basic @BBL P1S" }],
        bed_type: null, target_kind: "printer_class", target_printer_id: null, target_model_class: "P1S",
        fanout_strategy: "max_parallel", created_by: 1, created_at: now(), updated_at: now(),
      },
    ];

const presets = {
  local: {
    printer: [],
    process: [
      { id: "11", name: "0.20mm Standard @BBL P1S", source: "local" },
      { id: "12", name: "0.20mm Strength @BBL X1C", source: "local" },
      { id: "13", name: "0.08mm Extra Fine @BBL P1S", source: "local" },
    ],
    filament: [],
  },
  orca_cloud: { printer: [], process: [], filament: [] },
  cloud: { printer: [], process: [], filament: [] },
  standard: { printer: [], process: [], filament: [] },
  cloud_status: "ok",
  orca_cloud_status: "ok",
  stock_aliases: {},
};

let nextId = 100;
const library = new Map<number, { filename: string; bytes: Uint8Array }>();
const sliceJobs = new Map<number, { polls: number; fileId: number; fails: boolean; slicedId?: number }>();
const archives: { id: number; filename: string; print_name: string | null; thumbnail_path: null; status: string; filament_type: string | null; filament_color: string | null; sliced_for_model: string | null; created_at: string }[] = [];
const queue: Record<string, unknown>[] = [];

function authorised(req: Request): boolean {
  return (
    req.headers.get("authorization") === "Bearer mock-token" ||
    !!req.headers.get("x-api-key")
  );
}

Bun.serve({
  port,
  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/$/, "");
    const m = (re: RegExp) => path.match(re);

    if (path === "/api/v1/auth/login" && req.method === "POST") {
      return json({ access_token: "mock-token", token_type: "bearer" });
    }
    if (!authorised(req)) return json({ detail: "Not authenticated" }, 401);

    // ── Slicing ──────────────────────────────────────────────────────────
    if (path === "/api/v1/slicer-pipelines") return json({ pipelines });
    let r = m(/^\/api\/v1\/slicer-pipelines\/(\d+)$/);
    if (r) {
      const p = pipelines.find((x) => x.id === Number(r![1]));
      return p ? json(p) : json({ detail: "Pipeline not found" }, 404);
    }
    if (path === "/api/v1/slicer/presets") return json(presets);
    if (path === "/api/v1/library/files" && req.method === "POST") {
      const form = await req.formData();
      const file = form.get("file") as File;
      const id = nextId++;
      library.set(id, { filename: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
      return json({ id, filename: file.name, file_type: "stl", file_size: file.size, thumbnail_path: null });
    }
    r = m(/^\/api\/v1\/library\/files\/(\d+)\/slice$/);
    if (r && req.method === "POST") {
      const body = (await req.json()) as { process_preset?: { id: string } };
      const fileId = Number(r[1]);
      if (!library.has(fileId)) return json({ detail: "File not found" }, 404);
      // The "extra fine" recipe (process preset 13) always fails.
      const fails = body.process_preset?.id === "13";
      const id = nextId++;
      sliceJobs.set(id, { polls: 0, fileId, fails });
      return json({ job_id: id, status: "pending", status_url: `/api/v1/slice-jobs/${id}` }, 202);
    }
    r = m(/^\/api\/v1\/slice-jobs\/(\d+)$/);
    if (r) {
      const job = sliceJobs.get(Number(r[1]));
      if (!job) return json({ detail: "Slice job not found or expired" }, 404);
      job.polls += 1;
      const base = { job_id: Number(r[1]), kind: "library_file", source_id: job.fileId, created_at: now() };
      if (job.polls < 2) return json({ ...base, status: "pending", progress: null });
      if (job.polls < 5) {
        return json({ ...base, status: "running", progress: { stage: job.polls < 4 ? "Slicing layers" : "Generating G-code", total_percent: job.polls * 22 } });
      }
      if (job.fails) {
        return json({ ...base, status: "failed", error_status: 400, error_detail: "Model is outside the printable area of the selected printer. Scale it down or pick a bigger printer." });
      }
      if (!job.slicedId) {
        job.slicedId = nextId++;
        library.set(job.slicedId, { filename: "sliced.gcode.3mf", bytes: new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3]) });
      }
      return json({ ...base, status: "completed", progress: null, result: { library_file_id: job.slicedId, name: "sliced.gcode.3mf", print_time_seconds: 5460, filament_used_g: 23.47, filament_used_mm: 7800 } });
    }
    r = m(/^\/api\/v1\/library\/files\/(\d+)\/download$/);
    if (r) {
      const f = library.get(Number(r[1]));
      return f ? new Response(f.bytes) : json({ detail: "File not found" }, 404);
    }
    r = m(/^\/api\/v1\/library\/files\/(\d+)$/);
    if (r && req.method === "DELETE") {
      library.delete(Number(r[1]));
      return json({ ok: true });
    }

    // ── Printers ─────────────────────────────────────────────────────────
    if (path === "/api/v1/printers") return json(printers);
    r = m(/^\/api\/v1\/printers\/(\d+)\/status$/);
    if (r) {
      const p = printers.find((x) => x.id === Number(r![1]));
      return p ? json(status(p)) : json({ detail: "Printer not found" }, 404);
    }

    // ── Archives ─────────────────────────────────────────────────────────
    if (path === "/api/v1/archives/upload" && req.method === "POST") {
      const form = await req.formData();
      const file = form.get("file") as File;
      const id = nextId++;
      archives.unshift({ id, filename: file.name, print_name: file.name.replace(/\.gcode\.3mf$/, ""), thumbnail_path: null, status: "completed", filament_type: "PLA", filament_color: "#FFFFFF", sliced_for_model: "P1S", created_at: now() });
      return json({ id });
    }
    if (path === "/api/v1/archives/search") return json([]);
    if (path === "/api/v1/archives") return json(archives);
    r = m(/^\/api\/v1\/archives\/(\d+)\/filament-requirements$/);
    if (r) {
      return json({ filaments: [{ slot_id: 1, type: "PLA", color: "#FFFFFF", tray_info_idx: "GFA00", used_grams: 23.47, used_meters: 7.8, used_in_plate: true }] });
    }
    r = m(/^\/api\/v1\/archives\/(\d+)$/);
    if (r) {
      const a = archives.find((x) => x.id === Number(r![1]));
      return a ? json(a) : json({ detail: "Archive not found" }, 404);
    }

    // ── Queue ────────────────────────────────────────────────────────────
    if (path === "/api/v1/queue" && req.method === "POST") {
      const body = (await req.json()) as Record<string, unknown>;
      const id = nextId++;
      const archive = archives.find((a) => a.id === body.archive_id);
      const item = {
        id, printer_id: body.printer_id ?? null, target_model: body.target_model ?? null, target_location: null,
        required_filament_types: null, filament_overrides: null, waiting_reason: null, archive_id: body.archive_id ?? null,
        library_file_id: null, position: queue.length + 1, scheduled_time: null, require_previous_success: false,
        auto_off_after: false, manual_start: true, filament_short: false, ams_mapping: null, plate_id: null,
        bed_levelling: true, flow_cali: false, vibration_cali: true, layer_inspect: false, timelapse: false, use_ams: true,
        gcode_injection: false, status: "pending", started_at: null, completed_at: null, error_message: null,
        created_at: now(), archive_name: archive?.filename ?? null, archive_thumbnail: null, archive_deleted: false,
        library_file_name: null, library_file_thumbnail: null, printer_name: null, print_time_seconds: 5460,
        filament_used_grams: 23.47, filament_type: "PLA", filament_color: "#FFFFFF", layer_height: 0.2,
        nozzle_diameter: 0.4, sliced_for_model: "P1S", created_by_id: 1, created_by_username: "inventory",
        batch_id: null, batch_name: null, been_jumped: false,
      };
      queue.push(item);
      return json(item);
    }
    if (path === "/api/v1/queue") return json(queue);
    r = m(/^\/api\/v1\/queue\/(\d+)$/);
    if (r) {
      const item = queue.find((q) => q.id === Number(r![1]));
      if (req.method === "DELETE") return json({ ok: true });
      return item ? json(item) : json({ detail: "Not found" }, 404);
    }

    // Everything else the app may ask for: empty but well-formed.
    if (req.method === "GET") return json([]);
    return json({ ok: true });
  },
});

console.log(`Mock Bambuddy listening on http://localhost:${port}`);
export {};
