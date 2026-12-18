import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CategoriesManager } from "@/app/(protected)/categories/categories-manager";
import { NoLedger } from "@/components/feedback/no-ledger";
import { PageSkeleton } from "@/components/feedback/page-skeleton";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { rangeForPreset, todayLocalDate } from "@/lib/dates";
import { getLedgerContext } from "@/lib/finance/ledger-context";
import { listCategories } from "@/lib/finance/setup";
import { getLedgerSummary } from "@/lib/finance/summary";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { CategoryKind } from "@/types/domain";

export const metadata: Metadata = { title: "Categories" };

export default function CategoriesPage({ searchParams }: PageProps<"/categories">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CategoriesContent searchParams={searchParams} />
    </Suspense>
  );
}

async function CategoriesContent({ searchParams }: { searchParams: PageProps<"/categories">["searchParams"] }) {
  const { user, active } = await getLedgerContext();
  if (!active) {
    return (
      <>
        <PageHeader title="Categories" />
        <NoLedger />
      </>
    );
  }
  const requested = (await searchParams).kind;
  const kind: CategoryKind = requested === "income" ? "income" : "expense";
  const month = rangeForPreset("this-month", todayLocalDate());
  const [categories, summary] = await Promise.all([
    listCategories(user, active.id),
    getLedgerSummary(user, active.id, month.from, month.to),
  ]);
  const activeCount = (k: CategoryKind) => categories.filter((c) => c.kind === k && c.archivedAt === null).length;
  // This month's posted total per category (voids and transfers excluded), computed in the database.
  const monthTotals: Record<string, bigint> = Object.fromEntries(summary.categories.map((c) => [c.categoryId, c.totalMinor]));
  const readOnly = active.archivedAt !== null;

  const kinds = [
    { value: "expense" as const, label: "Expenses", icon: ArrowUpRight, chip: "dash-chip-expense", total: summary.expenseMinor },
    { value: "income" as const, label: "Income", icon: ArrowDownLeft, chip: "dash-chip-income", total: summary.incomeMinor },
  ];

  return (
    <>
      <PageHeader title="Categories" description={`${active.name} ledger · how income and expenses are grouped`} />
      {readOnly ? <Alert>This ledger is archived. It can be viewed but not changed.</Alert> : null}

      <nav aria-label="Category type">
        <ul className="grid grid-cols-2 gap-3 sm:gap-4">
          {kinds.map(({ value, label, icon: Icon, chip, total }, i) => {
            const current = value === kind;
            return (
              <li key={value} className="dash-rise" style={{ "--rise": i } as React.CSSProperties}>
                <Link href={`/categories?kind=${value}`} aria-current={current ? "page" : undefined}
                  className={cn(
                    "dash-lift flex h-full flex-col gap-3 rounded-2xl border bg-card p-4 sm:flex-row sm:items-center sm:p-5",
                    current ? "border-primary-solid ring-2 ring-primary-solid/25" : "border-border hover:bg-accent/40",
                  )}>
                  <span className={cn("dash-chip size-10 sm:size-12", chip)} aria-hidden="true">
                    <Icon className="size-5" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="flex items-center gap-2 font-semibold">
                      {label}
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{activeCount(value)}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">This month</span>
                    <span className="font-semibold tabular-nums">{formatMoney(total)}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <CategoriesManager
        key={kind}
        ledgerId={active.id}
        kind={kind}
        categories={categories.filter((c) => c.kind === kind)}
        monthTotals={monthTotals}
        monthTotalMinor={kind === "income" ? summary.incomeMinor : summary.expenseMinor}
        readOnly={readOnly}
      />
    </>
  );
}
