import { Suspense, type ReactNode } from "react";
import { PageSkeleton } from "@/components/feedback/page-skeleton";
import { AppShell } from "@/components/layout/app-shell";
import { LedgerSelector } from "@/components/layout/ledger-selector";
import { SidebarProfile } from "@/components/layout/sidebar-profile";
import { UserMenu } from "@/components/layout/user-menu";
import { getCurrentUser, requireUser } from "@/lib/auth/session";
import { getLedgerContext } from "@/lib/finance/ledger-context";

/**
 * Signed-in area (spec §7). The chrome (sidebar, nav) is static and loads
 * instantly. ALL page content is held behind <SignedIn>, which verifies the
 * session cookie and, in the database, that the user is active and the
 * session is current; otherwise it redirects to /login.
 * Pages and actions still verify again themselves before touching data, and
 * the database enforces RLS regardless: this gate is not the only check.
 */
export default function ProtectedLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell
      accountSlot={
        <Suspense fallback={<div className="size-11" aria-hidden="true" />}>
          <AccountMenu />
        </Suspense>
      }
      profileSlot={
        <Suspense fallback={<div className="h-13" aria-hidden="true" />}>
          <SidebarProfile />
        </Suspense>
      }
      ledgerSlot={
        <Suspense fallback={<div className="h-11 lg:w-60" aria-hidden="true" />}>
          <ActiveLedger />
        </Suspense>
      }
    >
      <Suspense fallback={<PageSkeleton />}>
        <SignedIn>{children}</SignedIn>
      </Suspense>
    </AppShell>
  );
}

async function SignedIn({ children }: { children: ReactNode }) {
  await requireUser();
  return children;
}

async function AccountMenu() {
  const user = await getCurrentUser();
  return user ? <UserMenu displayName={user.displayName} email={user.email} /> : null;
}

async function ActiveLedger() {
  if (!(await getCurrentUser())) return null;
  const { ledgers, active } = await getLedgerContext();
  return active ? <LedgerSelector ledgers={ledgers} activeId={active.id} /> : null;
}
