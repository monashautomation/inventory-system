import { Button } from "@monashautomation/ui/button";
import { EmptyState } from "@monashautomation/ui/empty-state";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@monashautomation/ui/sheet";
import { Skeleton } from "@monashautomation/ui/skeleton";
import { LayoutGrid, List, MapPin, PackageSearch, Table2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useNavigate } from "react-router-dom";
import { trpc } from "@/client/trpc";
import { buildLocationTree, locationPath } from "@/lib/location-tree";
import { cn } from "@/lib/utils";
import type { BrowseView } from "@/hooks/use-browse-view";
import { LocationTree } from "./location-tree";

function ViewSwitch({
  view,
  onChange,
  isAdmin,
}: {
  view: BrowseView;
  onChange: (v: BrowseView) => void;
  isAdmin: boolean;
}) {
  const options: { value: BrowseView; label: string; icon: ReactNode }[] = [
    {
      value: "list",
      label: "List",
      icon: <List className="size-4" aria-hidden />,
    },
    {
      value: "cards",
      label: "Cards",
      icon: <LayoutGrid className="size-4" aria-hidden />,
    },
    ...(isAdmin
      ? [
          {
            value: "table" as const,
            label: "Table",
            icon: <Table2 className="size-4" aria-hidden />,
          },
        ]
      : []),
  ];
  return (
    <div
      role="group"
      aria-label="View"
      className="flex rounded-lg border border-border p-0.5"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={view === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
            view === o.value
              ? "bg-accent font-semibold"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.icon}
          <span className="hidden sm:inline">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export function Pager({
  page,
  pageCount,
  onPage,
}: {
  page: number;
  pageCount: number;
  onPage: (page: number) => void;
}) {
  if (pageCount <= 1) return null;
  return (
    <nav
      aria-label="Pages"
      className="flex items-center justify-between gap-2 pt-3"
    >
      <Button
        variant="outline"
        size="sm"
        disabled={page === 0}
        onClick={() => onPage(page - 1)}
      >
        Previous
      </Button>
      <span className="text-sm text-muted-foreground">
        Page {page + 1} of {pageCount}
      </span>
      <Button
        variant="outline"
        size="sm"
        disabled={page >= pageCount - 1}
        onClick={() => onPage(page + 1)}
      >
        Next
      </Button>
    </nav>
  );
}

/**
 * The Assets and Consumables pages: heading, search and view switch on top; places on the
 * left (a sheet on phones); the items on the right.
 */
export function ItemBrowser({
  kind,
  title,
  description,
  headerAction,
  locationId,
  search,
  view,
  onViewChange,
  isAdmin,
  isLoading,
  error,
  isEmpty,
  hasQuery,
  children,
}: {
  kind: "assets" | "consumables";
  title: string;
  description: string;
  headerAction?: ReactNode;
  locationId: string | null;
  search: ReactNode;
  view: BrowseView;
  onViewChange: (v: BrowseView) => void;
  isAdmin: boolean;
  isLoading: boolean;
  error: string | null;
  isEmpty: boolean;
  hasQuery: boolean;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const [placesOpen, setPlacesOpen] = useState(false);
  const { data: locations } = trpc.location.tree.useQuery(undefined, {
    staleTime: 60_000,
  });

  const nodes = locations ? buildLocationTree(locations, kind, locationId) : [];
  const total = nodes.reduce((n, node) => n + node.count, 0);
  const path =
    locations && locationId ? locationPath(locations, locationId) : [];
  const placeName = locations?.find((l) => l.id === locationId)?.name;

  const select = (id: string | null) => {
    setPlacesOpen(false);
    const ids = id && locations ? locationPath(locations, id) : [];
    void navigate(`/${kind}${ids.length ? `/${ids.join("/")}` : ""}`);
  };

  const tree = locations ? (
    <LocationTree
      key={locationId ?? "all"}
      nodes={nodes}
      total={total}
      selectedId={locationId}
      selectedPath={path}
      onSelect={select}
    />
  ) : (
    <div className="flex flex-col gap-2" aria-busy>
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-8 w-full" />
      ))}
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">{title}</h1>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        {headerAction}
      </div>

      <div className="flex gap-6">
        <aside className="hidden w-60 shrink-0 lg:block">
          <div className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto">
            {tree}
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-start gap-2">
            {search}
            <Button
              variant="outline"
              className="lg:hidden"
              onClick={() => setPlacesOpen(true)}
              aria-label={`Location: ${placeName ?? "All locations"}`}
            >
              <MapPin className="size-4" aria-hidden />
              <span className="max-w-32 truncate">
                {placeName ?? "All locations"}
              </span>
            </Button>
            <ViewSwitch view={view} onChange={onViewChange} isAdmin={isAdmin} />
          </div>

          {error ? (
            <EmptyState title="Couldn't load these" description={error} />
          ) : isLoading ? (
            <div className="flex flex-col gap-2" aria-busy>
              {[0, 1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : isEmpty ? (
            <EmptyState
              icon={<PackageSearch />}
              title={hasQuery ? "Nothing matches" : `No ${kind} here`}
              description={
                hasQuery
                  ? "Try fewer words, or search all locations."
                  : "Pick another location, or All locations."
              }
              action={
                locationId ? (
                  <Button variant="outline" onClick={() => select(null)}>
                    Search all locations
                  </Button>
                ) : undefined
              }
            />
          ) : (
            children
          )}
        </div>
      </div>

      <Sheet open={placesOpen} onOpenChange={setPlacesOpen}>
        <SheetContent side="left" className="w-80 overflow-y-auto">
          <SheetHeader>
            <SheetTitle>Locations</SheetTitle>
            <SheetDescription>Show what's kept in one place.</SheetDescription>
          </SheetHeader>
          <div className="px-2 pb-4">{tree}</div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
