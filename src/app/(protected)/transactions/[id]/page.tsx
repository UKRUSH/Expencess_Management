import { Pencil } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/feedback/page-skeleton";
import { Money } from "@/components/finance/money";
import { VoidEntryButton } from "@/components/finance/void-entry-button";
import { FormMessage } from "@/components/forms/form-message";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/session";
import { formatLocalDate } from "@/lib/dates";
import { AUDIT_ACTION_LABELS, PAYMENT_METHOD_LABELS } from "@/lib/finance/audit";
import { getLedgerContext } from "@/lib/finance/ledger-context";
import { getTransactionDetail } from "@/lib/finance/transactions";
import { uuid } from "@/lib/validation/common";

export const metadata: Metadata = { title: "Entry" };

const NOTICES: Record<string, string> = { saved: "Saved.", updated: "Changes saved." };

const timestamp = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Colombo",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export default function TransactionPage({ params, searchParams }: PageProps<"/transactions/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TransactionContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function TransactionContent({
  params,
  searchParams,
}: {
  params: PageProps<"/transactions/[id]">["params"];
  searchParams: PageProps<"/transactions/[id]">["searchParams"];
}) {
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const user = await requireUser();
  const detail = await getTransactionDetail(user, id);
  // Missing and not-allowed look identical (spec §11).
  if (!detail) notFound();

  const { transaction: t, audit } = detail;
  const { ledgers } = await getLedgerContext();
  const ledger = ledgers.find((l) => l.id === t.ledgerId);
  const notice = NOTICES[String((await searchParams).notice ?? "")] ?? null;
  const voided = t.status === "void";
  const editable = !voided && !ledger?.archivedAt;

  const rows: [string, React.ReactNode][] = [
    ["Type", t.type === "income" ? "Income" : "Expense"],
    ["Date", formatLocalDate(t.transactionDate)],
    ["Account", t.accountName],
    ["Category", t.categoryName],
    ["Ledger", ledger?.name ?? "—"],
    ["Payment method", t.paymentMethod ? PAYMENT_METHOD_LABELS[t.paymentMethod] : "—"],
    ["Reference", t.reference ?? "—"],
  ];

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <PageHeader
        title={t.title ?? t.categoryName}
        description={`${t.type === "income" ? "Income" : "Expense"} · ${formatLocalDate(t.transactionDate)}`}
        actions={
          editable ? (
            <>
              <Link href={`/transactions/${t.id}/edit`} className={buttonVariants({ variant: "outline" })}>
                <Pencil aria-hidden="true" />
                Edit
              </Link>
              <VoidEntryButton id={t.id} version={t.version} />
            </>
          ) : null
        }
      />
      <FormMessage notice={notice} />

      <Card>
        <CardContent className="flex flex-col gap-4 pt-5 sm:pt-6">
          <div className="flex flex-wrap items-center gap-3">
            <Money minor={t.amountMinor} direction={voided ? undefined : t.type}
              className={voided ? "text-3xl font-bold text-muted-foreground line-through" : "text-3xl font-bold"} />
            {voided ? <Badge variant="muted">Void</Badge> : <Badge variant={t.type}>Posted</Badge>}
          </div>
          {voided ? (
            <p className="text-sm">
              <span className="font-semibold">Voided</span>
              {t.voidedAt ? ` on ${timestamp.format(new Date(t.voidedAt))}` : ""}: {t.voidReason}. It no longer counts in balances or reports.
            </p>
          ) : null}
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            {rows.map(([label, value]) => (
              <div key={label} className="flex flex-col">
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="font-medium break-words">{value}</dd>
              </div>
            ))}
          </dl>
          {t.notes ? (
            <div className="flex flex-col">
              <span className="text-sm text-muted-foreground">Notes</span>
              <p className="whitespace-pre-wrap break-words">{t.notes}</p>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>History of this entry</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="flex flex-col gap-4 border-l border-border pl-4">
            {audit.map((entry) => (
              <li key={entry.id} className="flex flex-col gap-1">
                <p className="font-semibold">
                  {AUDIT_ACTION_LABELS[entry.action] ?? entry.action}
                  <span className="font-normal text-muted-foreground">
                    {" "}by {entry.actor} · {timestamp.format(new Date(entry.createdAt))}
                  </span>
                </p>
                {entry.reason ? <p className="text-sm">Reason: {entry.reason}</p> : null}
                {entry.changes.length > 0 ? (
                  <ul className="text-sm text-muted-foreground">
                    {entry.changes.map((c) => (
                      <li key={c.field}>
                        {c.field}: {c.before} → <span className="text-foreground">{c.after}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      <Link href="/transactions" className="text-sm font-semibold text-primary-text hover:underline">
        ← Back to History
      </Link>
    </div>
  );
}
