import { ArrowRight, ChartColumn, Coins, History, Landmark, PieChart, Wallet, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CategoryBars } from "@/components/charts/category-bars";
import { TrendChart } from "@/components/charts/trend-chart";
import { BalanceHero } from "@/components/dashboard/balance-hero";
import { PeriodGlance } from "@/components/dashboard/period-glance";
import { StatTile } from "@/components/dashboard/stat-tile";
import { NoLedger } from "@/components/feedback/no-ledger";
import { PageSkeleton } from "@/components/feedback/page-skeleton";
import { ActivityRow } from "@/components/finance/activity-row";
import { Money } from "@/components/finance/money";
import { PeriodPicker } from "@/components/finance/period-picker";
import { QuickAddButtons } from "@/components/finance/quick-add-buttons";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { todayLocalDate } from "@/lib/dates";
import { getLedgerBalances } from "@/lib/finance/balances";
import { listHistory } from "@/lib/finance/history";
import { getLedgerContext } from "@/lib/finance/ledger-context";
import { comparisonPeriod, greeting, historyHref, localHour, resolvePeriod } from "@/lib/finance/period";
import { listAccounts } from "@/lib/finance/setup";
import { getLedgerSummary } from "@/lib/finance/summary";
import { cn } from "@/lib/utils";
import type { AccountType } from "@/types/domain";

export const metadata: Metadata = { title: "Dashboard" };

const ACCOUNT_ICONS: Record<AccountType, LucideIcon> = { cash: Wallet, bank: Landmark, other: Coins };

export default function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <DashboardContent searchParams={searchParams} />
    </Suspense>
  );
}

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const rise = (i: number) => ({ "--rise": i }) as React.CSSProperties;

async function DashboardContent({ searchParams }: { searchParams: PageProps<"/dashboard">["searchParams"] }) {
  const { user, active } = await getLedgerContext();
  // Greeting by the Asia/Colombo clock, rendered once on the server (no hydration mismatch).
  const title = greeting(localHour(), user.displayName);
  if (!active) {
    return (
      <>
        <PageHeader title={title} />
        <NoLedger />
      </>
    );
  }

  const today = todayLocalDate();
  const query = await searchParams;
  const period = resolvePeriod({ range: first(query.range), from: first(query.from), to: first(query.to) }, today);
  const compare = comparisonPeriod(period, today);
  // Everything below is scoped to the active ledger, re-checked on this request.
  const [summary, previous, balances, accounts, recent] = await Promise.all([
    getLedgerSummary(user, active.id, period.from, period.to),
    getLedgerSummary(user, active.id, compare.from, compare.to),
    getLedgerBalances(user, active.id),
    listAccounts(user, active.id),
    listHistory(user, active.id, {}, { limit: 5 }),
  ]);
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const range = { from: period.from, to: period.to };
  const expenseCategories = summary.categories.filter((c) => c.kind === "expense");
  const hasFlows = summary.incomeMinor > 0n || summary.expenseMinor > 0n;
  const listed = balances.accounts
    .map((b) => ({ ...b, account: accountById.get(b.accountId) }))
    .filter((b): b is typeof b & { account: NonNullable<typeof b.account> } =>
      b.account !== undefined && (b.account.archivedAt === null || b.balanceMinor !== 0n))
    .sort((a, b) => a.account.name.localeCompare(b.account.name));
  const reportHref = `/reports?kind=monthly&range=${period.key}${period.key === "custom" ? `&from=${period.from}&to=${period.to}` : ""}`;

  return (
    <>
      <PageHeader title={title} description={`${active.name} ledger · ${period.label}`} />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <PeriodPicker basePath="/dashboard" period={period} today={today} />
        {active.archivedAt ? null : <QuickAddButtons />}
      </div>

      {period.fellBack ? (
        <Alert role="status">That date range isn&apos;t valid (it must start today or earlier and end after it starts). Showing this month.</Alert>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="dash-rise lg:col-span-2" style={rise(0)}>
          <BalanceHero totalMinor={balances.totalMinor}
            accounts={listed.map((b) => ({ id: b.accountId, name: b.account.name, type: b.account.type, balanceMinor: b.balanceMinor }))} />
        </div>
        <PeriodGlance summary={summary} label={period.label} reportHref={reportHref} />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatTile kind="income" label="Income" valueMinor={summary.incomeMinor} previousMinor={previous.incomeMinor}
          compareLabel={compare.label} href={historyHref({ type: "income", ...range, status: "posted" })} index={0} />
        <StatTile kind="expense" label="Expenses" valueMinor={summary.expenseMinor} previousMinor={previous.expenseMinor}
          compareLabel={compare.label} href={historyHref({ type: "expense", ...range, status: "posted" })} index={1} />
        <StatTile kind="net" label="Net cash flow" valueMinor={summary.netMinor} previousMinor={previous.netMinor}
          compareLabel={compare.label} href={historyHref({ ...range, status: "posted" })} index={2} />
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="dash-rise lg:col-span-3" style={rise(5)}>
          <SectionHeader icon={ChartColumn} title="Income vs expenses"
            description={summary.granularity === "day" ? "Per day, transfers excluded" : "Per month, transfers excluded"} />
          <CardContent>
            {hasFlows ? (
              <TrendChart points={summary.trend} granularity={summary.granularity}
                incomeMinor={summary.incomeMinor} expenseMinor={summary.expenseMinor} />
            ) : (
              <EmptyNote>Nothing recorded in this period.</EmptyNote>
            )}
          </CardContent>
        </Card>
        <Card className="dash-rise lg:col-span-2" style={rise(6)}>
          <SectionHeader icon={PieChart} title="Spending by category" description="Largest first; tap one to see its entries" />
          <CardContent>
            {expenseCategories.length > 0 ? (
              <CategoryBars categories={expenseCategories} totalMinor={summary.expenseMinor} {...range} />
            ) : (
              <EmptyNote>No expenses in this period.</EmptyNote>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="dash-rise lg:col-span-3" style={rise(7)}>
          <SectionHeader icon={History} title="Recent activity" description="The five newest records"
            action={{ href: "/transactions", label: "History" }} />
          {recent.items.length === 0 ? (
            <CardContent><EmptyNote>Nothing recorded yet.</EmptyNote></CardContent>
          ) : (
            <ul className="divide-y divide-border border-t border-border">
              {recent.items.map((a) => (
                <ActivityRow key={`${a.kind}:${a.item.id}`} activity={a} />
              ))}
            </ul>
          )}
        </Card>
        <Card className="dash-rise lg:col-span-2" style={rise(8)}>
          <SectionHeader icon={Landmark} title="Account balances" description="Today; tap one for its history"
            action={{ href: "/accounts", label: "Accounts" }} />
          <ul className="divide-y divide-border border-t border-border">
            {listed.map((b) => {
              const Icon = ACCOUNT_ICONS[b.account.type];
              return (
                <li key={b.accountId}>
                  <Link href={historyHref({ accountId: b.accountId })}
                    className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-accent sm:px-5">
                    <span className="dash-chip dash-chip-neutral size-9" aria-hidden="true">
                      <Icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {b.account.name}
                      {b.account.archivedAt ? <span className="text-muted-foreground"> (archived)</span> : null}
                    </span>
                    <span className="flex flex-col items-end">
                      <Money minor={b.balanceMinor} className={cn("font-semibold", b.balanceMinor < 0n && "text-expense")} />
                      {b.balanceMinor < 0n ? <span className="text-xs font-semibold text-expense">Overdrawn</span> : null}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
    </>
  );
}

function SectionHeader({ icon: Icon, title, description, action }: {
  icon: LucideIcon; title: string; description: string; action?: { href: string; label: string };
}) {
  return (
    <CardHeader className="flex-row items-start justify-between gap-3 pb-3">
      <div className="flex items-start gap-3">
        <span className="dash-chip dash-chip-neutral size-9" aria-hidden="true">
          <Icon className="size-4" />
        </span>
        <div className="flex flex-col gap-0.5">
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
      </div>
      {action ? (
        <Link href={action.href} className="inline-flex h-11 shrink-0 items-center gap-1 text-sm font-semibold text-primary-text hover:underline">
          {action.label} <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      ) : null}
    </CardHeader>
  );
}

function EmptyNote({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">{children}</p>;
}
