import type { Metadata } from "next";
import { Suspense } from "react";
import { NoLedger } from "@/components/feedback/no-ledger";
import { PageSkeleton } from "@/components/feedback/page-skeleton";
import { TransactionForm } from "@/components/finance/transaction-form";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { SegmentedLinks } from "@/components/ui/segmented-links";
import { todayLocalDate } from "@/lib/dates";
import { getLedgerContext } from "@/lib/finance/ledger-context";
import { getEntryFormData } from "@/lib/finance/transactions";
import type { TransactionType } from "@/types/domain";

export const metadata: Metadata = { title: "Add entry" };

export default function NewTransactionPage({ searchParams }: PageProps<"/transactions/new">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewTransactionContent searchParams={searchParams} />
    </Suspense>
  );
}

async function NewTransactionContent({ searchParams }: { searchParams: PageProps<"/transactions/new">["searchParams"] }) {
  const type: TransactionType = (await searchParams).type === "income" ? "income" : "expense";
  const { user, active } = await getLedgerContext();
  const title = type === "income" ? "Add income" : "Add expense";
  if (!active) {
    return (
      <>
        <PageHeader title={title} />
        <NoLedger />
      </>
    );
  }
  if (active.archivedAt) {
    return (
      <>
        <PageHeader title={title} description={`${active.name} ledger`} />
        <Alert>This ledger is archived. New entries can&apos;t be added to it.</Alert>
      </>
    );
  }

  const data = await getEntryFormData(user, active.id, type);
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-5">
      <PageHeader title={title} description={`Recording in the ${active.name} ledger`} />
      <SegmentedLinks
        label="Entry type"
        segments={[
          { href: "/transactions/new?type=expense", label: "Expense", active: type === "expense" },
          { href: "/transactions/new?type=income", label: "Income", active: type === "income" },
        ]}
      />
      <TransactionForm
        key={`${active.id}:${type}`}
        type={type}
        ledgerId={active.id}
        accounts={data.accounts}
        categories={data.categories}
        defaultAccountId={data.defaultAccountId}
        today={todayLocalDate()}
        cancelHref="/transactions"
      />
    </div>
  );
}
