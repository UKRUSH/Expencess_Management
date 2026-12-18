import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoLedger } from "@/components/feedback/no-ledger";
import { PageSkeleton } from "@/components/feedback/page-skeleton";
import { TransactionForm } from "@/components/finance/transaction-form";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { todayLocalDate } from "@/lib/dates";
import { getLedgerContext } from "@/lib/finance/ledger-context";
import { getEntryFormData } from "@/lib/finance/transactions";
import { cn } from "@/lib/utils";
import type { TransactionType } from "@/types/domain";

export const metadata: Metadata = { title: "Add entry" };

const KINDS = [
  { value: "expense" as const, label: "Expense", hint: "Money going out", icon: ArrowUpRight, chip: "dash-chip-expense" },
  { value: "income" as const, label: "Income", hint: "Money coming in", icon: ArrowDownLeft, chip: "dash-chip-income" },
];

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
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <PageHeader title={title} description={`Recording in the ${active.name} ledger`} />
      <nav aria-label="Entry type">
        <ul className="grid grid-cols-2 gap-3 sm:gap-4">
          {KINDS.map(({ value, label, hint, icon: Icon, chip }) => {
            const current = value === type;
            return (
              <li key={value}>
                <Link href={`/transactions/new?type=${value}`} aria-current={current ? "page" : undefined}
                  className={cn(
                    "dash-lift flex h-full items-center gap-3 rounded-2xl border bg-card p-3 sm:p-4",
                    current ? "border-primary-solid ring-2 ring-primary-solid/25" : "border-border hover:bg-accent/40",
                  )}>
                  <span className={cn("dash-chip size-10 sm:size-11", chip)} aria-hidden="true">
                    <Icon className="size-5" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="font-semibold">{label}</span>
                    <span className="hidden text-sm text-muted-foreground sm:block">{hint}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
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
