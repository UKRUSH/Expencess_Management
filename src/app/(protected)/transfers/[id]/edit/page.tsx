import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/feedback/page-skeleton";
import { TransferForm } from "@/components/finance/transfer-form";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { requireUser } from "@/lib/auth/session";
import { todayLocalDate } from "@/lib/dates";
import { getLedgerContext } from "@/lib/finance/ledger-context";
import { getTransferDetail, getTransferFormData } from "@/lib/finance/transfers";
import { uuid } from "@/lib/validation/common";

export const metadata: Metadata = { title: "Edit transfer" };

export default function EditTransferPage({ params }: PageProps<"/transfers/[id]/edit">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <EditContent params={params} />
    </Suspense>
  );
}

async function EditContent({ params }: { params: PageProps<"/transfers/[id]/edit">["params"] }) {
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const user = await requireUser();
  const detail = await getTransferDetail(user, id);
  if (!detail) notFound();
  const x = detail.transfer;

  const { ledgers } = await getLedgerContext();
  const ledger = ledgers.find((l) => l.id === x.ledgerId);
  if (x.status === "void" || ledger?.archivedAt) {
    return (
      <>
        <PageHeader title="Edit transfer" />
        <Alert>
          {x.status === "void" ? "A voided transfer can't be edited." : "This ledger is archived and can't be changed."}
        </Alert>
      </>
    );
  }

  // Keep the transfer's current accounts selectable even if archived since.
  const accounts = await getTransferFormData(user, x.ledgerId, [x.fromAccountId, x.toAccountId]);
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <PageHeader title="Edit transfer" description={`${ledger?.name ?? ""} ledger · every change is recorded in its history`} />
      <TransferForm accounts={accounts} today={todayLocalDate()} initial={x} cancelHref={`/transfers/${x.id}`} />
    </div>
  );
}
