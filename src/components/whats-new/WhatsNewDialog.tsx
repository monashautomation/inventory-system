import { useState, useEffect } from "react";
import { trpc } from "@/client/trpc";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@monashautomation/ui/dialog";
import { Button } from "@monashautomation/ui/button";
import { Badge } from "@monashautomation/ui/badge";
import { ScrollArea } from "@monashautomation/ui/scroll-area";

export const APP_VERSION = "1.5.0";

interface ChangeEntry {
  type: "new" | "improved" | "fixed";
  text: string;
}

interface VersionEntry {
  version: string;
  date: string;
  title: string;
  changes: ChangeEntry[];
}

const CHANGELOG: VersionEntry[] = [
  {
    version: "1.5.0",
    date: "3 August 2026",
    title: "No More Held Prints, Filament Naming & Kiosk Redesign",
    changes: [
      {
        type: "improved",
        text: "Prints no longer get stuck \"held for manual start.\" If a pending job can't start, it's because its assigned printer has a real problem, so the print queue now shows that printer's actual error codes and descriptions directly under the job instead of a vague hold state.",
      },
      {
        type: "new",
        text: 'Filament colours can now be named and assigned from the print queue, the printer monitoring page, and the kiosk. Every filament shows its type plus a colour name, or a clear "Unknown" you can fix on the spot, including a "Can\'t find your filament?" lookup for a specific printer and AMS (or external spool) slot. Fill percentage displays have been removed everywhere in favour of this.',
      },
      {
        type: "new",
        text: 'Build plate clear confirmation is now available right on the print queue page: the job left waiting on an uncleared plate is pulled out of history and shown with a one-tap confirm button. The kiosk print status page has also been redesigned to combine printer monitoring and queue info in one view, including finished jobs collapsed behind a "show more" toggle.',
      },
    ],
  },
  {
    version: "1.4.0",
    date: "7 July 2026",
    title: "Kiosk Status, Queue Access & File Upload",
    changes: [
      {
        type: "new",
        text: "Print status page on the kiosk - walk up to a kiosk and see live progress for prints in the queue.",
      },
      {
        type: "new",
        text: "Upload progress bar - uploading a .gcode.3mf to the print queue now shows a real progress indicator instead of a blank wait.",
      },
      {
        type: "improved",
        text: "Queue actions (start, stop, cancel, delete) are now available to any signed-in member, not just admins.",
      },
      {
        type: "improved",
        text: "In-progress page replaces chat, with an activity log so you can see recent print and queue activity at a glance.",
      },
      {
        type: "improved",
        text: "Webcam view on the all-cameras dashboard loads instantly and holds up better when several people have it open at once.",
      },
      {
        type: "fixed",
        text: '"Printed by" now shows the correct member on the monitor page and for Bambu printer jobs.',
      },
      {
        type: "fixed",
        text: "Clearer error messages when a Notion lookup fails.",
      },
      {
        type: "fixed",
        text: "Print queue only accepts .gcode.3mf files now - uploading a plain .gcode is blocked with an explanation instead of failing silently later.",
      },
      {
        type: "improved",
        text: 'More printer error codes recognised, so HMS faults show an accurate description instead of "Unknown error".',
      },
    ],
  },
  {
    version: "1.3.1",
    date: "24 June 2026",
    title: "Print Queue, Members & Profile",
    changes: [
      {
        type: "new",
        text: "Start anyway - when a print is held due to insufficient filament, a button lets the submitter confirm there is enough filament and release the job. The assigned printer's AMS is checked for a matching colour automatically; if no match is found, a slot picker lets you identify the correct spool manually.",
      },
      {
        type: "improved",
        text: "Plain-English hold messages - every held print now shows a clear explanation of why it is waiting and what action is needed, including colour names for colour-match holds and an offline warning when the assigned printer is disconnected.",
      },
      {
        type: "improved",
        text: "Targeting simplified - 'any available printer' removed from the queue submission form; jobs now target a specific model or printer, preventing unexpected dispatches.",
      },
      {
        type: "fixed",
        text: "Concurrent queue fetches no longer hammer Bambuddy - in-flight request coalescing means multiple users refreshing at the same time share a single request.",
      },
      {
        type: "new",
        text: "Members page - admins can view all members synced from Notion, manage admin access, and ban users.",
      },
      {
        type: "new",
        text: "Member data caching - member and Discord details are cached and automatically refreshed from Notion every hour, making the members page significantly faster.",
      },
      {
        type: "new",
        text: "Profile photos - your avatar now appears across all pages including the print queue and members list.",
      },
    ],
  },
  {
    version: "1.2.0",
    date: "June 2025",
    title: "Print Queue, Filament Config & Kiosk Updates",
    changes: [
      {
        type: "new",
        text: "Print queue dispatch - submit 3MF files directly to Bambu printers; jobs are held in a queue and dispatched one at a time per printer",
      },
      {
        type: "new",
        text: "Drag-and-drop job ordering - reorder pending print jobs in the queue by dragging them into priority order",
      },
      {
        type: "new",
        text: "User association - your name is linked to a print job once it is released from the queue so ownership is always traceable",
      },
      {
        type: "new",
        text: "Print bed cleared button - operators can mark a print bed as cleared directly from the monitoring page, unblocking the next job",
      },
      {
        type: "new",
        text: "Print history & stats - view a full log of completed jobs with per-printer statistics and project breakdowns",
      },
      {
        type: "improved",
        text: "AMS filament override - edit the expected filament type for any AMS slot directly from the print monitoring page; overrides apply immediately to matching logic",
      },
      {
        type: "improved",
        text: "Personal project support - personal-use jobs can now be submitted to the queue alongside lab project jobs",
      },
      {
        type: "improved",
        text: "Full BambuStudio error coverage - all error codes documented by BambuStudio are now mapped to human-readable messages in the monitoring UI",
      },
      {
        type: "improved",
        text: "Kiosk QR scanning - check-in and check-out QR code scanning has been overhauled for faster and more reliable reads",
      },
      {
        type: "fixed",
        text: "Print queue ordering was incorrect after job state changes - queue now re-sorts correctly",
      },
      {
        type: "fixed",
        text: "Printer selection is now required before uploading a print job - previously the upload could proceed without a target printer selected",
      },
      {
        type: "fixed",
        text: "Add-to-queue popup was overflowing on smaller screens - dialog is now centred and constrained correctly",
      },
      {
        type: "new",
        text: "Printer button status indicator - each Bambu printer's physical button now reflects job state: breathing green while printing, flashing red on error, off when idle, and flashing blue when a finished print needs the build plate cleared",
      },
      {
        type: "new",
        text: "Auto-create spool on queue submission - if no matching spool is selected when submitting a job, a new spool is created automatically and the user is notified",
      },
      {
        type: "improved",
        text: "Filament types sourced from BambuBuddy API - available filament types in the AMS editor are now fetched live from BambuBuddy instead of a hardcoded list",
      },
      {
        type: "improved",
        text: "PHA added as a supported filament type",
      },
    ],
  },
  {
    version: "1.1.0",
    date: "May 2025",
    title: "Print Monitoring & Filament Matching",
    changes: [
      {
        type: "new",
        text: "Print monitoring page with live Bambu printer status",
      },
      {
        type: "new",
        text: "AMS filament slot tracking and automatic matching",
      },
      { type: "new", text: "Print history with project tracking" },
    ],
  },
];

const TYPE_STYLES: Record<
  ChangeEntry["type"],
  { label: string; className: string }
> = {
  new: {
    label: "New",
    className:
      "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/25",
  },
  improved: {
    label: "Improved",
    className:
      "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/25",
  },
  fixed: {
    label: "Fixed",
    className:
      "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/25",
  },
};

export function WhatsNewDialog() {
  const [open, setOpen] = useState(false);

  const { data, isLoading } = trpc.user.getSelf.useQuery();
  const acknowledge = trpc.user.acknowledgeVersion.useMutation();

  useEffect(() => {
    if (isLoading || !data) return;
    if (data.lastSeenVersion !== APP_VERSION) {
      setOpen(true);
    }
  }, [isLoading, data]);

  function handleClose() {
    setOpen(false);
    acknowledge.mutate({ version: APP_VERSION });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) handleClose();
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <DialogTitle className="text-xl">What&apos;s New</DialogTitle>
            <Badge variant="outline" className="text-xs font-mono">
              v{APP_VERSION}
            </Badge>
          </div>
          <DialogDescription>
            Here&apos;s what changed since you last logged in.
          </DialogDescription>
        </DialogHeader>

        <ScrollArea className="max-h-96 pr-2">
          <div className="space-y-6 py-2">
            {CHANGELOG.map((entry) => (
              <div key={entry.version} className="space-y-3">
                <div className="flex items-baseline gap-2">
                  <span className="font-semibold">{entry.title}</span>
                  <span className="text-xs text-muted-foreground">
                    {entry.date}
                  </span>
                </div>
                <ul className="space-y-2">
                  {entry.changes.map((change, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm">
                      <Badge
                        variant="outline"
                        className={`mt-0.5 shrink-0 text-xs ${TYPE_STYLES[change.type].className}`}
                      >
                        {TYPE_STYLES[change.type].label}
                      </Badge>
                      <span className="text-foreground/80">{change.text}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </ScrollArea>

        <div className="flex justify-end pt-2">
          <Button onClick={handleClose}>Got it</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
