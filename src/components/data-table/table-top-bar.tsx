import type { Table } from "@tanstack/react-table";
import { Input } from "@monashautomation/ui/input";
import { DataTableViewOptions } from "@/components/data-table/column-toggle";
import type React from "react";
import { useDeferredValue, useEffect, useState } from "react";

export function TableTopBar<TData>({
  table,
  filterKey,
  filterValue,
  onFilterChange,
  BarComponents,
  hideSearch,
}: {
  table: Table<TData>;
  filterKey: string;
  filterValue?: string;
  onFilterChange?: (filter: string) => void;
  BarComponents: React.JSX.Element;
  hideSearch?: boolean;
}) {
  const [localFilter, setLocalFilter] = useState(filterValue ?? "");
  const deferredFilter = useDeferredValue(localFilter);

  // Sync external filterValue changes to local state
  useEffect(() => {
    if (filterValue !== undefined) {
      setLocalFilter(filterValue);
    }
  }, [filterValue]);

  // Call the parent callback when the deferred filter changes
  useEffect(() => {
    if (hideSearch) return;
    if (onFilterChange) {
      onFilterChange(deferredFilter);
    } else {
      // Fallback to client-side filtering if no callback provided
      table.getColumn(filterKey)?.setFilterValue(deferredFilter);
    }
  }, [deferredFilter, onFilterChange, table, filterKey, hideSearch]);

  return (
    <div className="flex flex-wrap justify-between items-center gap-2 pb-3">
      {hideSearch ? (
        <span />
      ) : (
        <Input
          placeholder="Search..."
          value={localFilter}
          onChange={(event) => setLocalFilter(event.target.value)}
          className="max-w-sm"
        />
      )}
      <div className="flex gap-2">
        {BarComponents}

        <DataTableViewOptions table={table} />
      </div>
    </div>
  );
}
