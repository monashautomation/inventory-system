import { Link } from "react-router-dom";
import { authClient } from "@/auth/client";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { ThemeToggle } from "@/components/sidebar/theme-toggle";
import { UserAvatar } from "@/components/user/UserAvatar";

/** Top-right of the shared top bar: notifications, theme, and you (opens your settings). */
export function AccountMenu() {
  const { data: session } = authClient.useSession();
  return (
    <div className="flex items-center gap-1">
      <NotificationBell />
      <ThemeToggle />
      <Link
        to="/settings"
        aria-label="Account settings"
        className="flex min-h-11 items-center gap-2 rounded-md px-1.5 text-sm text-foreground no-underline hover:bg-accent sm:px-2"
      >
        <UserAvatar name={session?.user.name} image={session?.user.image} size="sm" />
        <span className="hidden max-w-40 truncate md:inline">
          {session?.user.name ?? "Account"}
        </span>
      </Link>
    </div>
  );
}
