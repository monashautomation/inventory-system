import { z } from "zod";

// Prusa printers are reached through Prusa Connect (the club's self-hosted
// Prusa Connect Local), not through each printer's PrusaLink. Prusa Connect
// holds the connection to every printer; Inventory calls its REST API with one
// API credential (scope "operate").
//
// A Prusa printer in Inventory is matched to its Prusa Connect device by serial
// number (Printer.serialNumber), falling back to the device name when no serial
// is set.

const REQUEST_TIMEOUT_MS = 8_000;
const UPLOAD_TIMEOUT_MS = 5 * 60_000;
const DEVICE_LIST_TTL_MS = 60_000;

// Where uploads wait on the Prusa Connect server before they are sent to a
// printer (a storage declared in Prusa Connect's resources).
const DEFAULT_SERVER_STORAGE = "local";
// The printer's own storage files are sent to and printed from.
const PRINTER_STORAGE = "usb";

const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const str = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim() : null;

export class PrusaConnectError extends Error {
  readonly status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "PrusaConnectError";
    this.status = status;
  }
}

function config() {
  const url = process.env.PRUSA_CONNECT_URL?.replace(/\/$/, "");
  const token = process.env.PRUSA_CONNECT_TOKEN;
  if (!url || !token) {
    throw new PrusaConnectError(
      "PRUSA_CONNECT_URL and PRUSA_CONNECT_TOKEN must be set in environment.",
    );
  }
  return {
    url,
    token,
    storage: str(process.env.PRUSA_CONNECT_STORAGE) ?? DEFAULT_SERVER_STORAGE,
  };
}

async function request(
  path: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<Response> {
  const { url, token } = config();
  const { timeoutMs = REQUEST_TIMEOUT_MS, headers, ...rest } = init;
  const res = await fetch(`${url}${path}`, {
    ...rest,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...headers,
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const body = (await res.text().catch(() => "")).slice(0, 300);
    throw new PrusaConnectError(
      `Prusa Connect ${init.method ?? "GET"} ${path.split("?")[0]} failed (HTTP ${res.status})${body ? `: ${body}` : ""}`,
      res.status,
    );
  }
  return res;
}

async function requestJson<T extends z.ZodTypeAny>(
  path: string,
  schema: T,
  init?: RequestInit & { timeoutMs?: number },
): Promise<z.infer<T>> {
  const res = await request(path, init);
  const parsed = schema.safeParse(await res.json());
  if (!parsed.success) {
    throw new PrusaConnectError(
      `Prusa Connect returned an unexpected response for ${path.split("?")[0]}.`,
    );
  }
  return parsed.data;
}

// ─── Schemas (only the fields Inventory reads) ───────────────────────────────

const deviceJobSchema = z.object({
  id: z.string().optional(),
  display_name: z.string().optional(),
  path: z.string().optional(),
  progress: z.number().optional(),
  running: z.boolean().optional(),
  state: z.string().optional(),
  time_remaining_ms: z.number().optional(),
});

const deviceSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  serial: z.string().optional(),
  connected: z.boolean().optional(),
  state: z.record(z.string(), z.unknown()).nullish(),
  job: deviceJobSchema.nullish(),
});

const devicePageSchema = z.object({
  items: z.array(deviceSchema).nullish(),
});

const deviceJobsSchema = z.object({
  current: z.object({ started: z.string().optional() }).passthrough().nullish(),
});

const savedObjectSchema = z.object({ path: z.string() });

const commandResultSchema = z.object({
  ok: z.boolean().optional(),
  answer: z.string().optional(),
  fault_code: z.string().optional(),
  machine_reason: z.string().optional(),
});

const printResultSchema = z.object({
  path: z.string().optional(),
  command: commandResultSchema.nullish(),
});

/** The printer's reason for refusing a command, or the fallback. */
const refusal = (r: z.infer<typeof commandResultSchema>, fallback: string) =>
  str(r.machine_reason) ?? str(r.answer) ?? str(r.fault_code) ?? fallback;

export type PrusaConnectDevice = z.infer<typeof deviceSchema>;

// ─── Device lookup ───────────────────────────────────────────────────────────

let deviceListCache: { at: number; devices: PrusaConnectDevice[] } | null =
  null;

async function listDevices(): Promise<PrusaConnectDevice[]> {
  if (deviceListCache && Date.now() - deviceListCache.at < DEVICE_LIST_TTL_MS) {
    return deviceListCache.devices;
  }
  const page = await requestJson("/api/v1/devices?limit=500", devicePageSchema);
  const devices = page.items ?? [];
  deviceListCache = { at: Date.now(), devices };
  return devices;
}

/** Test seam: forget the cached device list. */
export function clearPrusaConnectCache() {
  deviceListCache = null;
}

const norm = (s: string | null | undefined) => s?.trim().toLowerCase() ?? "";

/** The Prusa Connect device id for an Inventory printer, or null if none matches. */
export async function resolvePrusaConnectDeviceId(printer: {
  name: string;
  serialNumber: string | null;
}): Promise<string | null> {
  const devices = await listDevices();
  const serial = norm(printer.serialNumber);
  if (serial) {
    const bySerial = devices.find((d) => norm(d.serial) === serial);
    if (bySerial) return bySerial.id;
  }
  const name = norm(printer.name);
  const byName = devices.filter((d) => norm(d.name) === name);
  return byName.length === 1 ? byName[0].id : null;
}

async function requireDeviceId(printer: {
  name: string;
  serialNumber: string | null;
}): Promise<string> {
  const id = await resolvePrusaConnectDeviceId(printer);
  if (!id) {
    throw new PrusaConnectError(
      `No Prusa Connect device matches printer "${printer.name}". Set the printer's serial number to the one Prusa Connect shows.`,
      404,
    );
  }
  return id;
}

// ─── Status ──────────────────────────────────────────────────────────────────

export interface PrusaPrinterStatus {
  /** The machine's state in PrusaLink's words (IDLE, PRINTING, PAUSED…), or UNREACHABLE. */
  state: string;
  connected: boolean;
  nozzleTemp: number | null;
  targetNozzleTemp: number | null;
  bedTemp: number | null;
  targetBedTemp: number | null;
  progress: number | null;
  /** Seconds. */
  timeRemaining: number | null;
  /** Seconds. */
  timePrinting: number | null;
  fileName: string | null;
  filamentType: string | null;
}

/** Map a Prusa Connect device record to Inventory's printer status. Exported for tests. */
export function deviceToStatus(device: PrusaConnectDevice): PrusaPrinterStatus {
  const s = device.state ?? {};
  const job = device.job?.running ? device.job : null;
  const connected = device.connected !== false;
  const machineState = str(s["/state"])?.toUpperCase() ?? "UNKNOWN";
  const remainingMs = job?.time_remaining_ms ?? null;
  return {
    state: connected ? machineState : "UNREACHABLE",
    connected,
    nozzleTemp: num(s["/tools/0/nozzle_temp"]),
    targetNozzleTemp: num(s["/tools/0/nozzle_target_temp"]),
    bedTemp: num(s["/temperature/bed"]),
    targetBedTemp: num(s["/temperature/bed_target"]),
    progress: job?.progress ?? num(s["/job/progress"]),
    timeRemaining:
      remainingMs != null
        ? Math.round(remainingMs / 1000)
        : num(s["/job/time_remaining"]),
    timePrinting: num(s["/job/time_printing"]),
    fileName: str(job?.display_name) ?? str(job?.path?.split("/").pop()),
    filamentType: str(
      s["/tools/0/material_package_instance/package/material/abbreviation"],
    ),
  };
}

export async function getPrusaPrinterStatus(printer: {
  name: string;
  serialNumber: string | null;
}): Promise<PrusaPrinterStatus> {
  const id = await requireDeviceId(printer);
  const device = await requestJson(
    `/api/v1/devices/${encodeURIComponent(id)}`,
    deviceSchema,
  );
  return deviceToStatus(device);
}

/** When the current print started (ISO string), if one is running. */
export async function getPrusaCurrentJobStart(printer: {
  name: string;
  serialNumber: string | null;
}): Promise<string | null> {
  const id = await requireDeviceId(printer);
  const jobs = await requestJson(
    `/api/v1/devices/${encodeURIComponent(id)}/jobs`,
    deviceJobsSchema,
  );
  return jobs.current?.started ?? null;
}

// ─── Commands ────────────────────────────────────────────────────────────────

export type PrusaJobVerb = "pause_print" | "resume_print" | "stop_print";

export async function sendPrusaJobCommand(
  printer: { name: string; serialNumber: string | null },
  verb: PrusaJobVerb,
): Promise<void> {
  const id = await requireDeviceId(printer);
  const result = await requestJson(
    `/api/v1/devices/${encodeURIComponent(id)}/commands`,
    commandResultSchema,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ verb: `core.command.${verb}`, args: {} }),
    },
  );
  if (result.ok === false) {
    throw new PrusaConnectError(
      refusal(result, "The printer refused the command."),
    );
  }
}

// ─── Upload and print ────────────────────────────────────────────────────────

const safeFileName = (name: string) =>
  name.replace(/[/\\]/g, "_").replace(/^\.+/, "").trim() || "print.gcode";

/**
 * Send a file to a Prusa printer through Prusa Connect, and start it unless
 * mode is "upload_only". "start_only" prints a file the printer already holds.
 * Returns the path of the file on the printer.
 */
export async function sendPrusaPrint(params: {
  printer: { name: string; serialNumber: string | null };
  fileName: string;
  fileBuffer?: Buffer;
  mode: "upload_only" | "start_only" | "upload_and_start";
}): Promise<string> {
  const { printer, mode } = params;
  const id = await requireDeviceId(printer);
  const fileName = safeFileName(params.fileName);
  const printerPath = `${PRINTER_STORAGE}/${fileName}`;
  const devicePath = `/api/v1/devices/${encodeURIComponent(id)}`;

  if (mode === "start_only") {
    const result = await requestJson(`${devicePath}/print`, printResultSchema, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: printerPath }),
    });
    if (result.command?.ok === false) {
      throw new PrusaConnectError(
        refusal(result.command, "The printer refused to start the print."),
      );
    }
    return result.path ?? printerPath;
  }

  if (!params.fileBuffer) {
    throw new PrusaConnectError("No file content provided for printer upload.");
  }

  // 1. Put the file on the Prusa Connect server as a temporary copy.
  const { storage } = config();
  const saved = await requestJson(
    `/api/v1/storages/${encodeURIComponent(storage)}/content?path=${encodeURIComponent(`inventory/${fileName}`)}&temporary=true`,
    savedObjectSchema,
    {
      method: "PUT",
      headers: { "Content-Type": "application/octet-stream" },
      body: new Uint8Array(params.fileBuffer),
      timeoutMs: UPLOAD_TIMEOUT_MS,
    },
  );

  // 2. Send it to the printer, and start it.
  const body = JSON.stringify({
    storage,
    source: saved.path,
    path: printerPath,
    replace: true,
  });
  const result = await requestJson(
    `${devicePath}/${mode === "upload_only" ? "files" : "print"}`,
    printResultSchema,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      timeoutMs: UPLOAD_TIMEOUT_MS,
    },
  );
  if (result.command?.ok === false) {
    throw new PrusaConnectError(
      refusal(result.command, "The printer refused to start the print."),
    );
  }
  return result.path ?? printerPath;
}
