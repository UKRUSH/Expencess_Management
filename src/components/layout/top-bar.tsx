import type { ReactNode } from "react";
import { Brand } from "@/components/layout/brand";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { TopSearch } from "@/components/layout/top-search";

/**
 * Sticky top bar: brand (phones), ledger selector, search (desktop), theme
 * toggle and account menu. On phones the ledger selector gets its own row
 * (spec §3.2 phone layout); on desktop it sits inline.
 */
export function TopBar({ accountSlot, ledgerSlot }: { accountSlot?: ReactNode; ledgerSlot?: ReactNode }) {
  return (
    <header className="top-bar sticky top-0 z-30 border-b border-border pt-[env(safe-area-inset-top)]">
      <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:gap-4 lg:px-8">
        <Brand className="lg:hidden" />
        {ledgerSlot ? <div className="hidden shrink-0 lg:block">{ledgerSlot}</div> : null}
        <div className="hidden min-w-0 flex-1 justify-center lg:flex">
          <TopSearch className="max-w-md" />
        </div>
        <div className="ml-auto flex items-center gap-1 lg:ml-0">
          <ThemeToggle />
          <span className="mx-1 hidden h-6 w-px bg-border sm:block" aria-hidden="true" />
          {accountSlot}
        </div>
      </div>
      {ledgerSlot ? <div className="px-4 pb-3 sm:px-6 lg:hidden">{ledgerSlot}</div> : null}
    </header>
  );
}
