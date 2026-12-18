import Link from "next/link";
import { getCurrentUser } from "@/lib/auth/session";

/** Sidebar footer card: who is signed in, linking to Settings. Avatar only when the sidebar is collapsed. */
export async function SidebarProfile() {
  const user = await getCurrentUser();
  if (!user) return null;
  const name = user.displayName && user.displayName !== user.email ? user.displayName : "";
  const initial = (name || user.email).trim().charAt(0).toUpperCase() || "?";
  return (
    <Link
      href="/settings"
      title="Your profile and settings"
      className="flex items-center gap-3 rounded-xl p-2 transition-colors hover:bg-sidebar-accent/70 sidebar-collapsed:justify-center sidebar-collapsed:p-1"
    >
      <span className="avatar-ring grid size-9 shrink-0 place-items-center rounded-full text-sm font-bold" aria-hidden="true">
        {initial}
      </span>
      <span className="flex min-w-0 flex-col sidebar-collapsed:sr-only">
        <span className="truncate text-sm font-semibold">{name || "Your profile"}</span>
        <span className="truncate text-xs text-muted-foreground">{user.email}</span>
      </span>
    </Link>
  );
}
