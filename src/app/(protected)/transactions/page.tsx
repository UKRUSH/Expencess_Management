import type { Metadata } from "next";
import { Suspense } from "react";
import { EmptyState } from "@/components/feedback/empty-state";
import { NoLedger } from "@/components/feedback/no-ledger";
import { PageSkeleton } from "@/components/feedback/page-skeleton";
import { PlannedFeature } from "@/components/feedback/planned-feature";
import { QuickAddButtons } from "@/components/finance/quick-add-buttons";
import { TransactionRow } from "@/components/finance/transaction-row";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { getLedgerContext } from "@/lib/finance/ledger-context";
import { listRecentTransactions } from "@/lib/finance/transactions";

export const metadata: Metadata = { title: "History" };

export default function TransactionsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <HistoryContent />
    </Suspense>
  );
}

async function HistoryContent() {
  const { user, active } = await getLedgerContext();
  if (!active) {
    return (
      <>
        <PageHeader title="History" />
        <NoLedger />
      </>
    );
  }
  const entries = await listRecentTransactions(user, active.id, 20);

  return (
    <>
      <PageHeader
        title="History"
        description={`${active.name} ledger · newest first`}
        actions={active.archivedAt ? null : <QuickAddButtons />}
      />
      {entries.length === 0 ? (
        <EmptyState title="No entries yet" description="Income and expenses you record will appear here, newest first." />
      ) : (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle>Latest entries</CardTitle>
          </CardHeader>
          <ul className="divide-y divide-border border-t border-border">
            {entries.map((t) => (
              <TransactionRow key={t.id} transaction={t} />
            ))}
          </ul>
        </Card>
      )}
      <PlannedFeature
        part={8}
        title="Search and filters"
        summary="Showing the latest 20 entries. Full history arrives with Part 8."
        upcoming={[
          "Search by title, notes or reference",
          "Filters for date range, type, account, category, amount and status",
          "Transfers in the same list, and load more",
          "CSV export of the filtered results (Part 9)",
        ]}
      />
    </>
  );
}
