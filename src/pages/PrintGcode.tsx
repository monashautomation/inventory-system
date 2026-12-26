import { PageHeader } from "@/components/printing/PageHeader";
import { PRINTING_ROUTES } from "@/lib/printingRoutes";
import {
  type FormEvent,
  useState,
  useRef,
  useCallback,
  useEffect,
} from "react";
import { useNavigate } from "react-router-dom";
import { trpc } from "@/client/trpc";
import { parse3mf, type ThreeMfFilamentInfo } from "@/lib/parse-3mf";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@monashautomation/ui/card";

import { Button } from "@monashautomation/ui/button";
import { Label } from "@monashautomation/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@monashautomation/ui/select";
import { toast } from "sonner";
import { Upload, X, File as FileIcon, Loader2 } from "lucide-react";

const readFileAsBase64 = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== "string") {
        reject(new Error("Could not read file content."));
        return;
      }
      const [, base64] = result.split(",");
      resolve(base64 ?? "");
    };
    reader.onerror = () => reject(new Error("File read failed."));
    reader.readAsDataURL(file);
  });

export default function PrintGcode() {
  const navigate = useNavigate();
  const printersQuery = trpc.print.getPrinters.useQuery();
  const jobsQuery = trpc.print.listMyPrintJobs.useQuery();
  const projectsQuery = trpc.print.getProjects.useQuery();

  const uploadAndPrintMutation = trpc.print.uploadAndPrint.useMutation({
    onSuccess: (result) => {
      if (result.s3Warning) {
        toast.warning(
          "Print started, but the file could not be backed up. Reprinting this job will require re-uploading the file.",
        );
      } else {
        toast.success("Print started", {
          description: result.dispatchResponse,
        });
      }
      void handleFileSelected(null);
      void jobsQuery.refetch();
    },
    onError: (error) => toast.error(error.message),
  });

  const reprintMutation = trpc.print.reprintJob.useMutation({
    onSuccess: (result) => {
      toast.success("Reprint started", {
        description: result.dispatchResponse,
      });
      void jobsQuery.refetch();
    },
    onError: (error) => toast.error(error.message),
  });

  const [selectedPrinterIp, setSelectedPrinterIp] = useState("");
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isBambuRef = useRef(false);

  const [filamentInfo, setFilamentInfo] = useState<ThreeMfFilamentInfo | null>(
    null,
  );
  const [amsMapping, setAmsMapping] = useState<number[]>([0]);
  const [useAms, setUseAms] = useState(true);

  const handleFileSelected = useCallback(async (file: File | null) => {
    if (
      file &&
      isBambuRef.current &&
      !file.name.toLowerCase().endsWith(".gcode.3mf")
    ) {
      toast.error("Bambu printers require a .gcode.3mf file.");
      return;
    }

    setSelectedFile(file);
    setFilamentInfo(null);
    setAmsMapping([0]);
    setUseAms(true);

    if (!file?.name.toLowerCase().endsWith(".gcode.3mf")) return;

    try {
      const buffer = await file.arrayBuffer();
      const info = parse3mf(buffer);
      setFilamentInfo(info);

      if (
        info.existingAmsMapping &&
        info.existingAmsMapping.length >= info.filamentCount
      ) {
        setAmsMapping(info.existingAmsMapping.slice(0, info.filamentCount));
      } else {
        setAmsMapping(Array.from({ length: info.filamentCount }, (_, i) => i));
      }

      if (info.existingUseAms !== null) {
        setUseAms(info.existingUseAms);
      }
    } catch {
      // Parsing failed - continue with defaults, user can still print
    }
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      void handleFileSelected(files[0] ?? null);
    }
  }, []);

  const statusQuery = trpc.print.getPrinterStatus.useQuery(
    { printerIpAddress: selectedPrinterIp },
    { enabled: !!selectedPrinterIp, refetchInterval: 10_000 },
  );

  const BLOCKED_PRINTER_STATES = new Set([
    "PRINTING",
    "PAUSED",
    "BUSY",
    "ATTENTION",
    "UNREACHABLE",
  ]);
  const printerBusy =
    !!statusQuery.data &&
    BLOCKED_PRINTER_STATES.has(statusQuery.data.state.toUpperCase());

  const printerOptions = (printersQuery.data ?? [])
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name));
  const selectedPrinter =
    printerOptions.find((printer) => printer.ipAddress === selectedPrinterIp) ??
    null;
  const isBambu = selectedPrinter?.type === "BAMBU";
  isBambuRef.current = isBambu;

  useEffect(() => {
    if (isBambu) {
      void navigate(`${PRINTING_ROUTES.queue}?open=upload`);
    }
  }, [isBambu, navigate]);

  // AMS tray data from live printer status (excludes external spool tray 254)
  const amsTrays = (statusQuery.data?.amsTrays ?? []).filter(
    (t) => t.trayId !== 254 && !t.isEmpty,
  );
  const hasLiveAmsData = amsTrays.length > 0;

  /** Build a human-readable label for an AMS tray slot. */
  const getTrayLabel = (trayId: number): string => {
    const tray = amsTrays.find((t) => t.trayId === trayId);
    if (tray) {
      const name = tray.traySubBrands || tray.trayType;
      if (name) return name;
    }
    // Fallback to generic label
    const unit = Math.floor(trayId / 4);
    const slot = (trayId % 4) + 1;
    return unit === 0 ? `AMS Tray ${slot}` : `AMS ${unit + 1} Tray ${slot}`;
  };

  /** Parse tray_color (RRGGBBAA) to CSS hex color. */
  const trayColorToHex = (color: string): string | null => {
    if (!color || color.length < 6 || color === "00000000") return null;
    return `#${color.slice(0, 6)}`;
  };

  const selectedProject = (projectsQuery.data ?? []).find(
    (p) => p.id === selectedProjectId,
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedFile || !selectedPrinterIp) {
      toast.error("Select a printer and a file.");
      return;
    }
    if (!selectedProjectId) {
      toast.error("Select a project before printing.");
      return;
    }
    const fileContentBase64 = await readFileAsBase64(selectedFile);
    await uploadAndPrintMutation.mutateAsync({
      printerIpAddress: selectedPrinterIp,
      fileName: selectedFile.name,
      fileContentBase64,
      notionProjectId:
        selectedProjectId && selectedProjectId !== "__personal__"
          ? selectedProjectId
          : null,
      notionProjectName: selectedProject?.name ?? null,
      personalUse: selectedProjectId === "__personal__",
      ...(isBambu && { useAms, amsMapping }),
    });
  };

  return (
    <div className="p-6 space-y-6">
      <PageHeader
        title="Send G-code"
        description="For Prusa printers: choose a printer and a G-code file sliced on your computer, then print. Bambu prints go through the Queue, where you can also slice STL and 3MF models."
      />

      <Card>
        <CardHeader>
          <CardTitle>Upload and Print</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label>Printer</Label>
              <Select
                value={selectedPrinterIp}
                onValueChange={setSelectedPrinterIp}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select a printer" />
                </SelectTrigger>
                <SelectContent>
                  {printerOptions.map((printer) => (
                    <SelectItem value={printer.ipAddress} key={printer.id}>
                      {printer.name} ({printer.type}) - {printer.ipAddress}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {printerOptions.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No printers available. Add printers via the Printer Management
                  page.
                </p>
              ) : null}
              {selectedPrinter && statusQuery.data ? (
                <div
                  className={`rounded-md border px-3 py-2 text-sm ${
                    {
                      PRINTING:
                        "border-yellow-500/50 bg-yellow-500/10 text-yellow-700 dark:text-yellow-400",
                      PAUSED:
                        "border-yellow-500/50 bg-yellow-500/10 text-yellow-700 dark:text-yellow-400",
                      BUSY: "border-yellow-500/50 bg-yellow-500/10 text-yellow-700 dark:text-yellow-400",
                      ATTENTION:
                        "border-red-500/50 bg-red-500/10 text-red-700 dark:text-red-400",
                      UNREACHABLE:
                        "border-red-500/50 bg-red-500/10 text-red-700 dark:text-red-400",
                      IDLE: "border-green-500/50 bg-green-500/10 text-green-700 dark:text-green-400",
                      READY:
                        "border-green-500/50 bg-green-500/10 text-green-700 dark:text-green-400",
                      FINISHED:
                        "border-green-500/50 bg-green-500/10 text-green-700 dark:text-green-400",
                    }[statusQuery.data.state] ??
                    "border-muted bg-muted/50 text-muted-foreground"
                  }`}
                >
                  <span className="font-medium">Status:</span>{" "}
                  {statusQuery.data.stateMessage}
                </div>
              ) : null}
              {selectedPrinter && statusQuery.isLoading ? (
                <p className="text-sm text-muted-foreground">
                  Checking printer status…
                </p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label>Project</Label>
              <Select
                value={selectedProjectId}
                onValueChange={setSelectedProjectId}
                disabled={projectsQuery.isLoading}
              >
                <SelectTrigger>
                  <SelectValue
                    placeholder={
                      projectsQuery.isLoading
                        ? "Loading projects…"
                        : "Select a project"
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__personal__">
                    Personal / No project
                  </SelectItem>
                  {(projectsQuery.data ?? []).map((project) => (
                    <SelectItem value={project.id} key={project.id}>
                      {project.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {projectsQuery.isError ? (
                <p className="text-sm text-destructive">
                  Could not load projects. Check your connection.
                </p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label>{isBambu ? "G-code 3MF file" : "G-code file"}</Label>
              <div
                className={`relative flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-8 text-center transition-colors
                  ${
                    !selectedPrinterIp || !selectedProjectId
                      ? "border-muted-foreground/15 bg-muted/30 opacity-60 cursor-not-allowed"
                      : isDragging
                        ? "border-primary bg-primary/5 cursor-pointer"
                        : "border-muted-foreground/25 bg-muted/50 hover:bg-muted cursor-pointer"
                  }
                `}
                onDragOver={
                  selectedPrinterIp && selectedProjectId
                    ? handleDragOver
                    : undefined
                }
                onDragLeave={
                  selectedPrinterIp && selectedProjectId
                    ? handleDragLeave
                    : undefined
                }
                onDrop={
                  selectedPrinterIp && selectedProjectId
                    ? handleDrop
                    : undefined
                }
                onClick={() =>
                  selectedPrinterIp &&
                  selectedProjectId &&
                  fileInputRef.current?.click()
                }
              >
                <input
                  type="file"
                  ref={fileInputRef}
                  className="hidden"
                  disabled={!selectedPrinterIp || !selectedProjectId}
                  accept={
                    isBambu
                      ? ".3mf,application/octet-stream"
                      : ".gcode,.gc,.gco,.bgcode,text/plain"
                  }
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      void handleFileSelected(file);
                    }
                  }}
                />

                {selectedFile ? (
                  <div className="flex flex-col items-center gap-3 relative w-full max-w-sm mx-auto p-4 rounded-md border border-border/50 bg-background/50 shadow-sm transition-all hover:shadow-md">
                    <div className="flex items-center gap-3 w-full">
                      <div className="rounded-md bg-primary/10 p-2.5">
                        <FileIcon className="h-5 w-5 text-primary" />
                      </div>
                      <div className="flex flex-col items-start flex-1 overflow-hidden text-left">
                        <div
                          className="text-sm font-medium truncate w-full"
                          title={selectedFile.name}
                        >
                          {selectedFile.name}
                        </div>
                        <div className="text-xs text-muted-foreground mt-0.5">
                          {(selectedFile.size / 1024 / 1024).toFixed(2)} MB
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive flex-shrink-0"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleFileSelected(null);
                          if (fileInputRef.current) {
                            fileInputRef.current.value = "";
                          }
                        }}
                      >
                        <X className="h-4 w-4" />
                        <span className="sr-only">Remove file</span>
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-4">
                    <div className="rounded-full bg-background p-4 shadow-sm border border-border/50">
                      <Upload className="h-6 w-6 text-muted-foreground" />
                    </div>
                    <div className="space-y-1">
                      {!selectedPrinterIp || !selectedProjectId ? (
                        <div className="text-sm text-muted-foreground">
                          {!selectedPrinterIp
                            ? "Select a printer first"
                            : "Select a project first"}
                        </div>
                      ) : (
                        <>
                          <div className="text-sm font-medium">
                            Drag and drop your file here, or{" "}
                            <span className="text-primary hover:underline">
                              click to browse
                            </span>
                          </div>
                          <div className="text-xs text-muted-foreground">
                            Supports{" "}
                            {isBambu
                              ? ".gcode.3mf"
                              : ".gcode, .gc, .gco, .bgcode"}
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
            {isBambu &&
              selectedFile &&
              filamentInfo &&
              filamentInfo.filamentCount > 0 && (
                <div className="space-y-3 rounded-lg border border-border/50 bg-muted/30 p-4">
                  <div className="flex items-center justify-between">
                    <Label className="text-sm font-medium">
                      AMS Filament Mapping
                    </Label>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={useAms}
                        onChange={(e) => setUseAms(e.target.checked)}
                        className="rounded border-input"
                      />
                      Use AMS
                    </label>
                  </div>
                  {!useAms && (
                    <p className="text-xs text-muted-foreground">
                      AMS disabled - printer will use the external spool.
                    </p>
                  )}
                  {useAms && (
                    <div className="space-y-2">
                      <p className="text-xs text-muted-foreground">
                        {filamentInfo.filamentCount === 1
                          ? "This print uses 1 filament. Select which AMS tray to use."
                          : `This print uses ${filamentInfo.filamentCount} filaments. Map each to an AMS tray.`}
                      </p>
                      <div className="grid gap-2">
                        {Array.from(
                          { length: filamentInfo.filamentCount },
                          (_, i) => (
                            <div key={i} className="flex items-center gap-3">
                              <span className="text-sm text-muted-foreground w-24 shrink-0">
                                Filament {i + 1}
                              </span>
                              <Select
                                value={String(amsMapping[i] ?? i)}
                                onValueChange={(val) => {
                                  setAmsMapping((prev) => {
                                    const next = [...prev];
                                    next[i] = parseInt(val, 10);
                                    return next;
                                  });
                                }}
                              >
                                <SelectTrigger className="w-full">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {hasLiveAmsData ? (
                                    amsTrays.map((tray) => {
                                      const color = trayColorToHex(
                                        tray.trayColor,
                                      );
                                      return (
                                        <SelectItem
                                          key={tray.trayId}
                                          value={String(tray.trayId)}
                                        >
                                          <span className="flex items-center gap-2">
                                            {color && (
                                              <span
                                                className="inline-block h-3 w-3 rounded-full border border-border/50 shrink-0"
                                                style={{
                                                  backgroundColor: color,
                                                }}
                                              />
                                            )}
                                            {getTrayLabel(tray.trayId)}
                                          </span>
                                        </SelectItem>
                                      );
                                    })
                                  ) : (
                                    <>
                                      <SelectItem value="0">
                                        AMS Tray 1
                                      </SelectItem>
                                      <SelectItem value="1">
                                        AMS Tray 2
                                      </SelectItem>
                                      <SelectItem value="2">
                                        AMS Tray 3
                                      </SelectItem>
                                      <SelectItem value="3">
                                        AMS Tray 4
                                      </SelectItem>
                                      <SelectItem value="4">
                                        AMS 2 Tray 1
                                      </SelectItem>
                                      <SelectItem value="5">
                                        AMS 2 Tray 2
                                      </SelectItem>
                                      <SelectItem value="6">
                                        AMS 2 Tray 3
                                      </SelectItem>
                                      <SelectItem value="7">
                                        AMS 2 Tray 4
                                      </SelectItem>
                                    </>
                                  )}
                                </SelectContent>
                              </Select>
                            </div>
                          ),
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            <div className="space-y-2">
              <Button
                type="submit"
                disabled={
                  uploadAndPrintMutation.isPending ||
                  printersQuery.isLoading ||
                  printerOptions.length === 0 ||
                  !selectedFile ||
                  !selectedPrinterIp ||
                  !selectedProjectId ||
                  (!!selectedPrinterIp && statusQuery.isLoading) ||
                  printerBusy
                }
              >
                {uploadAndPrintMutation.isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Sending to printer...
                  </>
                ) : statusQuery.isLoading && selectedPrinterIp ? (
                  "Checking printer..."
                ) : printerBusy ? (
                  "Printer busy"
                ) : (
                  "Upload and Print"
                )}
              </Button>
              {uploadAndPrintMutation.isPending && (
                <p className="text-xs text-muted-foreground">
                  Uploading file and starting print - this can take up to 60
                  seconds.
                </p>
              )}
            </div>
          </form>

          {jobsQuery.data && jobsQuery.data.length > 0 ? (
            <div className="mt-6 space-y-2 border-t pt-4">
              <Label>Recent print jobs</Label>
              <div className="space-y-2">
                {jobsQuery.data.slice(0, 5).map((job) => (
                  <div
                    key={job.id}
                    className="flex items-center gap-3 rounded-md border p-3 text-sm"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="font-medium truncate">
                        {job.originalFilename}
                      </div>
                      <div className="text-muted-foreground">
                        {job.printer.name} ({job.printer.type}) &bull;{" "}
                        {job.status}
                        {job.notionProjectName
                          ? ` · ${job.notionProjectName}`
                          : ""}
                      </div>
                      {job.status === "DISPATCH_FAILED" &&
                        job.dispatchError && (
                          <div
                            className="text-xs text-destructive mt-1 truncate"
                            title={job.dispatchError}
                          >
                            {job.dispatchError}
                          </div>
                        )}
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={
                          !selectedPrinterIp ||
                          printerBusy ||
                          (!!selectedPrinterIp && statusQuery.isLoading) ||
                          reprintMutation.isPending
                        }
                        onClick={() =>
                          reprintMutation.mutate({
                            printJobId: job.id,
                            printerIpAddress: selectedPrinterIp,
                          })
                        }
                      >
                        {reprintMutation.isPending &&
                        reprintMutation.variables?.printJobId === job.id ? (
                          <>
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            Reprinting...
                          </>
                        ) : (
                          "Reprint"
                        )}
                      </Button>
                      {reprintMutation.isPending &&
                        reprintMutation.variables?.printJobId === job.id && (
                          <p className="text-xs text-muted-foreground">
                            This can take up to 60 seconds.
                          </p>
                        )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
