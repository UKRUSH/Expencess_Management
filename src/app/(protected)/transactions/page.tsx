import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Download, ListChecks, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { EmptyState } from "@/components/feedback/empty-state";
import { NoLedger } from "@/components/feedback/no-ledger";
import { PageSkeleton } from "@/components/feedback/page-skeleton";
import { FilterChips, HistoryFilters } from "@/components/finance/history-filters";
import { HistoryList } from "@/components/finance/history-list";
import { QuickAddButtons } from "@/components/finance/quick-add-buttons";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { formatLocalDate, todayLocalDate } from "@/lib/dates";
import { historyTotals, listHistory } from "@/lib/finance/history";
import { type FilterKey, toQuery } from "@/lib/finance/history-query";
import { getLedgerContext } from "@/lib/finance/ledger-context";
import { listAccounts, listCategories } from "@/lib/finance/setup";
import { formatMoney, parseMoneyInput } from "@/lib/money";
import { cn } from "@/lib/utils";
import { parseHistoryQuery, PAGE_SIZE } from "@/lib/validation/history";
import type { HistoryTotals } from "@/types/domain";

export const metadata: Metadata = { title: "History" };

export default function TransactionsPage({ searchParams }: PageProps<"/transactions">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <HistoryContent searchParams={searchParams} />
    </Suspense>
  );
}

const FIELD_NAMES: Record<string, string> = {
  q: "search", type: "type", accountId: "account", categoryId: "category", status: "status",
  from: "start date", to: "end date", min: "minimum amount", max: "maximum amount",
};

async function HistoryContent({ searchParams }: { searchParams: PageProps<"/transactions">["searchParams"] }) {
  const { user, active } = await getLedgerContext();
  if (!active) {
    return (
      <>
        <PageHeader title="History" />
        <NoLedger />
      </>
    );
  }

  const { filters, values, ignored } = parseHistoryQuery(await searchParams);
  const query = toQuery(values);
  const [page, totals, accounts, categories] = await Promise.all([
    listHistory(user, active.id, filters, { limit: PAGE_SIZE }),
    historyTotals(user, active.id, filters),
    listAccounts(user, active.id),
    listCategories(user, active.id),
  ]);

  const accountName = new Map(accounts.map((a) => [a.id, a.name]));
  const categoryName = new Map(categories.map((c) => [c.id, c.name]));
  const money = (text?: string) => {
    const parsed = text ? parseMoneyInput(text, { allowZero: true }) : null;
    return parsed?.ok ? formatMoney(parsed.minor) : text;
  };
  const chipLabel: Record<FilterKey, (v: string) => string> = {
    q: (v) => `“${v}”`,
    type: (v) => ({ income: "Income", expense: "Expenses", transfer: "Transfers" })[v] ?? v,
    accountId: (v) => accountName.get(v) ?? "Account",
    categoryId: (v) => categoryName.get(v) ?? "Category",
    status: (v) => (v === "void" ? "Void only" : "Posted only"),
    from: (v) => `From ${formatLocalDate(v)}`,
    to: (v) => `To ${formatLocalDate(v)}`,
    min: (v) => `At least ${money(v)}`,
    max: (v) => `At most ${money(v)}`,
  };
  const chips = (Object.keys(values) as FilterKey[]).map((key) => ({ key, label: chipLabel[key](values[key]!) }));
  const filtered = chips.length > 0;
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  // The export repeats exactly these filters; the API takes amounts as integer minor units.
  const exportParams = new URLSearchParams({ ledgerId: active.id, kind: "history", format: "csv" });
  for (const key of ["q", "type", "accountId", "categoryId", "status", "from", "to"] as const) {
    const value = filters[key];
    if (value) exportParams.set(key, value);
  }
  if (filters.minMinor !== undefined) exportParams.set("min", filters.minMinor.toString());
  if (filters.maxMinor !== undefined) exportParams.set("max", filters.maxMinor.toString());

  return (
    <>
      <PageHeader title="History" description={`${active.name} ledger · newest first`}
        actions={active.archivedAt ? null : <QuickAddButtons />} />

      {/* While the filter bar reloads results, the current ones stay visible, dimmed. */}
      <div className="group flex flex-col gap-4">
      <HistoryFilters
        values={values}
        today={todayLocalDate()}
        accounts={[...accounts].sort(byName).map((a) => ({ id: a.id, name: a.archivedAt ? `${a.name} (archived)` : a.name }))}
        incomeCategories={categories.filter((c) => c.kind === "income").sort(byName).map((c) => ({ id: c.id, name: c.name }))}
        expenseCategories={categories.filter((c) => c.kind === "expense").sort(byName).map((c) => ({ id: c.id, name: c.name }))}
      />
      {ignored.length > 0 ? (
        <Alert role="status">
          Ignored an invalid {ignored.map((key) => FIELD_NAMES[key] ?? key).join(", ")} in the link.
        </Alert>
      ) : null}
      <FilterChips chips={chips} values={values} />

      <div className="flex flex-col gap-4 transition-opacity group-has-[[data-pending]]:opacity-60">
      <HistorySummary totals={totals} filtered={filtered}
        exportHref={totals.count > 0 ? `/api/v1/exports?${exportParams.toString()}` : null} />

      {page.items.length === 0 ? (
        filtered ? (
          <EmptyState title="Nothing matches these filters" description="Try fewer filters, or clear them to see everything." />
        ) : (
          <EmptyState title="No entries yet" description="Income, expenses and transfers you record will appear here, newest first." />
        )
      ) : (
        <HistoryList key={`${active.id}?${query}`} ledgerId={active.id} query={query} initial={page.items} initialCursor={page.nextCursor} total={totals.count} />
      )}
      </div>
      </div>
    </>
  );
}

/** Totals over the WHOLE filtered set (spec §6), as small tiles, plus the CSV of exactly these results. */
function HistorySummary({ totals, filtered, exportHref }: { totals: HistoryTotals; filtered: boolean; exportHref: string | null }) {
  const tiles: { label: string; value: string; icon: LucideIcon; chip: string }[] = [
    { label: filtered ? "Matching" : "All records", value: `${totals.count.toLocaleString("en-US")} ${totals.count === 1 ? "record" : "records"}`, icon: ListChecks, chip: "dash-chip-neutral" },
    { label: "Income", value: formatMoney(totals.incomeMinor), icon: ArrowDownLeft, chip: "dash-chip-income" },
    { label: "Expenses", value: formatMoney(totals.expenseMinor), icon: ArrowUpRight, chip: "dash-chip-expense" },
    { label: "Transfers", value: formatMoney(totals.transferMinor), icon: ArrowLeftRight, chip: "dash-chip-neutral" },
  ];
  return (
    <section aria-label="Totals of these results" aria-live="polite" className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map(({ label, value, icon: Icon, chip }, i) => (
          <Card key={label} className="dash-rise" style={{ "--rise": i } as React.CSSProperties}>
            <CardContent className="flex items-center gap-3 p-3 sm:p-4">
              <span className={cn("dash-chip size-8 sm:size-9", chip)} aria-hidden="true">
                <Icon className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-medium text-muted-foreground">{label}</p>
                <p className="break-words text-sm font-semibold tabular-nums sm:text-base">{value}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      {totals.count > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">Totals count posted records only; voided ones are listed but never added up.</p>
          {exportHref ? (
            <a href={exportHref} download className={buttonVariants({ variant: "outline", size: "sm" })}>
              <Download aria-hidden="true" className="size-4" />
              Download CSV{filtered ? " of these results" : ""}
            </a>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
