import type { Metadata } from "next";
import { Suspense } from "react";
import { NoLedger } from "@/components/feedback/no-ledger";
import { PageSkeleton } from "@/components/feedback/page-skeleton";
import { TransferForm } from "@/components/finance/transfer-form";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { todayLocalDate } from "@/lib/dates";
import { getLedgerContext } from "@/lib/finance/ledger-context";
import { getTransferFormData } from "@/lib/finance/transfers";

export const metadata: Metadata = { title: "New transfer" };

export default function NewTransferPage({ searchParams }: PageProps<"/transfers/new">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewTransferContent searchParams={searchParams} />
    </Suspense>
  );
}

async function NewTransferContent({ searchParams }: { searchParams: PageProps<"/transfers/new">["searchParams"] }) {
  const fromParam = (await searchParams).from;
  const { user, active } = await getLedgerContext();
  if (!active) {
    return (
      <>
        <PageHeader title="New transfer" />
        <NoLedger />
      </>
    );
  }
  if (active.archivedAt) {
    return (
      <>
        <PageHeader title="New transfer" description={`${active.name} ledger`} />
        <Alert>This ledger is archived. New transfers can&apos;t be added to it.</Alert>
      </>
    );
  }

  const accounts = await getTransferFormData(user, active.id);
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <PageHeader title="New transfer" description={`Move money between two accounts in the ${active.name} ledger`} />
      <TransferForm
        key={active.id}
        ledgerId={active.id}
        accounts={accounts}
        defaultFromAccountId={typeof fromParam === "string" ? fromParam : null}
        today={todayLocalDate()}
        cancelHref="/accounts"
      />
    </div>
  );
}
