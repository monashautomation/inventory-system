"use client";

import { useState } from "react";
import { trpc } from "@/client/trpc";
import type { inferProcedureOutput } from "@trpc/server";
import type { AppRouter } from "@/server/api/routers/_app";
import Loading from "@/components/misc/loading";
import { UserAvatar } from "@/components/user/UserAvatar";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ScrollText,
} from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { EmptyState } from "@monashautomation/ui/empty-state";
import { Skeleton } from "@monashautomation/ui/skeleton";
import {
  StatusBadge,
  type StatusTone,
} from "@monashautomation/ui/status-badge";
import { ItemLink } from "@/components/item-link";
import {
  formatDate,
  formatDateTime,
  MOVEMENT_LABEL,
  MOVEMENT_TONE,
  movementKind,
  plural,
} from "@/lib/format";
import TransactionDetailsSheet from "@/components/transaction/sheet";
import ErrorPage from "./Error";
import { keepPreviousData } from "@tanstack/react-query";
import { authClient } from "@/auth/client";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@monashautomation/ui/tabs";
import { Button } from "@monashautomation/ui/button";
import { Label } from "@monashautomation/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@monashautomation/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@monashautomation/ui/table";
import { cn } from "@/lib/utils";
import type { AuditActionType } from "@/server/schema/auditLog.schema";

type TransactionRow = inferProcedureOutput<
  AppRouter["itemRecord"]["list"]
>["transactions"][number];

type AuditRow = inferProcedureOutput<
  AppRouter["auditLog"]["list"]
>["items"][number];

const ACTION_LABELS: Record<
  AuditActionType,
  { label: string; tone: StatusTone }
> = {
  REQUEST_CREATED: { label: "Request made", tone: "info" },
  REQUEST_STATUS_CHANGED: { label: "Status changed", tone: "neutral" },
  REQUEST_CANCELLED: { label: "Request cancelled", tone: "neutral" },
  REQUEST_RECEIVED: { label: "Stock received", tone: "success" },
};

const ALL_ACTIONS: AuditActionType[] = [
  "REQUEST_CREATED",
  "REQUEST_STATUS_CHANGED",
  "REQUEST_CANCELLED",
  "REQUEST_RECEIVED",
];

function DiffCell({ before, after }: { before: unknown; after: unknown }) {
  if (!before && !after)
    return <span className="text-muted-foreground">-</span>;

  const renderObj = (obj: unknown) => {
    if (!obj || typeof obj !== "object") return null;
    return Object.entries(obj as Record<string, unknown>)
      .filter(([, v]) => v !== null && v !== undefined)
      .map(([k, v]) => (
        <span key={k} className="block text-xs">
          <span className="text-muted-foreground">{k}:</span>{" "}
          <span>{String(v)}</span>
        </span>
      ));
  };

  return (
    <div className="flex gap-3 text-xs">
      {before != null && (
        <div className="rounded bg-danger-bg px-1.5 py-1 min-w-[80px]">
          <span className="block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-0.5">
            before
          </span>
          {renderObj(before)}
        </div>
      )}
      {after != null && (
        <div className="rounded bg-success-bg px-1.5 py-1 min-w-[80px]">
          <span className="block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-0.5">
            after
          </span>
          {renderObj(after)}
        </div>
      )}
    </div>
  );
}

function AuditExpandableRow({ row }: { row: AuditRow }) {
  const [expanded, setExpanded] = useState(false);
  const ts = new Date(row.createdAt);
  const dateStr = formatDate(ts);
  const timeStr = ts.toLocaleTimeString("en-AU", {
    hour: "numeric",
    minute: "2-digit",
  });
  const actionMeta = ACTION_LABELS[row.action as AuditActionType] ?? {
    label: row.action,
    tone: "neutral" as const,
  };

  return (
    <>
      <TableRow
        className="cursor-pointer hover:bg-muted/30"
        onClick={() => setExpanded((e) => !e)}
      >
        <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
          <span className="block">{dateStr}</span>
          <span className="block">{timeStr}</span>
        </TableCell>
        <TableCell>
          <div className="flex items-center gap-2">
            {row.actor ? (
              <UserAvatar
                name={row.actor.name}
                image={row.actor.image}
                size="sm"
              />
            ) : null}
            <div>
              <span className="text-sm">{row.actor?.name ?? "System"}</span>
              {row.actor?.email && (
                <span className="block text-xs text-muted-foreground">
                  {row.actor.email}
                </span>
              )}
            </div>
          </div>
        </TableCell>
        <TableCell>
          <StatusBadge tone={actionMeta.tone}>{actionMeta.label}</StatusBadge>
        </TableCell>
        <TableCell className="font-mono text-xs text-muted-foreground">
          {row.entityType}/{row.entityId.slice(0, 8)}…
        </TableCell>
        <TableCell className="text-xs text-muted-foreground">
          {expanded ? "▲ Hide" : "▼ Show"}
        </TableCell>
      </TableRow>
      {expanded && (
        <TableRow>
          <TableCell colSpan={5} className="bg-muted/20 py-3 px-4">
            <DiffCell before={row.before} after={row.after} />
            {row.metadata &&
              typeof row.metadata === "object" &&
              Object.keys(row.metadata).length > 0 && (
                <div className="mt-2 text-xs text-muted-foreground">
                  <span className="font-semibold">Metadata: </span>
                  {JSON.stringify(row.metadata)}
                </div>
              )}
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

const PAGE_SIZE = 20;

/** One movement as a row: when, what happened, which unit, who. */
function TransactionItem({
  row,
  onOpen,
}: {
  row: TransactionRow;
  onOpen: (row: TransactionRow) => void;
}) {
  const kind = movementKind(row);
  return (
    <li className="grid grid-cols-[1fr_auto] items-start gap-x-3 gap-y-1 p-3 sm:grid-cols-[9.5rem_6.5rem_minmax(0,1fr)_minmax(0,14rem)_auto] sm:items-center">
      <span className="order-2 col-span-2 text-sm text-muted-foreground sm:order-none sm:col-span-1">
        {formatDateTime(row.createdAt)}
      </span>
      <span className="order-1 col-span-2 flex flex-wrap items-center gap-2 sm:order-none sm:col-span-1">
        <StatusBadge tone={MOVEMENT_TONE[kind]}>
          {MOVEMENT_LABEL[kind]}
          {kind === "taken" ? ` ${row.quantity}` : null}
        </StatusBadge>
      </span>
      <span className="order-3 col-span-2 min-w-0 sm:order-none sm:col-span-1">
        <ItemLink
          id={row.item.id}
          name={row.item.name}
          className="block truncate"
        />
        <span className="block truncate font-mono text-xs text-muted-foreground">
          {row.item.serial}
        </span>
      </span>
      <span className="order-4 flex min-w-0 items-center gap-2 sm:order-none">
        <UserAvatar
          name={row.actionBy.name}
          image={row.actionBy.image}
          size="sm"
        />
        <span className="min-w-0">
          <span className="block truncate text-sm">{row.actionBy.name}</span>
          {row.performedBy ? (
            <span className="block truncate text-xs text-muted-foreground">
              by {row.performedBy.name}
            </span>
          ) : null}
        </span>
      </span>
      <Button
        variant="ghost"
        size="sm"
        className="order-5 justify-self-end sm:order-none"
        onClick={() => onOpen(row)}
        aria-label={`Details of ${MOVEMENT_LABEL[kind].toLowerCase()} ${row.item.name} (${row.item.serial})`}
      >
        Details
        <ChevronRight aria-hidden />
      </Button>
    </li>
  );
}

function TransactionsTab() {
  const { data: session } = authClient.useSession();
  const isAdmin = session?.user.role === "admin";
  const [params, setParams] = useSearchParams();
  const itemId = params.get("item");
  // Members only ever get their own records (the server enforces it); admins choose.
  const onlyMine = !isAdmin || params.get("who") === "me";
  const pageIndex = Math.max(0, Number(params.get("page") ?? 0) || 0);
  const [selectedRow, setSelectedRow] = useState<TransactionRow | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  const update = (changes: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(changes)) {
          if (value === null) next.delete(key);
          else next.set(key, value);
        }
        if (!("page" in changes)) next.delete("page");
        return next;
      },
      { replace: true },
    );

  const openRow = (row: TransactionRow) => {
    setSelectedRow(row);
    setIsSidebarOpen(true);
  };

  const userId = onlyMine ? session?.user.id : undefined;
  const { data, isLoading, isFetching, error, refetch } =
    trpc.itemRecord.list.useQuery(
      {
        page: pageIndex,
        pageSize: PAGE_SIZE,
        itemId: itemId ?? undefined,
        userId,
      },
      {
        placeholderData: keepPreviousData,
        staleTime: 1000,
        enabled: !onlyMine || !!session,
      },
    );
  const { data: filterItem } = trpc.item.get.useQuery(
    { id: itemId ?? "" },
    { enabled: !!itemId },
  );

  const rows = data?.transactions ?? [];
  const pageCount = Math.max(1, data?.pageCount ?? 1);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {isAdmin ? (
          <div
            role="group"
            aria-label="Whose activity"
            className="inline-flex rounded-lg border border-border bg-card p-1"
          >
            {[
              { label: "Everyone", mine: false },
              { label: "Just me", mine: true },
            ].map((opt) => (
              <Button
                key={opt.label}
                size="sm"
                variant={onlyMine === opt.mine ? "secondary" : "ghost"}
                aria-pressed={onlyMine === opt.mine}
                onClick={() => update({ who: opt.mine ? "me" : null })}
              >
                {opt.label}
              </Button>
            ))}
          </div>
        ) : null}
        {itemId ? (
          <p className="flex min-w-0 flex-wrap items-center gap-x-2 text-sm">
            <span className="text-muted-foreground">
              {onlyMine ? "Your history with" : "History of"}
            </span>
            {filterItem ? (
              <span className="min-w-0">
                <ItemLink id={itemId} name={filterItem.name} />{" "}
                <span className="font-mono text-xs text-muted-foreground">
                  {filterItem.serial}
                </span>
              </span>
            ) : (
              <span>one item</span>
            )}
            <Button
              variant="link"
              size="sm"
              className="h-auto px-0"
              onClick={() => update({ item: null })}
            >
              Show all items
            </Button>
          </p>
        ) : null}
        {data ? (
          <span
            className="ml-auto text-sm text-muted-foreground"
            aria-live="polite"
          >
            {plural(data.totalCount, "record")}
          </span>
        ) : null}
      </div>

      {error ? (
        <EmptyState
          icon={<AlertTriangle />}
          title="Could not load activity"
          description="Check your connection and try again."
          action={
            <Button variant="outline" onClick={() => void refetch()}>
              Try again
            </Button>
          }
        />
      ) : isLoading ? (
        <div className="space-y-2" aria-label="Loading activity">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<ScrollText />}
          title={
            onlyMine ? "You haven't borrowed anything yet" : "No activity yet"
          }
          description={
            itemId
              ? onlyMine
                ? "You haven't borrowed this item."
                : "This item hasn't been borrowed yet."
              : "Borrowing and returning equipment shows up here."
          }
          action={
            <Button asChild>
              <Link to="/assets">Browse assets</Link>
            </Button>
          }
        />
      ) : (
        <ul
          className={cn(
            "divide-y divide-border overflow-hidden rounded-lg border border-border bg-card",
            isFetching && "opacity-70",
          )}
        >
          <li
            aria-hidden
            className="hidden grid-cols-[9.5rem_6.5rem_minmax(0,1fr)_minmax(0,14rem)_auto] gap-x-3 bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground sm:grid"
          >
            <span>When</span>
            <span>What</span>
            <span>Item</span>
            <span>Who</span>
            <span className="w-20" />
          </li>
          {rows.map((row) => (
            <TransactionItem key={row.id} row={row} onOpen={openRow} />
          ))}
        </ul>
      )}

      {data && pageCount > 1 ? (
        <nav
          aria-label="Pages"
          className="mt-4 flex items-center justify-end gap-2"
        >
          <Button
            variant="outline"
            size="sm"
            disabled={pageIndex === 0}
            onClick={() => update({ page: String(pageIndex - 1) })}
          >
            <ChevronLeft aria-hidden />
            Newer
          </Button>
          <span className="text-sm text-muted-foreground tabular-nums">
            Page {pageIndex + 1} of {pageCount}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={pageIndex + 1 >= pageCount}
            onClick={() => update({ page: String(pageIndex + 1) })}
          >
            Older
            <ChevronRight aria-hidden />
          </Button>
        </nav>
      ) : null}

      <TransactionDetailsSheet
        isSidebarOpen={isSidebarOpen}
        setIsSidebarOpen={setIsSidebarOpen}
        selectedRow={selectedRow}
      />
    </>
  );
}

function AuditEventsTab() {
  const [actionFilter, setActionFilter] = useState<"ALL" | AuditActionType>(
    "ALL",
  );
  const [page, setPage] = useState(0);
  const pageSize = 50;

  const { data, isLoading, error } = trpc.auditLog.list.useQuery(
    {
      action: actionFilter === "ALL" ? undefined : actionFilter,
      page,
      pageSize,
    },
    { placeholderData: keepPreviousData, staleTime: 5000 },
  );

  if (error) return <ErrorPage message={error.message} />;

  const items = data?.items ?? [];
  const totalPages = data
    ? Math.max(1, Math.ceil(data.totalCount / pageSize))
    : 1;

  return (
    <>
      <div className="flex items-center gap-3 mb-4">
        <Label htmlFor="action-filter">Action</Label>
        <Select
          value={actionFilter}
          onValueChange={(v) => {
            setPage(0);
            setActionFilter(v as "ALL" | AuditActionType);
          }}
        >
          <SelectTrigger id="action-filter" className="w-52">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All actions</SelectItem>
            {ALL_ACTIONS.map((a) => (
              <SelectItem key={a} value={a}>
                {ACTION_LABELS[a].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {data && (
          <span className="text-sm text-muted-foreground ml-auto">
            {data.totalCount} entries
          </span>
        )}
      </div>

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-28">Time</TableHead>
              <TableHead>Actor</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Entity</TableHead>
              <TableHead className="w-20">Diff</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center py-10">
                  <Loading />
                </TableCell>
              </TableRow>
            ) : items.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={5}
                  className="text-center py-10 text-muted-foreground"
                >
                  No request changes yet.
                </TableCell>
              </TableRow>
            ) : (
              items.map((row) => <AuditExpandableRow key={row.id} row={row} />)
            )}
          </TableBody>
        </Table>
      </div>

      {data && totalPages > 1 && (
        <div className="flex items-center justify-end gap-2 mt-4">
          <Button
            variant="outline"
            size="sm"
            disabled={page === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
          >
            Previous
          </Button>
          <span className="text-sm text-muted-foreground">
            {page + 1} / {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page + 1 >= totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      )}
    </>
  );
}

export default function Activity() {
  const { data: session, isPending } = authClient.useSession();
  const isAdmin = session?.user.role === "admin";

  if (isPending) return <Loading />;

  return (
    <div className="min-h-screen bg-background py-3 p-6 md:p-8">
      <div className="mb-6">
        <div>
          <h1 className="text-3xl font-bold">Activity</h1>
          <p className="text-muted-foreground">
            {isAdmin
              ? "Who borrowed, returned or took what, newest first."
              : "What you've borrowed, returned or taken, newest first. Only you and the admins can see this."}
          </p>
        </div>
      </div>

      {isAdmin ? (
        <Tabs defaultValue="transactions">
          <TabsList className="mb-6">
            <TabsTrigger value="transactions">Loans and returns</TabsTrigger>
            <TabsTrigger value="audit-events">Request log</TabsTrigger>
          </TabsList>
          <TabsContent value="transactions">
            <TransactionsTab />
          </TabsContent>
          <TabsContent value="audit-events">
            <AuditEventsTab />
          </TabsContent>
        </Tabs>
      ) : (
        <TransactionsTab />
      )}
    </div>
  );
}
