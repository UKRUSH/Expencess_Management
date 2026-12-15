import type { Metadata } from "next";
import { Suspense } from "react";
import { AccountsManager } from "@/app/(protected)/accounts/accounts-manager";
import { NoLedger } from "@/components/feedback/no-ledger";
import { PageSkeleton } from "@/components/feedback/page-skeleton";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { todayLocalDate } from "@/lib/dates";
import { getLedgerContext } from "@/lib/finance/ledger-context";
import { listAccounts } from "@/lib/finance/setup";

export const metadata: Metadata = { title: "Accounts" };

export default function AccountsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AccountsContent />
    </Suspense>
  );
}

async function AccountsContent() {
  const { user, active } = await getLedgerContext();
  if (!active) {
    return (
      <>
        <PageHeader title="Accounts" />
        <NoLedger />
      </>
    );
  }
  const accounts = await listAccounts(user, active.id);
  const readOnly = active.archivedAt !== null;

  return (
    <>
      <PageHeader title="Accounts" description={`${active.name} ledger · where its money is kept`} />
      {readOnly ? <Alert>This ledger is archived. It can be viewed but not changed.</Alert> : null}
      <AccountsManager ledgerId={active.id} accounts={accounts} today={todayLocalDate()} readOnly={readOnly} />
    </>
  );
}
