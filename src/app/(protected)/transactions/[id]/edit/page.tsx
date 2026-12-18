import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/feedback/page-skeleton";
import { TransactionForm } from "@/components/finance/transaction-form";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { requireUser } from "@/lib/auth/session";
import { todayLocalDate } from "@/lib/dates";
import { getLedgerContext } from "@/lib/finance/ledger-context";
import { getEntryFormData, getTransactionDetail } from "@/lib/finance/transactions";
import { uuid } from "@/lib/validation/common";

export const metadata: Metadata = { title: "Edit entry" };

export default function EditTransactionPage({ params }: PageProps<"/transactions/[id]/edit">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <EditContent params={params} />
    </Suspense>
  );
}

async function EditContent({ params }: { params: PageProps<"/transactions/[id]/edit">["params"] }) {
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const user = await requireUser();
  const detail = await getTransactionDetail(user, id);
  if (!detail) notFound();
  const t = detail.transaction;

  const { ledgers } = await getLedgerContext();
  const ledger = ledgers.find((l) => l.id === t.ledgerId);
  if (t.status === "void" || ledger?.archivedAt) {
    return (
      <>
        <PageHeader title="Edit entry" />
        <Alert>
          {t.status === "void" ? "A voided entry can't be edited." : "This ledger is archived and can't be changed."}
        </Alert>
      </>
    );
  }

  // Keep the entry's current account/category selectable even if archived since (spec §15).
  const data = await getEntryFormData(user, t.ledgerId, t.type, { accountId: t.accountId, categoryId: t.categoryId });
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <PageHeader
        title={`Edit ${t.type === "income" ? "income" : "expense"}`}
        description={`${ledger?.name ?? ""} ledger · the type can't change; void and re-enter instead`}
      />
      <TransactionForm
        type={t.type}
        accounts={data.accounts}
        categories={data.categories}
        today={todayLocalDate()}
        initial={t}
        cancelHref={`/transactions/${t.id}`}
      />
    </div>
  );
}
