import { ShoppingCartIcon } from "lucide-react";
import { AppSidebar as SharedSidebar } from "@monashautomation/ui/app-sidebar";
import { ScanItemButton } from "@/components/scan/scan-item-button";
import { RouterLink } from "@/components/sidebar/router-link";
import type { useNav } from "@/components/sidebar/use-nav";
import { useCart } from "@/contexts/cart-context";

/** Inventory's side menu: the shared MA side menu with Inventory's and Printing's places. */
export function AppSidebar({ nav }: { nav: ReturnType<typeof useNav> }) {
  const { itemCount } = useCart();
  return (
    <>
      <SharedSidebar
        link={RouterLink}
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
      />
      <ScanItemButton open={nav.scanOpen} onOpenChange={nav.setScanOpen} />
    </>
  );
}
