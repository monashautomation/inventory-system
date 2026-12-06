import { useEffect } from "react";
import { WORKSPACES, type Workspace } from "@/lib/workspaces";

/**
 * Makes the browser tab say which app you're in. The title follows the active
 * workspace; the favicon is the one Monash Automation favicon every app uses
 * (index.html), so it stays the same. The title is restored on cleanup.
 */
export function useWorkspaceBranding(workspace: Workspace) {
  useEffect(() => {
    const { label } = WORKSPACES[workspace];
    const previousTitle = document.title;
    document.title = `${label} · Monash Automation`;
    return () => {
      document.title = previousTitle;
    };
  }, [workspace]);
}
