import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Layers,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@monashautomation/ui/button";
import { ChoiceCard } from "@monashautomation/ui/choice-card";
import { Skeleton } from "@monashautomation/ui/skeleton";
import { Badge } from "@monashautomation/ui/badge";
import { formatPrintTime } from "@/lib/format";

/** A recipe as the server describes it (a Bambuddy slicer pipeline, in plain words). */
export interface SliceRecipe {
  id: number;
  name: string;
  description: string | null;
  printer: string;
  filament: string;
  quality: string;
  bed: string | null;
  modelClass: string | null;
}

interface SliceJobView {
  id: string;
  status: "uploading" | "slicing" | "finishing" | "done" | "failed";
  sourceName: string;
  recipe: string;
  progress: number | null;
  stage: string | null;
  error: string | null;
  printTimeSeconds: number | null;
  filamentGrams: number | null;
  archiveId: number | null;
}

export interface SlicedResult {
  archiveId: number;
  modelClass: string | null;
  recipe: string;
}

const MAX_MODEL_MB = 200;
const POLL_MS = 1500;
const POLL_TIMEOUT_MS = 15 * 60 * 1000;

function isModelFile(name: string) {
  const lower = name.toLowerCase();
  return (
    !lower.endsWith(".gcode.3mf") &&
    (lower.endsWith(".stl") || lower.endsWith(".3mf"))
  );
}

async function readMessage(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  try {
    const parsed = JSON.parse(text) as { message?: string };
    if (parsed.message) return parsed.message;
  } catch {
    // not JSON
  }
  return `Something went wrong (HTTP ${res.status}). Try again.`;
}

type Phase =
  | { kind: "choose" }
  | { kind: "uploading"; percent: number }
  | { kind: "slicing"; job: SliceJobView }
  | { kind: "done"; job: SliceJobView }
  | { kind: "failed"; message: string };

/**
 * Slice an STL or 3MF in Bambuddy with a recipe, then hand the sliced file to the
 * normal queue. Bambu printers only.
 */
export function SliceModelPanel({
  projectName,
  personalUse,
  onSliced,
  onReset,
}: {
  projectName: string;
  personalUse: boolean;
  onSliced: (result: SlicedResult) => void;
  onReset: () => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [recipes, setRecipes] = useState<SliceRecipe[] | null>(null);
  const [adminUrl, setAdminUrl] = useState<string | null>(null);
  const [recipesError, setRecipesError] = useState<string | null>(null);
  const [recipeId, setRecipeId] = useState<number | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "choose" });
  const cancelled = useRef(false);
  const statusRef = useRef<HTMLDivElement>(null);

  // Keep the progress, the error or the result in view inside the dialog.
  useEffect(() => {
    if (phase.kind !== "choose") {
      statusRef.current?.scrollIntoView?.({
        block: "nearest",
        behavior: "smooth",
      });
    }
  }, [phase.kind]);

  const loadRecipes = useCallback(async () => {
    setRecipesError(null);
    setRecipes(null);
    try {
      const res = await fetch("/api/print-queue/slice-recipes");
      if (!res.ok) throw new Error(await readMessage(res));
      const data = (await res.json()) as {
        recipes: SliceRecipe[];
        adminUrl: string | null;
      };
      setRecipes(data.recipes);
      setAdminUrl(data.adminUrl);
      if (data.recipes.length === 1) setRecipeId(data.recipes[0].id);
    } catch (err) {
      setRecipesError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    cancelled.current = false;
    void loadRecipes();
    return () => {
      cancelled.current = true;
    };
  }, [loadRecipes]);

  const pick = (f: File | null) => {
    setFileError(null);
    if (!f) return setFile(null);
    if (!isModelFile(f.name)) {
      setFileError(
        f.name.toLowerCase().endsWith(".gcode.3mf")
          ? 'That file is already sliced. Use "Upload .gcode.3mf" instead.'
          : "Choose an STL or 3MF model.",
      );
      return;
    }
    if (f.size > MAX_MODEL_MB * 1024 * 1024) {
      setFileError(`That model is over ${MAX_MODEL_MB} MB.`);
      return;
    }
    setFile(f);
  };

  const reset = (keepFile: boolean) => {
    setPhase({ kind: "choose" });
    if (!keepFile) {
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
    onReset();
  };

  async function slice() {
    if (!file || recipeId == null) return;
    setPhase({ kind: "uploading", percent: 0 });
    try {
      const id = await new Promise<string>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", "/api/print-queue/slice");
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) {
            setPhase({
              kind: "uploading",
              percent: Math.round((e.loaded / e.total) * 100),
            });
          }
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve((JSON.parse(xhr.responseText) as { id: string }).id);
          } else {
            let message = `Upload failed (HTTP ${xhr.status}).`;
            try {
              message =
                (JSON.parse(xhr.responseText) as { message?: string })
                  .message ?? message;
            } catch {
              // keep the default
            }
            reject(new Error(message));
          }
        };
        xhr.onerror = () =>
          reject(
            new Error("Network error while uploading. Check your connection."),
          );
        const form = new FormData();
        form.append("file", file);
        form.append("pipelineId", String(recipeId));
        form.append("projectName", projectName);
        form.append("personalUse", String(personalUse));
        xhr.send(form);
      });

      const deadline = Date.now() + POLL_TIMEOUT_MS;
      while (!cancelled.current && Date.now() < deadline) {
        const res = await fetch(
          `/api/print-queue/slice/${encodeURIComponent(id)}`,
        );
        if (!res.ok) throw new Error(await readMessage(res));
        const job = (await res.json()) as SliceJobView;
        if (job.status === "failed") {
          setPhase({
            kind: "failed",
            message: job.error ?? "The slice failed. Try another recipe.",
          });
          return;
        }
        if (job.status === "done" && job.archiveId != null) {
          setPhase({ kind: "done", job });
          const recipe = recipes?.find((r) => r.id === recipeId);
          onSliced({
            archiveId: job.archiveId,
            modelClass: recipe?.modelClass ?? null,
            recipe: job.recipe,
          });
          return;
        }
        setPhase({ kind: "slicing", job });
        await new Promise((r) => setTimeout(r, POLL_MS));
      }
      if (!cancelled.current) {
        setPhase({
          kind: "failed",
          message:
            "Slicing is taking too long. Try again, or try another recipe.",
        });
      }
    } catch (err) {
      setPhase({
        kind: "failed",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const busy = phase.kind === "uploading" || phase.kind === "slicing";

  // ── Done ──────────────────────────────────────────────────────────────────
  if (phase.kind === "done") {
    const { job } = phase;
    return (
      <div className="space-y-3" aria-live="polite" ref={statusRef}>
        <div className="rounded-lg border border-border bg-success-bg p-3">
          <p className="flex items-center gap-2 font-semibold text-success">
            <CheckCircle2 className="size-4" aria-hidden />
            Sliced and ready to queue
          </p>
          <p className="mt-1 text-sm break-words">
            {job.sourceName} with{" "}
            <span className="font-medium">{job.recipe}</span>
          </p>
          <dl className="mt-2 grid grid-cols-2 gap-2 text-sm">
            <div>
              <dt className="text-muted-foreground">Print time</dt>
              <dd className="font-medium tabular-nums">
                {job.printTimeSeconds != null
                  ? formatPrintTime(job.printTimeSeconds)
                  : "Unknown"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Filament</dt>
              <dd className="font-medium tabular-nums">
                {job.filamentGrams != null
                  ? `${job.filamentGrams} g`
                  : "Unknown"}
              </dd>
            </div>
          </dl>
        </div>
        <p className="text-sm text-muted-foreground">
          Press <span className="font-medium text-foreground">Next</span> to
          choose a printer. It joins the queue like any other print.
        </p>
        <Button variant="ghost" size="sm" onClick={() => reset(false)}>
          Slice a different model
        </Button>
      </div>
    );
  }

  // ── Choose / working / failed ─────────────────────────────────────────────
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        Slicing here is for Bambu printers only. For a Prusa, slice on your
        computer and use Send G-code.
      </p>

      <input
        ref={fileInputRef}
        type="file"
        accept=".stl,.3mf"
        className="hidden"
        aria-label="Model file"
        onChange={(e) => pick(e.target.files?.[0] ?? null)}
      />
      {!file ? (
        <button
          type="button"
          className={`w-full rounded-md border-2 border-dashed p-6 text-center text-sm transition-colors ${
            dragging
              ? "border-primary bg-info-bg text-foreground"
              : "border-border text-muted-foreground hover:border-primary hover:text-foreground"
          }`}
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            pick(e.dataTransfer.files[0] ?? null);
          }}
        >
          <Upload className="mx-auto mb-2 size-8 opacity-40" aria-hidden />
          {dragging ? "Drop to choose" : "Choose or drop an STL or 3MF model"}
          <span className="mt-1 block text-xs">Up to {MAX_MODEL_MB} MB</span>
        </button>
      ) : (
        <div className="flex min-w-0 items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2">
          <Layers
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden
          />
          <span className="min-w-0 flex-1 truncate text-sm">{file.name}</span>
          <span className="shrink-0 text-xs text-muted-foreground">
            {file.size < 1024 * 1024
              ? `${Math.max(1, Math.round(file.size / 1024))} kB`
              : `${(file.size / 1024 / 1024).toFixed(1)} MB`}
          </span>
          {!busy && (
            <button
              type="button"
              className="shrink-0 text-muted-foreground hover:text-foreground"
              aria-label="Remove model"
              onClick={() => reset(false)}
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      )}
      {fileError ? (
        <p className="text-sm text-destructive" role="alert">
          {fileError}
        </p>
      ) : null}

      {/* Recipes */}
      <div className="space-y-2">
        <p className="text-sm font-medium" id="recipe-label">
          Recipe
        </p>
        {recipesError ? (
          <div className="rounded-md border border-border p-3 text-sm">
            <p>{recipesError}</p>
            <Button
              variant="outline"
              size="sm"
              className="mt-2"
              onClick={() => void loadRecipes()}
            >
              Try again
            </Button>
          </div>
        ) : recipes === null ? (
          <div className="space-y-2" aria-label="Loading recipes">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : recipes.length === 0 ? (
          <div className="rounded-md border border-border bg-muted/40 p-3 text-sm">
            <p className="font-medium">No slicing recipes yet</p>
            <p className="mt-1 text-muted-foreground">
              An admin needs to add a recipe (a "slicer pipeline") in Bambuddy:
              a printer, print settings and filament. Until then, slice on your
              computer and upload the .gcode.3mf.
            </p>
            {adminUrl ? (
              <Button variant="outline" size="sm" className="mt-2" asChild>
                <a href={adminUrl} target="_blank" rel="noopener noreferrer">
                  Add a recipe in Bambuddy
                  <ExternalLink aria-hidden />
                </a>
              </Button>
            ) : null}
          </div>
        ) : (
          <div
            role="group"
            aria-labelledby="recipe-label"
            className="grid gap-2"
          >
            {recipes.map((r) => (
              <ChoiceCard
                key={r.id}
                selected={recipeId === r.id}
                disabled={busy}
                onClick={() => {
                  setRecipeId(r.id);
                  if (phase.kind === "failed") setPhase({ kind: "choose" });
                }}
                title={r.name}
                description={
                  <>
                    {r.printer} · {r.filament} · {r.quality}
                    {r.bed ? ` · ${r.bed}` : ""}
                    {r.description ? (
                      <span className="mt-0.5 block">{r.description}</span>
                    ) : null}
                  </>
                }
              >
                {r.modelClass ? (
                  <Badge variant="secondary">{r.modelClass}</Badge>
                ) : null}
              </ChoiceCard>
            ))}
          </div>
        )}
      </div>

      <div ref={statusRef} className="space-y-3">
        {phase.kind === "uploading" || phase.kind === "slicing" ? (
          <div className="space-y-1" aria-live="polite">
            <div
              className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={
                phase.kind === "uploading"
                  ? phase.percent
                  : (phase.job.progress ?? 0)
              }
              aria-label={phase.kind === "uploading" ? "Uploading" : "Slicing"}
            >
              <div
                className="h-1.5 rounded-full bg-primary transition-[width] duration-300 ease-out"
                style={{
                  width: `${phase.kind === "uploading" ? phase.percent : (phase.job.progress ?? 2)}%`,
                }}
              />
            </div>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Clock className="size-3.5" aria-hidden />
              {phase.kind === "uploading"
                ? `Uploading… ${phase.percent}%`
                : phase.job.status === "uploading"
                  ? "Sending to the slicer…"
                  : phase.job.status === "finishing"
                    ? "Sliced. Preparing it for the queue…"
                    : !phase.job.stage && !phase.job.progress
                      ? "Waiting for the slicer to start…"
                      : `Slicing… ${phase.job.progress ?? 0}%${phase.job.stage ? ` · ${phase.job.stage}` : ""}`}
            </p>
          </div>
        ) : null}

        {phase.kind === "failed" ? (
          <div
            className="rounded-md border border-destructive/40 bg-danger-bg p-3 text-sm"
            role="alert"
          >
            <p className="flex items-center gap-2 font-medium text-danger">
              <AlertTriangle className="size-4" aria-hidden />
              Couldn&rsquo;t slice this model
            </p>
            <p className="mt-1 break-words">{phase.message}</p>
            <p className="mt-1 text-muted-foreground">
              Pick another recipe above, or change the model, then slice again.
            </p>
          </div>
        ) : null}
      </div>

      {recipes?.length === 0 ? null : (
        <Button
          className="w-full sm:w-auto"
          disabled={!file || recipeId == null || busy || !recipes?.length}
          onClick={() => void slice()}
        >
          {phase.kind === "uploading"
            ? "Uploading…"
            : phase.kind === "slicing"
              ? "Slicing…"
              : phase.kind === "failed"
                ? "Slice again"
                : "Slice model"}
        </Button>
      )}
    </div>
  );
}
