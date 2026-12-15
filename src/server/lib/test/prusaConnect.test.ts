import { describe, it, vi, expect, afterEach, beforeEach } from "vitest";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

import {
  clearPrusaConnectCache,
  deviceToStatus,
  getPrusaPrinterStatus,
  PrusaConnectError,
  resolvePrusaConnectDeviceId,
  sendPrusaJobCommand,
  sendPrusaPrint,
} from "@/server/lib/prusaConnect";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const DEVICES = {
  items: [
    { id: "dev-1", name: "MK4 Left", serial: "SN-AAA" },
    { id: "dev-2", name: "Core One", serial: "SN-BBB" },
  ],
};

const printer = { name: "MK4 Left", serialNumber: "sn-aaa" };

beforeEach(() => {
  process.env.PRUSA_CONNECT_URL = "http://prusa-connect.test:8080/";
  process.env.PRUSA_CONNECT_TOKEN = "test-token";
  delete process.env.PRUSA_CONNECT_STORAGE;
  clearPrusaConnectCache();
  fetchMock.mockReset();
});

afterEach(() => {
  delete process.env.PRUSA_CONNECT_URL;
  delete process.env.PRUSA_CONNECT_TOKEN;
});

describe("resolvePrusaConnectDeviceId", () => {
  it("matches by serial number, ignoring case, and sends the bearer token", async () => {
    fetchMock.mockResolvedValueOnce(json(DEVICES));
    await expect(resolvePrusaConnectDeviceId(printer)).resolves.toBe("dev-1");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://prusa-connect.test:8080/api/v1/devices?limit=500");
    expect(init.headers.Authorization).toBe("Bearer test-token");
  });

  it("falls back to the device name when no serial is set", async () => {
    fetchMock.mockResolvedValueOnce(json(DEVICES));
    await expect(
      resolvePrusaConnectDeviceId({ name: "core one", serialNumber: null }),
    ).resolves.toBe("dev-2");
  });

  it("returns null when nothing matches, and caches the device list", async () => {
    fetchMock.mockResolvedValueOnce(json(DEVICES));
    await expect(
      resolvePrusaConnectDeviceId({ name: "Nope", serialNumber: "SN-ZZZ" }),
    ).resolves.toBeNull();
    await resolvePrusaConnectDeviceId(printer);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("fails clearly when not configured", async () => {
    delete process.env.PRUSA_CONNECT_TOKEN;
    await expect(resolvePrusaConnectDeviceId(printer)).rejects.toBeInstanceOf(
      PrusaConnectError,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("deviceToStatus", () => {
  it("reads temperatures, progress and the running job", () => {
    const status = deviceToStatus({
      id: "dev-1",
      connected: true,
      state: {
        "/state": "PRINTING",
        "/temperature/bed": 59.9,
        "/temperature/bed_target": 60,
        "/tools/0/nozzle_temp": 214.8,
        "/tools/0/nozzle_target_temp": 215,
        "/job/time_printing": 1284,
        "/tools/0/material_package_instance/package/material/abbreviation":
          "PLA",
      },
      job: {
        running: true,
        display_name: "Benchy",
        path: "/usb/benchy.bgcode",
        progress: 37,
        time_remaining_ms: 2_160_000,
      },
    });
    expect(status).toEqual({
      state: "PRINTING",
      connected: true,
      nozzleTemp: 214.8,
      targetNozzleTemp: 215,
      bedTemp: 59.9,
      targetBedTemp: 60,
      progress: 37,
      timeRemaining: 2160,
      timePrinting: 1284,
      fileName: "Benchy",
      filamentType: "PLA",
    });
  });

  it("reports a disconnected printer as unreachable and ignores a finished job", () => {
    const status = deviceToStatus({
      id: "dev-1",
      connected: false,
      state: { "/state": "IDLE" },
      job: { running: false, display_name: "old.bgcode", progress: 100 },
    });
    expect(status.state).toBe("UNREACHABLE");
    expect(status.connected).toBe(false);
    expect(status.fileName).toBeNull();
    expect(status.progress).toBeNull();
  });
});

describe("getPrusaPrinterStatus", () => {
  it("throws a 404 PrusaConnectError when the printer has no device", async () => {
    fetchMock.mockResolvedValueOnce(json({ items: [] }));
    await expect(getPrusaPrinterStatus(printer)).rejects.toMatchObject({
      name: "PrusaConnectError",
      status: 404,
    });
  });
});

describe("sendPrusaJobCommand", () => {
  it("sends the core verb to the device", async () => {
    fetchMock
      .mockResolvedValueOnce(json(DEVICES))
      .mockResolvedValueOnce(json({ ok: true, command_id: "c1" }));
    await sendPrusaJobCommand(printer, "pause_print");
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe(
      "http://prusa-connect.test:8080/api/v1/devices/dev-1/commands",
    );
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({
      verb: "core.command.pause_print",
      args: {},
    });
  });

  it("surfaces the printer's refusal", async () => {
    fetchMock
      .mockResolvedValueOnce(json(DEVICES))
      .mockResolvedValueOnce(json({ ok: false, machine_reason: "No job" }));
    await expect(sendPrusaJobCommand(printer, "stop_print")).rejects.toThrow(
      "No job",
    );
  });

  it("turns an HTTP error into a PrusaConnectError with the status", async () => {
    fetchMock
      .mockResolvedValueOnce(json(DEVICES))
      .mockResolvedValueOnce(json({ title: "Forbidden" }, 403));
    await expect(
      sendPrusaJobCommand(printer, "resume_print"),
    ).rejects.toMatchObject({ status: 403 });
  });
});

describe("sendPrusaPrint", () => {
  it("uploads a temporary copy, then prints it on the printer's USB", async () => {
    fetchMock
      .mockResolvedValueOnce(json(DEVICES))
      .mockResolvedValueOnce(
        json({ path: ".tmp/abc/part.bgcode", temporary: true }),
      )
      .mockResolvedValueOnce(
        json({ path: "usb/part.bgcode", command: { ok: true } }),
      );
    const path = await sendPrusaPrint({
      printer,
      fileName: "../part.bgcode",
      fileBuffer: Buffer.from("G28"),
      mode: "upload_and_start",
    });
    expect(path).toBe("usb/part.bgcode");

    const [uploadUrl, uploadInit] = fetchMock.mock.calls[1];
    expect(uploadUrl).toBe(
      "http://prusa-connect.test:8080/api/v1/storages/local/content?path=inventory%2F_part.bgcode&temporary=true",
    );
    expect(uploadInit.method).toBe("PUT");

    const [printUrl, printInit] = fetchMock.mock.calls[2];
    expect(printUrl).toBe(
      "http://prusa-connect.test:8080/api/v1/devices/dev-1/print",
    );
    expect(JSON.parse(printInit.body)).toEqual({
      storage: "local",
      source: ".tmp/abc/part.bgcode",
      path: "usb/_part.bgcode",
      replace: true,
    });
  });

  it("only sends the file for upload_only", async () => {
    fetchMock
      .mockResolvedValueOnce(json(DEVICES))
      .mockResolvedValueOnce(json({ path: "tmp/part.gcode" }))
      .mockResolvedValueOnce(json({ path: "usb/part.gcode" }));
    await sendPrusaPrint({
      printer,
      fileName: "part.gcode",
      fileBuffer: Buffer.from("G28"),
      mode: "upload_only",
    });
    expect(fetchMock.mock.calls[2][0]).toBe(
      "http://prusa-connect.test:8080/api/v1/devices/dev-1/files",
    );
  });

  it("start_only prints the file already on the printer", async () => {
    fetchMock
      .mockResolvedValueOnce(json(DEVICES))
      .mockResolvedValueOnce(json({ command: { ok: true } }));
    await sendPrusaPrint({
      printer,
      fileName: "part.gcode",
      mode: "start_only",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
      path: "usb/part.gcode",
    });
  });
});
