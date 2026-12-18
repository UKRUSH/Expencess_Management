import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { addDays, formatLocalDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import type { LedgerSummary } from "@/types/domain";

/**
 * The period as a small reconciliation: opening + income - expenses
 * (+ new account opening balances) = closing. Links to the full report.
 */
export function PeriodGlance({ summary, label, reportHref }: { summary: LedgerSummary; label: string; reportHref: string }) {
  const rows: { label: string; value: string; note?: string; strong?: boolean }[] = [
    { label: "Opening balance", value: formatMoney(summary.openingBalanceMinor), note: `End of ${formatLocalDate(addDays(summary.from, -1))}` },
    { label: "+ Income", value: formatMoney(summary.incomeMinor) },
    { label: "− Expenses", value: formatMoney(summary.expenseMinor) },
    ...(summary.openingMovementsMinor !== 0n
      ? [{ label: "+ New account opening balances", value: formatMoney(summary.openingMovementsMinor), note: "Not income" }]
      : []),
    { label: "= Closing balance", value: formatMoney(summary.closingBalanceMinor), note: `End of ${formatLocalDate(summary.asOf)}`, strong: true },
  ];
  return (
    <Card className="dash-rise h-full" style={{ "--rise": 1 } as React.CSSProperties}>
      <CardHeader className="pb-2">
        <CardTitle>{label} at a glance</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <dl className="flex flex-col">
          {rows.map((row) => (
            <div key={row.label} className={row.strong ? "flex items-baseline justify-between gap-3 border-t border-border pt-2 font-semibold" : "flex items-baseline justify-between gap-3 py-1"}>
              <dt className="text-sm">
                {row.label}
                {row.note ? <span className="block text-xs font-normal text-muted-foreground">{row.note}</span> : null}
              </dt>
              <dd className="tabular-nums">{row.value}</dd>
            </div>
          ))}
        </dl>
        <Link href={reportHref} className="inline-flex h-11 items-center gap-1 self-start text-sm font-semibold text-primary-text hover:underline">
          Full report <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </CardContent>
    </Card>
  );
}
