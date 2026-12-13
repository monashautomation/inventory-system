import { ChevronRight, MapPin } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import type { LocationNode } from "@/lib/location-tree";

const row =
  "flex min-h-10 w-full min-w-0 items-center gap-1.5 rounded-md px-2 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring";

function Node({
  node,
  depth,
  selectedId,
  openIds,
  toggle,
  onSelect,
}: {
  node: LocationNode;
  depth: number;
  selectedId: string | null;
  openIds: Set<string>;
  toggle: (id: string) => void;
  onSelect: (id: string) => void;
}) {
  const open = openIds.has(node.id);
  const selected = node.id === selectedId;
  return (
    <li>
      <div className="flex items-center" style={{ paddingLeft: depth * 14 }}>
        {node.children.length > 0 ? (
          <button
            type="button"
            onClick={() => toggle(node.id)}
            aria-label={`${open ? "Collapse" : "Expand"} ${node.name}`}
            aria-expanded={open}
            className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronRight
              className={cn("size-4 transition-transform", open && "rotate-90")}
              aria-hidden
            />
          </button>
        ) : (
          <span className="size-8 shrink-0" aria-hidden />
        )}
        <button
          type="button"
          onClick={() => onSelect(node.id)}
          aria-current={selected ? "true" : undefined}
          className={cn(row, selected && "bg-accent font-semibold")}
        >
          <span className="min-w-0 flex-1 truncate">{node.name}</span>
          <span className="shrink-0 text-xs text-muted-foreground">
            {node.count}
          </span>
        </button>
      </div>
      {open && node.children.length > 0 ? (
        <ul>
          {node.children.map((child) => (
            <Node
              key={child.id}
              node={child}
              depth={depth + 1}
              selectedId={selectedId}
              openIds={openIds}
              toggle={toggle}
              onSelect={onSelect}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/**
 * Browse by place: rooms, then shelves, then bins, with how many items each holds
 * (including the places inside it). The selected place's ancestors start open.
 */
export function LocationTree({
  nodes,
  total,
  selectedId,
  selectedPath,
  onSelect,
}: {
  nodes: LocationNode[];
  total: number;
  selectedId: string | null;
  /** Ids from the top down to the selected place: these start open. */
  selectedPath: string[];
  onSelect: (id: string | null) => void;
}) {
  const [openIds, setOpenIds] = useState(() => new Set(selectedPath));
  const toggle = (id: string) =>
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const select = (id: string) => {
    // Opening a place also shows what's inside it.
    setOpenIds((prev) => new Set(prev).add(id));
    onSelect(id);
  };

  return (
    <nav aria-label="Locations" className="flex flex-col gap-0.5">
      <button
        type="button"
        onClick={() => onSelect(null)}
        aria-current={selectedId === null ? "true" : undefined}
        className={cn(
          row,
          "pl-2",
          selectedId === null && "bg-accent font-semibold",
        )}
      >
        <MapPin className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="flex-1">All locations</span>
        <span className="text-xs text-muted-foreground">{total}</span>
      </button>
      <ul>
        {nodes.map((node) => (
          <Node
            key={node.id}
            node={node}
            depth={0}
            selectedId={selectedId}
            openIds={openIds}
            toggle={toggle}
            onSelect={select}
          />
        ))}
      </ul>
    </nav>
  );
}
