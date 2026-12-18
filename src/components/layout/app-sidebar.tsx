import { Suspense, type ReactNode } from "react";
import { ActiveSidebarNav } from "@/components/layout/active-nav";
import { Brand } from "@/components/layout/brand";
import { SidebarNavLinks } from "@/components/layout/nav-links";
import { SidebarCollapseButton } from "@/components/layout/sidebar-collapse-button";
import { SIDEBAR_GROUPS } from "@/lib/config/navigation";

/** Desktop (lg+) collapsible sidebar (spec §3.2). Hidden on phones and tablets. */
export function AppSidebar({ profileSlot }: { profileSlot?: ReactNode }) {
  return (
    <aside
      id="app-sidebar"
      className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 lg:flex sidebar-collapsed:w-20"
    >
      <div className="flex h-16 items-center px-4 sidebar-collapsed:justify-center sidebar-collapsed:px-0">
        <Brand collapsible tagline="Income, expenses and reports" />
      </div>

      <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto px-3 pt-3 pb-4">
        <Suspense fallback={<SidebarNavLinks groups={SIDEBAR_GROUPS} activeHref={null} />}>
          <ActiveSidebarNav />
        </Suspense>
      </nav>

      <div className="flex flex-col gap-2 border-t border-sidebar-border p-3">
        {profileSlot}
        <div className="flex justify-end sidebar-collapsed:justify-center">
          <SidebarCollapseButton />
        </div>
      </div>
    </aside>
  );
}
