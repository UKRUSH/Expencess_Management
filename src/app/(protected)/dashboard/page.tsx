import type { Metadata } from "next";
import { Suspense } from "react";
import { NoLedger } from "@/components/feedback/no-ledger";
import { PageSkeleton } from "@/components/feedback/page-skeleton";
import { PlannedFeature } from "@/components/feedback/planned-feature";
import { QuickAddButtons } from "@/components/finance/quick-add-buttons";
import { TransactionRow } from "@/components/finance/transaction-row";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { getLedgerContext } from "@/lib/finance/ledger-context";
import { listRecentTransactions } from "@/lib/finance/transactions";

export const metadata: Metadata = { title: "Dashboard" };

export default function DashboardPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <DashboardContent />
    </Suspense>
  );
}

async function DashboardContent() {
  const { user, active } = await getLedgerContext();
  if (!active) {
    return (
      <>
        <PageHeader title="Dashboard" />
        <NoLedger />
      </>
    );
  }
  const recent = await listRecentTransactions(user, active.id, 5);

  return (
    <>
      <PageHeader title="Dashboard" description={`${active.name} ledger`} />
      {active.archivedAt ? null : <QuickAddButtons />}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle>Recent activity</CardTitle>
        </CardHeader>
        {recent.length === 0 ? (
          <p className="px-5 pb-5 text-muted-foreground sm:px-6">Nothing recorded yet.</p>
        ) : (
          <ul className="divide-y divide-border border-t border-border">
            {recent.map((t) => (
              <TransactionRow key={t.id} transaction={t} />
            ))}
          </ul>
        )}
      </Card>
      <PlannedFeature
        part={8}
        title="Balance and totals"
        summary="The rest of the home screen arrives with Part 8."
        upcoming={[
          "Current ledger balance and this period's income, expenses and net cash flow",
          "Income vs expense trend and spending by category, each with a table view",
          "Account balances, and date presets (this month, last month, this year)",
        ]}
      />
    </>
  );
}
