/**
 * Presentational nav lists shared by the server fallbacks and the client
 * components that know the current path. No "use client": it renders in either.
 */
import Link from "next/link";
import type { NavItem } from "@/lib/config/navigation";
import { cn } from "@/lib/utils";

interface NavLinksProps {
  items: readonly NavItem[];
  activeHref: string | null;
}

export function SidebarNavLinks({ items, activeHref }: NavLinksProps) {
  return (
    <ul className="flex flex-col gap-1">
      {items.map(({ href, label, icon: Icon }) => {
        const active = href === activeHref;
        return (
          <li key={href}>
            <Link
              href={href}
              title={label}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-11 items-center gap-3 rounded-full px-4 text-sm font-medium text-sidebar-foreground transition-colors",
                "hover:bg-sidebar-accent hover:text-primary-text",
                "sidebar-collapsed:justify-center sidebar-collapsed:px-0",
                active && "bg-sidebar-accent font-semibold text-primary-text",
              )}
            >
              <Icon className="size-5 shrink-0" aria-hidden="true" />
              <span className="sidebar-collapsed:sr-only">{label}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function MobileNavLinks({ items, activeHref }: NavLinksProps) {
  return (
    <ul className="grid grid-cols-4">
      {items.map(({ href, label, icon: Icon }) => {
        const active = href === activeHref;
        return (
          <li key={href}>
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-14 flex-col items-center justify-center gap-1 px-1 text-xs font-medium text-muted-foreground",
                active && "font-semibold text-primary-text",
              )}
            >
              <Icon className="size-6" aria-hidden="true" />
              <span>{label}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
