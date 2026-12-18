"use client";

import { usePathname } from "next/navigation";
import { MobileNavLinks, SidebarNavLinks } from "@/components/layout/nav-links";
import { activeNavHref, MOBILE_NAV, SIDEBAR_GROUPS } from "@/lib/config/navigation";

/*
 * usePathname suspends during prerender on routes with request-time params
 * (Cache Components). Callers must wrap these in <Suspense> with the matching
 * *NavLinks fallback (activeHref={null}).
 */

export function ActiveSidebarNav() {
  const pathname = usePathname();
  return (
    <SidebarNavLinks groups={SIDEBAR_GROUPS} activeHref={activeNavHref(pathname, "sidebar")} />
  );
}

export function ActiveMobileNav() {
  const pathname = usePathname();
  return <MobileNavLinks items={MOBILE_NAV} activeHref={activeNavHref(pathname, "mobile")} />;
}
