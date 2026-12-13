"use client";

import { Link, useSearchParams } from "react-router-dom";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@monashautomation/ui/tabs";
import { authClient } from "@/auth/client";
import { trpc } from "@/client/trpc";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@monashautomation/ui/card";
import { UserAvatar } from "@/components/user/UserAvatar";
import { Badge } from "@monashautomation/ui/badge";
import { Button } from "@monashautomation/ui/button";
import { Skeleton } from "@monashautomation/ui/skeleton";
import { StatusBadge } from "@monashautomation/ui/status-badge";
import { RequestStatus } from "@/components/request-status";
import { ChartBarDynamic } from "@/components/charts/dynamic-charts";
import { ItemLink } from "@/components/item-link";
import {
  formatDate,
  formatDaysAgo,
  MOVEMENT_LABEL,
  MOVEMENT_TONE,
  movementKind,
  plural,
} from "@/lib/format";

import {
  AlertTriangle,
  Archive,
  ArrowRightToLine,
  ChevronRight,
  Clock,
  PackageSearch,
  ShoppingBag,
  ShoppingCart,
} from "lucide-react";

function StatCard({
  title,
  value,
  icon: Icon,
  to,
  highlight,
}: {
  title: string;
  value: string | number;
  icon: React.ElementType;
  to: string;
  highlight?: string;
}) {
  return (
    <Link
      to={to}
      className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Card className="h-full transition-colors hover:bg-accent">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium">{title}</CardTitle>
          <Icon
            className={cn("h-4 w-4 text-muted-foreground", highlight)}
            aria-hidden
          />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold tabular-nums">{value}</div>
        </CardContent>
      </Card>
    </Link>
  );
}

function ViewAllLink({
  to,
  label = "View all",
}: {
  to: string;
  label?: string;
}) {
  return (
    <Button variant="ghost" size="sm" asChild>
      <Link to={to} className="flex items-center gap-1 text-xs">
        {label} <ChevronRight className="h-3 w-3" aria-hidden />
      </Link>
    </Button>
  );
}

/** A titled card holding a short list, with a link to the full page. */
function ListCard({
  title,
  link,
  children,
}: {
  title: React.ReactNode;
  link?: { to: string; label?: string };
  children: React.ReactNode;
}) {
  return (
    <Card className="min-w-0">
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
        <CardTitle className="text-base">{title}</CardTitle>
        {link ? <ViewAllLink to={link.to} label={link.label} /> : null}
      </CardHeader>
      <CardContent className="px-0 pb-2">{children}</CardContent>
    </Card>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-2 px-6 pb-4" aria-label="Loading">
      <Skeleton className="h-5 w-3/4" />
      <Skeleton className="h-5 w-2/3" />
      <Skeleton className="h-5 w-1/2" />
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-6 pb-4 text-sm text-muted-foreground">{children}</p>;
}

function Row({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-6 py-2">
      {children}
    </li>
  );
}

function MyRequestsCard() {
  const { data, isLoading } = trpc.consumableRequest.listMine.useQuery({
    page: 0,
    pageSize: 5,
  });

  return (
    <ListCard title="My requests" link={{ to: "/my-requests" }}>
      {isLoading ? (
        <ListSkeleton />
      ) : !data?.items.length ? (
        <Empty>
          No requests. When a consumable runs low, ask for more from{" "}
          <Link to="/consumables" className="text-link hover:underline">
            Consumables
          </Link>
          .
        </Empty>
      ) : (
        <ul className="divide-y divide-border">
          {data.items.map((req) => (
            <Row key={req.id}>
              <span className="min-w-0 flex-1">
                {req.consumable.item ? (
                  <ItemLink
                    id={req.consumable.item.id}
                    name={req.consumable.item.name}
                    className="block truncate"
                  />
                ) : (
                  "Removed item"
                )}
                <span className="block text-xs text-muted-foreground">
                  {req.quantity} asked for on {formatDate(req.createdAt)}
                </span>
              </span>
              <RequestStatus status={req.status} />
            </Row>
          ))}
        </ul>
      )}
    </ListCard>
  );
}

function MyLoansCard() {
  const { data: loans, isLoading } =
    trpc.itemRecord.getUserLoanedItems.useQuery();

  return (
    <ListCard
      title={loans?.length ? `My loans (${loans.length})` : "My loans"}
      link={
        loans?.length ? { to: "/checkin", label: "Return items" } : undefined
      }
    >
      {isLoading ? (
        <ListSkeleton />
      ) : !loans?.length ? (
        <Empty>
          Nothing on loan.{" "}
          <Link to="/assets" className="text-link hover:underline">
            Browse assets
          </Link>{" "}
          to borrow something.
        </Empty>
      ) : (
        <ul className="divide-y divide-border">
          {loans.map((loan) => (
            <Row key={loan.id}>
              <span className="min-w-0 flex-1">
                <ItemLink
                  id={loan.itemId}
                  name={loan.item.name}
                  className="block truncate"
                />
                <span className="block text-xs text-muted-foreground">
                  <span className="font-mono">{loan.item.serial}</span> ·
                  borrowed {formatDaysAgo(loan.createdAt)}
                </span>
              </span>
            </Row>
          ))}
        </ul>
      )}
    </ListCard>
  );
}

function AdminPendingRequestsCard() {
  const utils = trpc.useUtils();
  const { data, isLoading } = trpc.consumableRequest.list.useQuery({
    status: "PENDING",
    page: 0,
    pageSize: 5,
  });

  const updateMut = trpc.consumableRequest.updateStatus.useMutation({
    onSuccess: () => {
      toast.success("Marked as ordered.");
      void utils.consumableRequest.list.invalidate();
      void utils.consumableRequest.pendingCount.invalidate();
      void utils.dashboard.getRequestStatusCounts.invalidate();
    },
    onError: (e) =>
      toast.error("Could not mark it as ordered.", { description: e.message }),
  });

  const total = data?.totalCount ?? 0;

  return (
    <ListCard
      title={total > 0 ? `Pending requests (${total})` : "Pending requests"}
      link={{ to: "/consumables/requests" }}
    >
      {isLoading ? (
        <ListSkeleton />
      ) : !data?.items.length ? (
        <Empty>No pending requests. New ones show up here.</Empty>
      ) : (
        <ul className="divide-y divide-border">
          {data.items.map((req) => (
            <Row key={req.id}>
              <span className="min-w-0 flex-1">
                {req.consumable.item ? (
                  <ItemLink
                    id={req.consumable.item.id}
                    name={req.consumable.item.name}
                    className="block truncate"
                  />
                ) : (
                  "Removed item"
                )}
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <UserAvatar
                    name={req.requestedBy.name}
                    image={req.requestedBy.image}
                    size="sm"
                  />
                  {req.requestedBy.name} wants {req.quantity}
                </span>
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={updateMut.isPending}
                onClick={() =>
                  updateMut.mutate({ id: req.id, status: "ORDERED" })
                }
              >
                Mark ordered
              </Button>
            </Row>
          ))}
        </ul>
      )}
    </ListCard>
  );
}

function LowStockCard() {
  const { data: items, isLoading } =
    trpc.dashboard.getLowStockConsumables.useQuery();

  return (
    <ListCard
      title={
        <span className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-warning" aria-hidden />
          Low stock
        </span>
      }
      link={{ to: "/consumables", label: "Consumables" }}
    >
      {isLoading ? (
        <ListSkeleton />
      ) : !items?.length ? (
        <Empty>Everything is above its reorder level.</Empty>
      ) : (
        <ul className="divide-y divide-border">
          {items.map((c) => (
            <Row key={c.id}>
              <span className="min-w-0 flex-1">
                {c.item ? (
                  <ItemLink
                    id={c.item.id}
                    name={c.item.name}
                    className="block truncate"
                  />
                ) : (
                  "Removed item"
                )}
              </span>
              <StatusBadge tone={c.available === 0 ? "danger" : "warning"}>
                {c.available === 0
                  ? "Out of stock"
                  : `${c.available} left (reorder at ${c.minStock})`}
              </StatusBadge>
            </Row>
          ))}
        </ul>
      )}
    </ListCard>
  );
}

/** The latest loans, returns and takes, so admins see what moved. */
function RecentMovementsCard() {
  const { data, isLoading } = trpc.itemRecord.list.useQuery({
    page: 0,
    pageSize: 6,
  });

  return (
    <ListCard title="Recent loans and returns" link={{ to: "/activity" }}>
      {isLoading ? (
        <ListSkeleton />
      ) : !data?.transactions.length ? (
        <Empty>Nothing borrowed or returned yet.</Empty>
      ) : (
        <ul className="divide-y divide-border">
          {data.transactions.map((row) => {
            const kind = movementKind(row);
            return (
              <Row key={row.id}>
                <span className="min-w-0 flex-1">
                  <ItemLink
                    id={row.item.id}
                    name={row.item.name}
                    className="block truncate"
                  />
                  <span className="block truncate text-xs text-muted-foreground">
                    {row.actionBy.name} · {formatDaysAgo(row.createdAt)}
                  </span>
                </span>
                <StatusBadge tone={MOVEMENT_TONE[kind]}>
                  {MOVEMENT_LABEL[kind]}
                </StatusBadge>
              </Row>
            );
          })}
        </ul>
      )}
    </ListCard>
  );
}

export const formatConsumableTotalCost = (totalCost: number): string =>
  `$${totalCost.toFixed(2)}`;

export default function Dashboard() {
  const { data: session } = authClient.useSession();
  const isAdmin = session?.user.role === "admin";
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get("tab") === "admin" ? "admin" : "home";
  const changeTab = (value: string) =>
    setSearchParams(value === "admin" ? { tab: "admin" } : {}, {
      replace: true,
    });

  const { data: myPending } = trpc.consumableRequest.myPendingCount.useQuery();
  const { data: loans } = trpc.itemRecord.getUserLoanedItems.useQuery();

  const { data: statusCounts } = trpc.dashboard.getRequestStatusCounts.useQuery(
    undefined,
    { enabled: isAdmin },
  );
  const { data: inventoryStats } = trpc.dashboard.getItemStatusStats.useQuery(
    undefined,
    { enabled: isAdmin },
  );
  const { data: inventoryByLocation } =
    trpc.dashboard.getInventoryByLocation.useQuery(undefined, {
      enabled: isAdmin,
    });

  const homeContent = (
    <>
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        {[
          {
            label: "Borrow equipment",
            hint: "Find it in Assets",
            to: "/assets",
            icon: ShoppingCart,
          },
          {
            label: "Return equipment",
            hint: loans?.length
              ? `${plural(loans.length, "item")} on loan`
              : "Nothing on loan",
            to: "/checkin",
            icon: ArrowRightToLine,
          },
          {
            label: "Request consumables",
            hint: myPending?.count
              ? `${plural(myPending.count, "request")} pending`
              : "Ask for more when stock is low",
            to: "/consumables",
            icon: ShoppingBag,
          },
        ].map((q) => (
          <Link
            key={q.to}
            to={q.to}
            className="min-w-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Card className="h-full transition-colors hover:bg-accent">
              <CardContent className="flex items-center gap-3 p-4">
                <q.icon
                  className="h-5 w-5 shrink-0 text-muted-foreground"
                  aria-hidden
                />
                <div className="min-w-0">
                  <div className="font-medium">{q.label}</div>
                  <div className="text-sm text-muted-foreground">{q.hint}</div>
                </div>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>

      <div className="mb-8 grid gap-4 md:grid-cols-2">
        <MyLoansCard />
        <MyRequestsCard />
      </div>
    </>
  );

  return (
    <div className="min-w-0">
      <div className="p-4 md:p-8">
        <div className="mb-8">
          <h1 className="text-3xl font-bold">Home</h1>
          {session?.user.name && (
            <p className="text-muted-foreground">
              Welcome back, {session.user.name}.
            </p>
          )}
        </div>

        {isAdmin ? (
          <Tabs value={tab} onValueChange={changeTab}>
            <TabsList className="mb-6">
              <TabsTrigger value="home">Home</TabsTrigger>
              <TabsTrigger value="admin">
                Admin overview
                {statusCounts?.PENDING ? (
                  <Badge variant="warning" className="ml-2">
                    {statusCounts.PENDING}
                  </Badge>
                ) : null}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="home">{homeContent}</TabsContent>
            <TabsContent value="admin">
              <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
                <StatCard
                  title="Pending requests"
                  value={statusCounts?.PENDING ?? 0}
                  icon={Clock}
                  to="/consumables/requests"
                  highlight={statusCounts?.PENDING ? "text-warning" : undefined}
                />
                <StatCard
                  title="Ordered"
                  value={statusCounts?.ORDERED ?? 0}
                  icon={ShoppingBag}
                  to="/consumables/requests"
                />
                <StatCard
                  title="Items"
                  value={inventoryStats?.total ?? 0}
                  icon={Archive}
                  to="/assets"
                />
                <StatCard
                  title="Consumables in stock"
                  value={inventoryStats?.available ?? 0}
                  icon={PackageSearch}
                  to="/consumables"
                />
              </div>

              <div className="mb-4 grid gap-4 md:grid-cols-2">
                <AdminPendingRequestsCard />
                <LowStockCard />
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <RecentMovementsCard />
                <Card className="min-w-0">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">
                      Items by location
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ChartBarDynamic
                      data={inventoryByLocation ?? []}
                      dataKey="itemCount"
                      nameKey="locationName"
                      color="var(--chart-1)"
                    />
                  </CardContent>
                </Card>
              </div>
            </TabsContent>
          </Tabs>
        ) : (
          homeContent
        )}
      </div>
    </div>
  );
}
