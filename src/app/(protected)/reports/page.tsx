import { ArrowDownLeft, ArrowUpRight, CalendarDays, CalendarRange, Download, FileText, Landmark, type LucideIcon, PieChart, ReceiptText, Scale, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CategoryBars } from "@/components/charts/category-bars";
import { TrendChart } from "@/components/charts/trend-chart";
import { NoLedger } from "@/components/feedback/no-ledger";
import { PageSkeleton } from "@/components/feedback/page-skeleton";
import { PeriodPicker } from "@/components/finance/period-picker";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { AutoSubmitSelect } from "@/components/ui/auto-submit-select";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { toAppError } from "@/lib/api/handler";
import { addDays, formatLocalDate, formatTimestamp, todayLocalDate } from "@/lib/dates";
import { getLedgerContext } from "@/lib/finance/ledger-context";
import { type DashboardPeriod, historyHref, resolvePeriod } from "@/lib/finance/period";
import { runReport } from "@/lib/finance/reports";
import { listAccounts } from "@/lib/finance/setup";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { REPORT_KINDS, REPORT_LABELS, type ReportKind } from "@/lib/validation/reports";
import type { AccountStatement, AnnualReport, CategoryReport, CategoryReportSide, MonthlyReport, Report } from "@/types/domain";

export const metadata: Metadata = { title: "Reports" };

const KIND_INFO: Record<ReportKind, { icon: LucideIcon; blurb: string }> = {
  monthly: { icon: CalendarRange, blurb: "Opening balance to closing balance" },
  category: { icon: PieChart, blurb: "Where money came from and went" },
  account: { icon: ReceiptText, blurb: "Every line, with a running balance" },
  annual: { icon: CalendarDays, blurb: "The twelve months at a glance" },
};

export default function ReportsPage({ searchParams }: PageProps<"/reports">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ReportsContent searchParams={searchParams} />
    </Suspense>
  );
}

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

async function ReportsContent({ searchParams }: { searchParams: PageProps<"/reports">["searchParams"] }) {
  const { user, active, ledgers } = await getLedgerContext();
  if (!active) {
    return (
      <>
        <PageHeader title="Reports" />
        <NoLedger />
      </>
    );
  }

  const query = await searchParams;
  const today = todayLocalDate();
  const kind: ReportKind = (REPORT_KINDS as readonly string[]).includes(first(query.kind) ?? "") ? (first(query.kind) as ReportKind) : "monthly";
  // Reports default to last month: the usual period to reconcile.
  const period = resolvePeriod({ range: first(query.range) ?? "last-month", from: first(query.from), to: first(query.to) }, today);
  const accounts = await listAccounts(user, active.id);
  const accountId = accounts.some((a) => a.id === first(query.accountId)) ? first(query.accountId)! : accounts[0]?.id;
  const currentYear = Number(today.slice(0, 4));
  const firstYear = Math.min(currentYear, ...accounts.map((a) => Number(a.openingDate.slice(0, 4))));
  const requestedYear = Number(first(query.year));
  const year = Number.isInteger(requestedYear) && requestedYear >= firstYear && requestedYear <= currentYear ? requestedYear : currentYear;

  const keep = { kind, accountId: kind === "account" ? accountId : undefined };
  const exportParams = new URLSearchParams({ ledgerId: active.id, kind });
  if (kind === "annual") exportParams.set("year", String(year));
  else {
    exportParams.set("from", period.from);
    exportParams.set("to", period.to);
  }
  if (kind === "account" && accountId) exportParams.set("accountId", accountId);

  let report: Report | null = null;
  let problem: string | null = null;
  if (kind === "account" && !accountId) {
    problem = "This ledger has no accounts yet.";
  } else {
    try {
      const ledgerRefs = ledgers.map((l) => ({ id: l.id, name: l.name }));
      report = await runReport(user, ledgerRefs, kind === "annual"
        ? { ledgerId: active.id, kind, year }
        : { ledgerId: active.id, kind, from: period.from, to: period.to, accountId });
    } catch (error) {
      problem = toAppError(error).message;
    }
  }

  return (
    <>
      <PageHeader title="Reports" description={`${active.name} ledger · totals the database computes from every record`} />

      <nav aria-label="Report">
        <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {REPORT_KINDS.map((k, i) => {
            const { icon: Icon, blurb } = KIND_INFO[k];
            const current = k === kind;
            return (
              <li key={k} className="dash-rise" style={{ "--rise": i } as React.CSSProperties}>
                <Link href={`/reports?kind=${k}${k === "annual" ? "" : `&range=${period.key}${period.key === "custom" ? `&from=${period.from}&to=${period.to}` : ""}`}`}
                  aria-current={current ? "page" : undefined}
                  className={cn("dash-lift flex h-full items-start gap-3 rounded-2xl border bg-card p-3 sm:p-4",
                    current ? "border-primary-solid ring-2 ring-primary-solid/25" : "border-border hover:bg-accent/40")}>
                  <span className={cn("dash-chip size-9 sm:size-10", current ? "bg-primary-solid text-primary-solid-foreground" : "dash-chip-neutral")} aria-hidden="true">
                    <Icon className="size-4 sm:size-5" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-sm font-semibold sm:text-base">{REPORT_LABELS[k]}</span>
                    <span className="hidden text-xs text-muted-foreground sm:block">{blurb}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3 sm:p-4 lg:flex-row lg:items-start lg:gap-6">
        {kind === "annual" ? (
          <YearPicker years={Array.from({ length: currentYear - firstYear + 1 }, (_, i) => currentYear - i)} year={year} />
        ) : (
          <PeriodPicker basePath="/reports" period={period} today={today} keep={keep} />
        )}
        {kind === "account" && accountId ? (
          <form method="get" action="/reports" className="flex items-end gap-2" aria-label="Choose account">
            <input type="hidden" name="kind" value="account" />
            <PeriodFields period={period} />
            <div className="flex min-w-56 flex-col gap-1">
              <Label htmlFor="report-account">Account</Label>
              <AutoSubmitSelect id="report-account" name="accountId" defaultValue={accountId}>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.archivedAt ? " (archived)" : ""}</option>)}
              </AutoSubmitSelect>
            </div>
            <noscript><Button type="submit" variant="outline">Show</Button></noscript>
          </form>
        ) : null}
      </div>
      {period.fellBack && kind !== "annual" ? (
        <Alert role="status">That date range isn&apos;t valid (it must start today or earlier and end after it starts). Showing this month.</Alert>
      ) : null}

      {problem ? <Alert variant={kind === "account" && !accountId ? "info" : "destructive"} role="alert">{problem}</Alert> : null}
      {report ? (
        <ReportHeader
          title={REPORT_LABELS[kind]}
          icon={KIND_INFO[kind].icon}
          subtitle={`${active.name} ledger · LKR · ${report.kind === "annual" ? `Year ${report.year}` : report.kind === "account" ? `${report.account.name} · ${formatLocalDate(report.period.from)} – ${formatLocalDate(report.period.to)}` : `${formatLocalDate(report.period.from)} – ${formatLocalDate(report.period.to)}`}`}
          generatedAt={report.generatedAt}
          exportHref={(format) => `/api/v1/exports?${new URLSearchParams([...exportParams, ["format", format]]).toString()}`}
        />
      ) : null}
      {report?.kind === "monthly" ? <Monthly report={report} /> : null}
      {report?.kind === "category" ? <Categories report={report} /> : null}
      {report?.kind === "account" ? <Statement report={report} /> : null}
      {report?.kind === "annual" ? <Annual report={report} /> : null}

    </>
  );
}

function PeriodFields({ period }: { period: DashboardPeriod }) {
  return period.key === "custom" ? (
    <>
      <input type="hidden" name="range" value="custom" />
      <input type="hidden" name="from" value={period.from} />
      <input type="hidden" name="to" value={period.to} />
    </>
  ) : (
    <input type="hidden" name="range" value={period.key} />
  );
}

function YearPicker({ years, year }: { years: number[]; year: number }) {
  return (
    <nav aria-label="Year">
      <ul className="flex flex-wrap gap-2">
        {years.map((y) => (
          <li key={y}>
            <Link href={`/reports?kind=annual&year=${y}`} aria-current={y === year ? "page" : undefined}
              className={cn("inline-flex h-11 items-center rounded-full border border-border px-4 text-sm font-medium",
                y === year ? "bg-accent font-semibold text-primary-text" : "hover:bg-accent")}>
              {y}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// -----------------------------------------------------------------------------
const TONE = { neutral: "dash-chip-neutral", income: "dash-chip-income", expense: "dash-chip-expense" } as const;

function Figure({ label, value, note, href, icon: Icon = Wallet, tone = "neutral", strong = false }: {
  label: string; value: string; note?: string; href?: string; icon?: LucideIcon; tone?: keyof typeof TONE; strong?: boolean;
}) {
  const body = (
    <Card className={cn("dash-lift h-full", href && "hover:bg-accent/40", strong && "border-primary-solid/40 bg-accent/40")}>
      <CardContent className="flex flex-col gap-2 pt-5 sm:pt-6">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-medium text-muted-foreground">{label}</p>
          <span className={cn("dash-chip size-8", TONE[tone])} aria-hidden="true"><Icon className="size-4" /></span>
        </div>
        <p className="break-words text-xl font-semibold">{value}</p>
        {note ? <p className={cn("text-xs", href ? "font-semibold text-primary-text" : "text-muted-foreground")}>{note}</p> : null}
      </CardContent>
    </Card>
  );
  return href ? <Link href={href} className="rounded-xl">{body}</Link> : body;
}

function ReportHeader({ title, icon: Icon, subtitle, generatedAt, exportHref }: {
  title: string; icon: LucideIcon; subtitle: string; generatedAt: string; exportHref: (format: "csv" | "pdf") => string;
}) {
  return (
    <section aria-label="About this report" className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
      <div className="flex items-start gap-3">
        <span className="dash-chip size-11 bg-primary-solid text-primary-solid-foreground" aria-hidden="true"><Icon className="size-5" /></span>
        <div className="flex flex-col">
          <h2 className="text-lg font-semibold">{title}</h2>
          <p className="text-sm text-muted-foreground">{subtitle}</p>
          <p className="text-xs text-muted-foreground">
            Generated {formatTimestamp(generatedAt)} (Asia/Colombo) · voids excluded · transfers are never income or expense
          </p>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2" role="group" aria-label="Download this report">
        <a href={exportHref("pdf")} download className={cn(buttonVariants({ variant: "default" }), "flex-1 sm:flex-none")}>
          <FileText aria-hidden="true" />
          Download PDF
        </a>
        <a href={exportHref("csv")} download className={cn(buttonVariants({ variant: "outline" }), "flex-1 sm:flex-none")}>
          <Download aria-hidden="true" />
          Download CSV
        </a>
      </div>
    </section>
  );
}

const num = "px-3 py-2 text-right tabular-nums whitespace-nowrap";
const th = "px-3 py-2 font-semibold";

function Monthly({ report: r }: { report: MonthlyReport }) {
  const range = { from: r.period.from, to: r.period.to, status: "posted" };
  const lines: [string, bigint, string?][] = [
    [`Opening balance (end of ${formatLocalDate(r.balances.opening.asOf)})`, r.balances.opening.totalMinor],
    ["+ New account opening balances (not income)", r.totals.openingMovementsMinor],
    ["+ Income", r.totals.incomeMinor],
    ["− Expenses", -r.totals.expenseMinor],
    ["= Closing balance", r.balances.closing.totalMinor, `end of ${formatLocalDate(r.balances.closing.asOf)}`],
  ];
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Figure icon={Landmark} label="Opening balance" value={formatMoney(r.balances.opening.totalMinor)} note={`End of ${formatLocalDate(r.balances.opening.asOf)}`} />
        <Figure icon={ArrowDownLeft} tone="income" label="Income" value={formatMoney(r.totals.incomeMinor)} href={historyHref({ type: "income", ...range })} note="View in History" />
        <Figure icon={ArrowUpRight} tone="expense" label="Expenses" value={formatMoney(r.totals.expenseMinor)} href={historyHref({ type: "expense", ...range })} note="View in History" />
        <Figure strong icon={Wallet} label="Closing balance" value={formatMoney(r.balances.closing.totalMinor)} note={`End of ${formatLocalDate(r.balances.closing.asOf)}`} />
      </div>
      <div className="grid gap-4 2xl:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Reconciliation</CardTitle></CardHeader>
          <CardContent>
            <table className="report-table w-full text-sm">
              <caption className="sr-only">Opening balance to closing balance</caption>
              <tbody>
                {lines.map(([label, value, note]) => (
                  <tr key={label} className="border-b border-border last:border-0 last:font-semibold">
                    <th scope="row" className="py-2 pr-3 text-left font-normal">{label}{note ? <span className="block text-xs text-muted-foreground">{note}</span> : null}</th>
                    <td className="py-2 text-right tabular-nums">{formatMoney(value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-sm text-muted-foreground">Net cash flow: <span className="font-semibold text-foreground">{formatMoney(r.totals.netMinor, { signDisplay: "always" })}</span></p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>By account</CardTitle></CardHeader>
          <CardContent tabIndex={0} role="region" aria-label="By account (scrolls sideways)" className="overflow-x-auto">
            <table className="report-table w-full text-sm">
              <caption className="sr-only">Opening and closing balance of each account</caption>
              <thead><tr className="border-b border-border text-left text-muted-foreground">
                <th scope="col" className={th}>Account</th><th scope="col" className={cn(th, "text-right")}>Opening</th>
                <th scope="col" className={cn(th, "text-right")}>Closing</th><th scope="col" className={cn(th, "text-right")}>Change</th>
              </tr></thead>
              <tbody>
                {r.balances.closing.accounts.map((c) => {
                  const opening = r.balances.opening.accounts.find((a) => a.accountId === c.accountId)?.balanceMinor ?? 0n;
                  return (
                    <tr key={c.accountId} className="border-b border-border last:border-0">
                      <th scope="row" className="min-w-36 px-3 py-2 text-left font-medium">{c.name}{c.archived ? <span className="text-muted-foreground"> (archived)</span> : null}</th>
                      <td className={num}>{formatMoney(opening)}</td>
                      <td className={num}>{formatMoney(c.balanceMinor)}</td>
                      <td className={num}>{formatMoney(c.balanceMinor - opening, { signDisplay: "always" })}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </CardContent>
        </Card>
      </div>
    </>
  );
}

function CategoryTable({ title, side, report, kind }: { title: string; side: CategoryReportSide; report: CategoryReport; kind: "income" | "expense" }) {
  return (
    <Card>
      <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
      <CardContent tabIndex={0} role="region" aria-label={`${title} by category (scrolls sideways)`} className="overflow-x-auto">
        {side.rows.length === 0 ? (
          <p className="text-muted-foreground">Nothing in either period.</p>
        ) : (
          <table className="report-table w-full text-sm">
            <caption className="sr-only">{title} by category, with the previous period</caption>
            <thead><tr className="border-b border-border text-left text-muted-foreground">
              <th scope="col" className={th}>Category</th>
              <th scope="col" className={cn(th, "text-right")}>This period</th>
              <th scope="col" className={cn(th, "text-right")}>Share</th>
              <th scope="col" className={cn(th, "text-right")}>Previous</th>
              <th scope="col" className={cn(th, "text-right")}>Change</th>
            </tr></thead>
            <tbody>
              {side.rows.map((row) => (
                <tr key={row.categoryId} className="border-b border-border">
                  <th scope="row" className="px-3 py-2 text-left font-medium">
                    <Link className="hover:underline" href={historyHref({ type: kind, categoryId: row.categoryId, from: report.period.from, to: report.period.to, status: "posted" })}>
                      {row.name}
                    </Link>
                    {row.archived ? <span className="text-muted-foreground"> (archived)</span> : null}
                  </th>
                  <td className={num}>{formatMoney(row.currentMinor)}</td>
                  <td className={num}>
                    {row.sharePercent === null ? "—" : (
                      <span className="inline-flex items-center justify-end gap-2">
                        <span className="h-1.5 w-12 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                          <span className={cn("block h-full rounded-full", kind === "income" ? "bg-chart-income" : "bg-chart-expense")}
                            style={{ width: `${Math.min(100, row.sharePercent)}%` }} />
                        </span>
                        {row.sharePercent}%
                      </span>
                    )}
                  </td>
                  <td className={num}>{formatMoney(row.previousMinor)}</td>
                  <td className={num}>{formatMoney(row.currentMinor - row.previousMinor, { signDisplay: "always" })}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <th scope="row" className="px-3 py-2 text-left">Total</th>
                <td className={num}>{formatMoney(side.totalMinor)}</td>
                <td className={num}>{side.totalMinor === 0n ? "—" : "100%"}</td>
                <td className={num}>{formatMoney(side.previousTotalMinor)}</td>
                <td className={num}>{formatMoney(side.totalMinor - side.previousTotalMinor, { signDisplay: "always" })}</td>
              </tr>
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}

function Categories({ report: r }: { report: CategoryReport }) {
  const expenseBars = r.expense.rows
    .filter((row) => row.currentMinor > 0n)
    .map((row) => ({ categoryId: row.categoryId, name: row.name, kind: "expense" as const, archived: row.archived, totalMinor: row.currentMinor, count: row.count }));
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {formatLocalDate(r.period.from)} – {formatLocalDate(r.period.to)}, compared with {formatLocalDate(r.previous.from)} – {formatLocalDate(r.previous.to)}.
      </p>
      {expenseBars.length > 0 ? (
        <Card>
          <CardHeader><CardTitle>Where the money went</CardTitle></CardHeader>
          <CardContent><CategoryBars categories={expenseBars} totalMinor={r.expense.totalMinor} from={r.period.from} to={r.period.to} /></CardContent>
        </Card>
      ) : null}
      <div className="grid gap-4 2xl:grid-cols-2">
        <CategoryTable title="Income" side={r.income} report={r} kind="income" />
        <CategoryTable title="Expenses" side={r.expense} report={r} kind="expense" />
      </div>
    </>
  );
}

const LINE_KIND: Record<string, string> = {
  opening: "Opening balance", income: "Income", expense: "Expense", transfer_in: "Transfer in", transfer_out: "Transfer out",
};

function Statement({ report: r }: { report: AccountStatement }) {
  const moneyIn = r.totals.openingMinor + r.totals.incomeMinor + r.totals.transfersInMinor;
  const moneyOut = r.totals.expenseMinor + r.totals.transfersOutMinor;
  const lineHref = (kind: string, id: string | null) =>
    id === null ? null : kind.startsWith("transfer") ? `/transfers/${id}` : `/transactions/${id}`;
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Figure icon={Landmark} label="Starting balance" value={formatMoney(r.startingBalanceMinor)} note={`End of ${formatLocalDate(addDays(r.period.from, -1))}`} />
        <Figure icon={ArrowDownLeft} tone="income" label="Money in" value={formatMoney(moneyIn)} note="Income, transfers in, opening balance" />
        <Figure icon={ArrowUpRight} tone="expense" label="Money out" value={formatMoney(moneyOut)} note="Expenses and transfers out" />
        <Figure strong icon={Wallet} label="Ending balance" value={formatMoney(r.endingBalanceMinor)} note={`End of ${formatLocalDate(r.period.asOf)}`} />
      </div>
      <Card>
        <CardHeader><CardTitle>{r.account.name}{r.account.archived ? " (archived)" : ""}</CardTitle></CardHeader>
        {/* Phone: one stacked row per line (signed amount and running balance), like History. */}
        <CardContent className="md:hidden">
          <ol className="flex flex-col divide-y divide-border text-sm" aria-label="Statement lines, oldest first">
            <li className="flex justify-between gap-3 py-2 font-medium">
              <span>Starting balance · {formatLocalDate(r.period.from)}</span>
              <span className="tabular-nums">{formatMoney(r.startingBalanceMinor)}</span>
            </li>
            {r.lines.map((l, i) => {
              const href = lineHref(l.kind, l.id);
              return (
                <li key={l.id ?? `opening-m-${i}`} className="flex justify-between gap-3 py-2">
                  <span className="min-w-0">
                    {href ? <Link href={href} className="font-medium hover:underline">{l.description}</Link> : <span className="font-medium">{l.description}</span>}
                    <span className="block text-xs text-muted-foreground">{formatLocalDate(l.date)} · {LINE_KIND[l.kind]}</span>
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    <span className="block font-semibold">{formatMoney(l.amountMinor, { signDisplay: "always" })}</span>
                    <span className={cn("block text-xs text-muted-foreground", l.balanceMinor < 0n && "text-expense")}>Bal. {formatMoney(l.balanceMinor)}</span>
                  </span>
                </li>
              );
            })}
            {r.lines.length === 0 ? <li className="py-3 text-muted-foreground">No posted records on this account in the period.</li> : null}
            <li className="flex justify-between gap-3 py-2 font-semibold">
              <span>Ending balance · {formatLocalDate(r.period.asOf)}</span>
              <span className="tabular-nums">{formatMoney(r.endingBalanceMinor)}</span>
            </li>
          </ol>
        </CardContent>
        <CardContent tabIndex={0} role="region" aria-label="Statement lines (scrolls sideways)" className="hidden overflow-x-auto md:block">
          <table className="report-table w-full min-w-[40rem] text-sm">
            <caption className="sr-only">Statement lines with running balance, oldest first</caption>
            <thead><tr className="border-b border-border text-left text-muted-foreground">
              <th scope="col" className={th}>Date</th><th scope="col" className={th}>Description</th><th scope="col" className={th}>Kind</th>
              <th scope="col" className={cn(th, "text-right")}>In</th><th scope="col" className={cn(th, "text-right")}>Out</th>
              <th scope="col" className={cn(th, "text-right")}>Balance</th>
            </tr></thead>
            <tbody>
              <tr className="border-b border-border bg-muted/40 font-medium">
                <td className="px-3 py-2 whitespace-nowrap">{formatLocalDate(r.period.from)}</td>
                <td className="px-3 py-2" colSpan={4}>Starting balance</td>
                <td className={num}>{formatMoney(r.startingBalanceMinor)}</td>
              </tr>
              {r.lines.length === 0 ? (
                <tr><td colSpan={6} className="px-3 py-4 text-center text-muted-foreground">No posted records on this account in the period.</td></tr>
              ) : r.lines.map((l, i) => {
                const href = lineHref(l.kind, l.id);
                return (
                  <tr key={l.id ?? `opening-${i}`} className="border-b border-border">
                    <td className="px-3 py-2 whitespace-nowrap">{formatLocalDate(l.date)}</td>
                    <td className="px-3 py-2">
                      {href ? <Link href={href} className="font-medium hover:underline">{l.description}</Link> : <span className="font-medium">{l.description}</span>}
                      {l.category && l.category !== l.description ? <span className="block text-xs text-muted-foreground">{l.category}</span> : null}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">{LINE_KIND[l.kind]}</td>
                    <td className={cn(num, "text-income")}>{l.amountMinor > 0n ? formatMoney(l.amountMinor) : ""}</td>
                    <td className={cn(num, "text-expense")}>{l.amountMinor < 0n ? formatMoney(-l.amountMinor) : ""}</td>
                    <td className={cn(num, l.balanceMinor < 0n && "text-expense")}>{formatMoney(l.balanceMinor)}</td>
                  </tr>
                );
              })}
              <tr className="bg-muted/40 font-semibold">
                <td className="px-3 py-2 whitespace-nowrap">{formatLocalDate(r.period.asOf)}</td>
                <td className="px-3 py-2" colSpan={4}>Ending balance</td>
                <td className={num}>{formatMoney(r.endingBalanceMinor)}</td>
              </tr>
            </tbody>
          </table>
        </CardContent>
      </Card>
    </>
  );
}

function Annual({ report: r }: { report: AnnualReport }) {
  const thisMonth = r.months.filter((m) => !m.future).at(-1)?.month;
  const points = r.months.filter((m) => !m.future).map((m) => ({ bucket: `${m.month}-01`, incomeMinor: m.incomeMinor, expenseMinor: m.expenseMinor }));
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
        <Figure icon={Landmark} label="Opening balance" value={formatMoney(r.openingBalanceMinor)} note={`End of ${r.year - 1}`} />
        <Figure icon={ArrowDownLeft} tone="income" label="Income" value={formatMoney(r.incomeMinor)} href={historyHref({ type: "income", from: r.period.from, to: r.period.to, status: "posted" })} note="View in History" />
        <Figure icon={ArrowUpRight} tone="expense" label="Expenses" value={formatMoney(r.expenseMinor)} href={historyHref({ type: "expense", from: r.period.from, to: r.period.to, status: "posted" })} note="View in History" />
        <Figure icon={Scale} label="Net cash flow" value={formatMoney(r.netMinor, { signDisplay: "always" })} note="Income minus expenses" />
        <Figure strong icon={Wallet} label="Closing balance" value={formatMoney(r.closingBalanceMinor)} note={`End of ${formatLocalDate(r.period.asOf)}`} />
      </div>
      {r.openingMovementsMinor !== 0n ? (
        <p className="text-sm text-muted-foreground">New account opening balances this year: <span className="font-semibold text-foreground">{formatMoney(r.openingMovementsMinor, { signDisplay: "always" })}</span> (not income).</p>
      ) : null}
      <div className="grid gap-4 2xl:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Income vs expenses by month</CardTitle></CardHeader>
          <CardContent>
            {r.incomeMinor > 0n || r.expenseMinor > 0n ? (
              <TrendChart points={points} granularity="month" incomeMinor={r.incomeMinor} expenseMinor={r.expenseMinor} />
            ) : <p className="text-muted-foreground">Nothing recorded in {r.year}.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Monthly totals</CardTitle></CardHeader>
          <CardContent tabIndex={0} role="region" aria-label="Monthly totals (scrolls sideways)" className="overflow-x-auto">
            <table className="report-table w-full text-sm">
              <caption className="sr-only">Income, expenses and net cash flow per month of {r.year}</caption>
              <thead><tr className="border-b border-border text-left text-muted-foreground">
                <th scope="col" className={th}>Month</th><th scope="col" className={cn(th, "text-right")}>Income</th>
                <th scope="col" className={cn(th, "text-right")}>Expenses</th><th scope="col" className={cn(th, "text-right")}>Net</th>
              </tr></thead>
              <tbody>
                {r.months.map((m) => (
                  <tr key={m.month} className={cn("border-b border-border", m.month === thisMonth && "bg-accent/50 font-semibold", m.future && "text-muted-foreground")}
                    aria-current={m.month === thisMonth ? "date" : undefined}>
                    <th scope="row" className="whitespace-nowrap px-3 py-1.5 text-left font-normal">{MONTHS[Number(m.month.slice(5)) - 1]} {r.year}</th>
                    <td className={num}>{m.future ? "—" : formatMoney(m.incomeMinor)}</td>
                    <td className={num}>{m.future ? "—" : formatMoney(m.expenseMinor)}</td>
                    <td className={num}>{m.future ? "—" : formatMoney(m.netMinor, { signDisplay: "always" })}</td>
                  </tr>
                ))}
                <tr className="font-semibold">
                  <th scope="row" className="px-3 py-2 text-left">Year</th>
                  <td className={num}>{formatMoney(r.incomeMinor)}</td>
                  <td className={num}>{formatMoney(r.expenseMinor)}</td>
                  <td className={num}>{formatMoney(r.netMinor, { signDisplay: "always" })}</td>
                </tr>
              </tbody>
            </table>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
