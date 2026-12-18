/**
 * Presentational nav lists shared by the server fallbacks and the client
 * components that know the current path. No "use client": it renders in either.
 */
import Link from "next/link";
import type { NavGroup, NavItem } from "@/lib/config/navigation";
import { cn } from "@/lib/utils";

export function SidebarNavLinks({ groups, activeHref }: { groups: readonly NavGroup[]; activeHref: string | null }) {
  return (
    <div className="flex flex-col gap-5 sidebar-collapsed:gap-3">
      {groups.map((group, index) => (
        <div key={group.label} className="flex flex-col gap-1">
          <p className="px-3 pb-1 text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-muted-foreground sidebar-collapsed:sr-only">
            {group.label}
          </p>
          {index > 0 ? (
            <span className="mx-auto mb-2 hidden h-px w-8 bg-sidebar-border sidebar-collapsed:block" aria-hidden="true" />
          ) : null}
          <ul className="flex flex-col gap-1">
            {group.items.map(({ href, label, icon: Icon }) => {
              const active = href === activeHref;
              return (
                <li key={href}>
                  <Link
                    href={href}
                    title={label}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group/nav relative flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium text-sidebar-foreground transition-colors",
                      "hover:bg-sidebar-accent/70",
                      "sidebar-collapsed:justify-center sidebar-collapsed:px-0",
                      active && "bg-primary-solid/10 font-semibold text-primary-text hover:bg-primary-solid/15 dark:bg-primary-solid/20",
                    )}
                  >
                    {/* Active marker: a short bar on the left edge. */}
                    <span
                      aria-hidden="true"
                      className={cn(
                        "absolute top-1/2 left-0 h-5 w-1 -translate-y-1/2 rounded-r-full bg-primary-solid transition-opacity",
                        active ? "opacity-100" : "opacity-0",
                      )}
                    />
                    <span
                      className={cn(
                        "grid size-8 shrink-0 place-items-center rounded-lg transition-colors",
                        active
                          ? "bg-primary-solid text-primary-solid-foreground shadow-sm"
                          : "text-muted-foreground group-hover/nav:text-primary-text",
                      )}
                      aria-hidden="true"
                    >
                      <Icon className="size-[1.125rem]" />
                    </span>
                    <span className="sidebar-collapsed:sr-only">{label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function MobileNavLinks({ items, activeHref }: { items: readonly NavItem[]; activeHref: string | null }) {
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
                "flex min-h-16 flex-col items-center justify-center gap-1 px-1 text-xs font-medium text-muted-foreground transition-colors",
                active && "font-semibold text-primary-text",
              )}
            >
              {/* Active tab: a soft pill behind the icon. */}
              <span
                className={cn(
                  "grid h-8 w-14 place-items-center rounded-full transition-colors",
                  active ? "bg-primary-solid/12 dark:bg-primary-solid/25" : "bg-transparent",
                )}
                aria-hidden="true"
              >
                <Icon className="size-[1.375rem]" />
              </span>
              <span>{label}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
