import { ArrowRight, Pencil } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/feedback/page-skeleton";
import { AuditTrail } from "@/components/finance/audit-trail";
import { Money } from "@/components/finance/money";
import { VoidEntryButton } from "@/components/finance/void-entry-button";
import { FormMessage } from "@/components/forms/form-message";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/session";
import { formatLocalDate, formatTimestamp } from "@/lib/dates";
import { getLedgerContext } from "@/lib/finance/ledger-context";
import { getTransferDetail } from "@/lib/finance/transfers";
import { uuid } from "@/lib/validation/common";

export const metadata: Metadata = { title: "Transfer" };

const NOTICES: Record<string, string> = { saved: "Transfer saved.", updated: "Changes saved." };

export default function TransferPage({ params, searchParams }: PageProps<"/transfers/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TransferContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function TransferContent({
  params,
  searchParams,
}: {
  params: PageProps<"/transfers/[id]">["params"];
  searchParams: PageProps<"/transfers/[id]">["searchParams"];
}) {
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const user = await requireUser();
  const detail = await getTransferDetail(user, id);
  // Missing and not-allowed look identical (spec §11).
  if (!detail) notFound();

  const { transfer: x, audit } = detail;
  const { ledgers } = await getLedgerContext();
  const ledger = ledgers.find((l) => l.id === x.ledgerId);
  const notice = NOTICES[String((await searchParams).notice ?? "")] ?? null;
  const voided = x.status === "void";
  const editable = !voided && !ledger?.archivedAt;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <PageHeader
        title="Transfer"
        description={`${x.fromAccountName} → ${x.toAccountName} · ${formatLocalDate(x.transferDate)}`}
        actions={
          editable ? (
            <>
              <Link href={`/transfers/${x.id}/edit`} className={buttonVariants({ variant: "outline" })}>
                <Pencil aria-hidden="true" />
                Edit
              </Link>
              <VoidEntryButton id={x.id} version={x.version} kind="transfer" />
            </>
          ) : null
        }
      />
      <FormMessage notice={notice} />

      <Card>
        <CardContent className="flex flex-col gap-4 pt-5 sm:pt-6">
          <div className="flex flex-wrap items-center gap-3">
            <Money minor={x.amountMinor}
              className={voided ? "text-3xl font-bold text-muted-foreground line-through" : "text-3xl font-bold"} />
            {voided ? <Badge variant="muted">Void</Badge> : <Badge variant="outline">Transfer</Badge>}
          </div>
          <p className="flex flex-wrap items-center gap-2 text-lg font-semibold">
            <span>{x.fromAccountName}</span>
            <ArrowRight className="size-5 text-muted-foreground" aria-label="to" />
            <span>{x.toAccountName}</span>
          </p>
          {voided ? (
            <p className="text-sm">
              <span className="font-semibold">Voided</span>
              {x.voidedAt ? ` on ${formatTimestamp(x.voidedAt)}` : ""}: {x.voidReason}. It no longer changes either balance.
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">Moves money between accounts; not counted as income or expense.</p>
          )}
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            {([
              ["Date", formatLocalDate(x.transferDate)],
              ["Ledger", ledger?.name ?? "—"],
            ] as const).map(([label, value]) => (
              <div key={label} className="flex flex-col">
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="font-medium break-words">{value}</dd>
              </div>
            ))}
          </dl>
          {x.notes ? (
            <div className="flex flex-col">
              <span className="text-sm text-muted-foreground">Notes</span>
              <p className="whitespace-pre-wrap break-words">{x.notes}</p>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <AuditTrail title="History of this transfer" entries={audit} />

      <Link href="/transactions" className="text-sm font-semibold text-primary-text hover:underline">
        ← Back to History
      </Link>
    </div>
  );
}
