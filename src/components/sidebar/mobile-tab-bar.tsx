import { AppTabBar } from "@monashautomation/ui/app-sidebar";
import { RouterLink } from "@/components/sidebar/router-link";
import type { useNav } from "@/components/sidebar/use-nav";
import { PRINTING_ROUTES } from "@/lib/printingRoutes";

/** Phone bottom bar: three daily places, the primary action (Scan or New print) and More. */
export function MobileTabBar({ nav }: { nav: ReturnType<typeof useNav> }) {
  return (
    <AppTabBar
      tabs={nav.tabs}
      primaryAction={nav.primary}
      link={RouterLink}
      // The camera wall is full-screen.
      hidden={nav.pathname === PRINTING_ROUTES.cameras}
    />
  );
}
