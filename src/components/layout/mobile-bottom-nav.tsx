import { Suspense } from "react";
import { ActiveMobileNav } from "@/components/layout/active-nav";
import { MobileNavLinks } from "@/components/layout/nav-links";
import { MOBILE_NAV } from "@/lib/config/navigation";

/**
 * Phone/tablet bottom navigation: Home / History / Reports / More (spec §3.2).
 * Clears the home-indicator safe area and hides while a form field has focus,
 * so it never covers inputs above the on-screen keyboard (see globals.css).
 */
export function MobileBottomNav() {
  return (
    <nav
      aria-label="Main"
      data-mobile-nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
    >
      <Suspense fallback={<MobileNavLinks items={MOBILE_NAV} activeHref={null} />}>
        <ActiveMobileNav />
      </Suspense>
    </nav>
  );
}
