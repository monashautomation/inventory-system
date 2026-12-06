import { useLocation } from "react-router-dom";
import { ScanLine } from "lucide-react";
import { useState } from "react";
import type {
  AppSidebarAction,
  AppSidebarItem,
} from "@monashautomation/ui/app-sidebar";
import { authClient } from "@/auth/client";
import { trpc } from "@/client/trpc";
import {
  NAV,
  isNavActive,
  type NavItem,
} from "@/components/sidebar/nav-config";
import { isPrintingPath } from "@/lib/printingRoutes";
import type { Workspace } from "@/lib/workspaces";

/**
 * Inventory's and Printing's menu, as items for the shared side menu and phone tab bar:
 * which workspace you're in, what's active, live counts, and the primary action.
 */
export function useNav() {
  const { pathname } = useLocation();
  const { data: session } = authClient.useSession();
  const isAdmin = session?.user.role === "admin";
  const workspace: Workspace = isPrintingPath(pathname)
    ? "printing"
    : "inventory";
  const nav = NAV[workspace];
  const [scanOpen, setScanOpen] = useState(false);

  const { data: pendingRequestCount } =
    trpc.consumableRequest.pendingCount.useQuery(undefined, {
      enabled: isAdmin,
      refetchInterval: 30000,
    });
  const { data: myPendingData } =
    trpc.consumableRequest.myPendingCount.useQuery(undefined, {
      refetchInterval: 60000,
    });
  const counts = {
    pendingRequests: pendingRequestCount ?? 0,
    myRequests: myPendingData?.count ?? 0,
  };

  const item = (i: NavItem): AppSidebarItem => ({
    label: i.title,
    href: i.url,
    icon: <i.icon />,
    active: isNavActive(pathname, i),
    count: i.badge ? counts[i.badge] : 0,
  });

  const primary: AppSidebarAction =
    nav.primary.kind === "scan"
      ? {
          label: nav.primary.label,
          icon: <ScanLine />,
          onClick: () => setScanOpen(true),
        }
      : {
          label: nav.primary.label,
          icon: <nav.primary.icon />,
          href: nav.primary.url,
        };

  return {
    session,
    isAdmin,
    workspace,
    pathname,
    primary,
    scanOpen,
    setScanOpen,
    daily: nav.daily.map(item),
    more: nav.more.map(item),
    admin: nav.admin.map(item),
    tabs: nav.tabs.map(item),
  };
}
