import { ShoppingCartIcon } from "lucide-react";
import { AppSidebar as SharedSidebar } from "@monashautomation/ui/app-sidebar";
import { useSidebar } from "@monashautomation/ui/sidebar";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { ScanItemButton } from "@/components/scan/scan-item-button";
import { RouterLink } from "@/components/sidebar/router-link";
import { ThemeToggle } from "@/components/sidebar/theme-toggle";
import type { useNav } from "@/components/sidebar/use-nav";
import { WorkspaceSwitcher } from "@/components/sidebar/workspace-switcher";
import { UserAvatar } from "@/components/user/UserAvatar";
import { useCart } from "@/contexts/cart-context";

/** Inventory's side menu: the shared MA side menu with Inventory's and Printing's places. */
export function AppSidebar({ nav }: { nav: ReturnType<typeof useNav> }) {
  const { itemCount } = useCart();
  const { session } = nav;
  const { isMobile, setOpenMobile } = useSidebar();

  return (
    <>
      <SharedSidebar
        homeHref="/dashboard"
        link={RouterLink}
        switcher={
          <WorkspaceSwitcher
            current={nav.workspace}
            onNavigate={() => isMobile && setOpenMobile(false)}
          />
        }
        primaryAction={nav.primary}
        groups={[
          { items: nav.daily },
          { label: "More", collapsible: true, items: nav.more },
          ...(nav.isAdmin ? [{ label: "Admin", items: nav.admin }] : []),
        ]}
        footerItems={
          nav.workspace === "inventory"
            ? [
                {
                  label: "Cart",
                  href: "/cart",
                  icon: <ShoppingCartIcon />,
                  active: nav.pathname === "/cart",
                  count: itemCount,
                  attention: itemCount > 0,
                },
              ]
            : []
        }
        account={{
          name: session?.user.name ?? "Account",
          href: "/settings",
          avatar: (
            <UserAvatar
              name={session?.user.name}
              image={session?.user.image}
              size="sm"
            />
          ),
        }}
        accountActions={
          <>
            <NotificationBell />
            <ThemeToggle />
          </>
        }
      />
      <ScanItemButton open={nav.scanOpen} onOpenChange={nav.setScanOpen} />
    </>
  );
}
