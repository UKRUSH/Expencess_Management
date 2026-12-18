import type { ReactNode } from "react";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { MobileBottomNav } from "@/components/layout/mobile-bottom-nav";
import { TopBar } from "@/components/layout/top-bar";

/**
 * Responsive application frame (spec §3.2, §13):
 * - 1024px+: collapsible sidebar + content.
 * - below 1024px: top bar + content + fixed bottom navigation.
 */
export function AppShell({
  children,
  accountSlot,
  ledgerSlot,
  profileSlot,
}: {
  children: ReactNode;
  accountSlot?: ReactNode;
  ledgerSlot?: ReactNode;
  profileSlot?: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh">
      <a
        href="#main-content"
        className="sr-only z-50 rounded-full bg-primary-solid px-4 py-2 font-semibold text-primary-solid-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to main content
      </a>
      <AppSidebar profileSlot={profileSlot} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar accountSlot={accountSlot} ledgerSlot={ledgerSlot} />
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 pt-6 pb-[calc(6rem+env(safe-area-inset-bottom))] focus:outline-none sm:px-6 lg:px-8 lg:pb-10"
        >
          {children}
        </main>
      </div>
      <MobileBottomNav />
    </div>
  );
}
