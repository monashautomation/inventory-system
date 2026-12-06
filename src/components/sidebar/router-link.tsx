import { Link } from "react-router-dom";
import type { AppSidebarLinkProps } from "@monashautomation/ui/app-sidebar";

/** The shared side menu's links, routed client-side by react-router. */
export function RouterLink({ href, children, ...props }: AppSidebarLinkProps) {
  return (
    <Link to={href} {...props}>
      {children}
    </Link>
  );
}
