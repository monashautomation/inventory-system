import { Link } from "react-router-dom";
import { Check, ChevronsUpDown, LayoutGrid } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@monashautomation/ui/dropdown-menu";
import { WORKSPACES, type Workspace } from "@/lib/workspaces";

// The Automation Dashboard's Apps page: every app this person can open, in Authentik's sections.
const ALL_APPS_URL = "https://dash.monashautomation.com/apps";

/**
 * The app name in the shared top bar, which also switches between Inventory and Printing.
 * "All apps" opens the Automation Dashboard's Apps page.
 */
export function WorkspaceSwitcher({
  current,
  onNavigate,
}: {
  current: Workspace;
  onNavigate?: () => void;
}) {
  const active = WORKSPACES[current];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex min-h-11 items-center gap-1.5 rounded-md px-1 text-left text-lg font-semibold text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`Current app: ${active.label}. Switch app`}
        >
          <span className="truncate">{active.label}</span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        {(Object.keys(WORKSPACES) as Workspace[]).map((key) => {
          const ws = WORKSPACES[key];
          return (
            <DropdownMenuItem key={key} asChild onSelect={onNavigate}>
              <Link to={ws.home}>
                <img src={ws.logo} alt="" className="h-5 w-5 rounded-[28%]" />
                <span className="flex-1">{ws.label}</span>
                {key === current ? <Check className="h-4 w-4" /> : null}
              </Link>
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <a href={ALL_APPS_URL}>
            <LayoutGrid className="h-4 w-4" />
            All apps
          </a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
