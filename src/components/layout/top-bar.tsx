import type { ReactNode } from "react";
import { Brand } from "@/components/layout/brand";
import { ThemeToggle } from "@/components/layout/theme-toggle";

/**
 * Sticky top bar: brand (phones), ledger selector, theme toggle and account
 * menu. On phones the ledger selector gets its own row (spec §3.2 phone
 * layout); on desktop it sits inline. The date range arrives in Part 8.
 */
export function TopBar({ accountSlot, ledgerSlot }: { accountSlot?: ReactNode; ledgerSlot?: ReactNode }) {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur">
      <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
        <Brand className="lg:hidden" />
        {ledgerSlot ? <div className="hidden lg:block">{ledgerSlot}</div> : null}
        <div className="ml-auto flex items-center gap-1">
          <ThemeToggle />
          {accountSlot}
        </div>
      </div>
      {ledgerSlot ? <div className="px-4 pb-3 sm:px-6 lg:hidden">{ledgerSlot}</div> : null}
    </header>
  );
}
