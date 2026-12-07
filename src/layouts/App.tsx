import { isPrintingPath } from "@/lib/printingRoutes";
import { useWorkspaceBranding } from "@/hooks/use-workspace-branding";
import { useEffect, useState } from "react";
import { useParams, useLocation, Link, Outlet } from "react-router-dom";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@monashautomation/ui/breadcrumb";
import { AppSidebarLayout } from "@monashautomation/ui/app-sidebar";
import { AccountMenu } from "@/components/sidebar/account-menu";
import { AppSidebar } from "@/components/sidebar/app-sidebar";
import { MobileTabBar } from "@/components/sidebar/mobile-tab-bar";
import { useNav } from "@/components/sidebar/use-nav";
import { WorkspaceSwitcher } from "@/components/sidebar/workspace-switcher";
import { WORKSPACES } from "@/lib/workspaces";
import { OutageBanner } from "@/components/OutageBanner";
import { WhatsNewDialog } from "@/components/whats-new/WhatsNewDialog";

interface Location {
  id: string;
  name: string;
  parentId: string | null;
}

// You can replace this with an actual API call
function fetchLocation(id: string): Promise<Location> {
  const mock: Record<string, Location> = {
    unit1: { id: "unit1", name: "Unit 1", parentId: "bay1" }, // Unit 1 is child of Bay 1
    bay1: { id: "bay1", name: "Bay 1", parentId: "shelf1" }, // Bay 1 is child of Shelf 1
    shelf1: { id: "shelf1", name: "Shelf 1", parentId: "systemsoffice" }, // Shelf 1 is child of Systems Office
    systemsoffice: {
      id: "systemsoffice",
      name: "Systems Office",
      parentId: null,
    },
  };
  const location = mock[id];
  if (!location) {
    return Promise.reject(new Error(`Location with id "${id}" not found`));
  }

  return Promise.resolve(location);
}

// Recursive loader
async function loadBreadcrumbTrail(id: string): Promise<Location[]> {
  const trail: Location[] = [];
  let currentId: string | null = id;

  while (currentId) {
    const loc = await fetchLocation(currentId);
    trail.unshift(loc); // Add to the start (root first)
    currentId = loc.parentId;
  }

  return trail;
}

export default function Layout() {
  const { locationId } = useParams();
  const { pathname } = useLocation();
  useWorkspaceBranding(isPrintingPath(pathname) ? "printing" : "inventory");
  const nav = useNav();
  const [breadcrumbTrail, setBreadcrumbTrail] = useState<Location[] | null>(
    null,
  );
  useEffect(() => {
    if (locationId) {
      loadBreadcrumbTrail(locationId)
        .then(setBreadcrumbTrail)
        .catch((error) => {
          console.error("Failed to fetch location:", error);
        });
    } else {
      setBreadcrumbTrail(null);
    }
  }, [locationId]);

  return (
    <div className="flex min-h-screen flex-col">
      <WhatsNewDialog />
      <AppSidebarLayout
        appName={WORKSPACES[nav.workspace].label}
        appHref="/dashboard"
        appMenu={<WorkspaceSwitcher current={nav.workspace} />}
        helpHref="https://tickets.monashautomation.com"
        user={<AccountMenu />}
        sidebar={<AppSidebar nav={nav} />}
        tabBar={<MobileTabBar nav={nav} />}
        banner={<OutageBanner />}
        crumbs={
          // Only when there's a trail: an empty row is just a gap above the page.
          breadcrumbTrail?.length ? (
            <Breadcrumb>
              <BreadcrumbList>
                {breadcrumbTrail?.map((loc, idx) => (
                  <div key={loc.id} className="flex items-center">
                    <BreadcrumbSeparator />
                    <BreadcrumbItem>
                      {idx === breadcrumbTrail.length - 1 ? (
                        <BreadcrumbPage>{loc.name}</BreadcrumbPage>
                      ) : (
                        <BreadcrumbLink asChild>
                          <Link to={`/${loc.id}`}>{loc.name}</Link>
                        </BreadcrumbLink>
                      )}
                    </BreadcrumbItem>
                  </div>
                ))}
              </BreadcrumbList>
            </Breadcrumb>
          ) : undefined
        }
        apps={
          // The dashboard's app switcher (script in index.html): an Apps menu of the
          // person's own apps, or this All apps link if the dashboard doesn't answer.
          <ma-app-switcher className="text-sm">
            <a
              href="https://dash.monashautomation.com/apps"
              className="text-sm text-muted-foreground hover:text-foreground"
            >
              All apps
            </a>
          </ma-app-switcher>
        }
      >
        <Outlet />
      </AppSidebarLayout>
    </div>
  );
}
