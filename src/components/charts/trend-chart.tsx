"use client";

import { useId, useState } from "react";
import { axisLabel, axisTicks, bucketLabel } from "@/lib/finance/period";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { TrendPoint } from "@/types/domain";

interface TrendChartProps {
  points: TrendPoint[];
  granularity: "day" | "month";
  incomeMinor: bigint;
  expenseMinor: bigint;
}

const SERIES = [
  { key: "incomeMinor", label: "Income", className: "bg-chart-income" },
  { key: "expenseMinor", label: "Expenses", className: "bg-chart-expense" },
] as const;

const pct = (value: bigint, max: bigint) => (max === 0n ? 0 : Number((value * 10_000n) / max) / 100);

/**
 * Income vs expenses per day or month (spec §3.2). Grouped columns in a
 * validated colour-blind-safe pair, a legend with the period totals, a
 * hover/focus readout for each bucket, and a table view with every value.
 */
export function TrendChart({ points, granularity, incomeMinor, expenseMinor }: TrendChartProps) {
  const [active, setActive] = useState<number | null>(null);
  const titleId = useId();
  const max = points.reduce((m, p) => (p.incomeMinor > m ? p.incomeMinor : p.expenseMinor > m ? p.expenseMinor : m), 0n);
  const ticks = axisTicks(max);
  const top = ticks.at(-1)!;
  const labelEvery = Math.max(1, Math.ceil(points.length / 6));
  const current = active === null ? null : points[active];
  const totals = { incomeMinor, expenseMinor };

  return (
    <figure className="flex flex-col gap-4" aria-labelledby={titleId}>
      <figcaption id={titleId} className="sr-only">
        Income and expenses per {granularity}
      </figcaption>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-label="Legend">
        {SERIES.map((s) => (
          <li key={s.key} className="flex items-center gap-2">
            <span className={cn("size-3 rounded-[3px]", s.className)} aria-hidden="true" />
            <span className="text-muted-foreground">{s.label}</span>
            <span className="font-semibold">{formatMoney(totals[s.key])}</span>
          </li>
        ))}
      </ul>

      <div className="relative">
        <div className="relative ml-12 h-48" onMouseLeave={() => setActive(null)}>
          {/* Recessive hairline grid with clean ticks */}
          {ticks.map((tick) => (
            <div key={tick.toString()} className="pointer-events-none absolute inset-x-0 border-t border-border"
              style={{ bottom: `${pct(tick, top)}%` }} aria-hidden="true">
              <span className="absolute -left-12 w-10 -translate-y-1/2 text-right text-xs tabular-nums text-muted-foreground">
                {axisLabel(tick, top)}
              </span>
            </div>
          ))}
          <div className="absolute inset-0 flex items-end" role="list" aria-label="Values per period">
            {points.map((p, i) => (
              <div
                key={p.bucket}
                role="listitem"
                tabIndex={0}
                aria-label={`${bucketLabel(p.bucket, granularity)}: income ${formatMoney(p.incomeMinor)}, expenses ${formatMoney(p.expenseMinor)}`}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                className={cn(
                  "flex h-full min-w-0 flex-1 items-end justify-center gap-[2px] px-px outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
                  active === i && "bg-accent/60",
                )}
              >
                {SERIES.map((s) => (
                  <span key={s.key} className={cn("w-full max-w-6 rounded-t-[4px]", s.className)}
                    style={{ height: `${pct(p[s.key], top)}%` }} aria-hidden="true" />
                ))}
              </div>
            ))}
          </div>
          {current ? (
            <div role="status" className="pointer-events-none absolute -top-2 z-10 min-w-40 -translate-x-1/2 -translate-y-full rounded-lg border border-border bg-popover px-3 py-2 text-sm shadow-md"
              style={{ left: `${Math.min(85, Math.max(15, ((active! + 0.5) / points.length) * 100))}%` }}>
              <p className="text-muted-foreground">{bucketLabel(current.bucket, granularity)}</p>
              {SERIES.map((s) => (
                <p key={s.key} className="flex items-center gap-2">
                  <span className={cn("h-0.5 w-3 rounded-full", s.className)} aria-hidden="true" />
                  <span className="font-semibold tabular-nums">{formatMoney(current[s.key])}</span>
                  <span className="text-muted-foreground">{s.label}</span>
                </p>
              ))}
            </div>
          ) : null}
        </div>
        <div className="ml-12 mt-1 flex" aria-hidden="true">
          {points.map((p, i) => (
            <span key={p.bucket} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center text-xs text-muted-foreground">
              {i % labelEvery === 0 ? bucketLabel(p.bucket, granularity) : ""}
            </span>
          ))}
        </div>
      </div>

      <details className="text-sm">
        <summary className="flex h-11 cursor-pointer items-center font-semibold text-primary-text">Show as table</summary>
        <div tabIndex={0} role="region" aria-label="Values per period (scrolls)" className="max-h-72 overflow-auto rounded-lg border border-border">
          <table className="w-full text-left">
            <caption className="sr-only">Income and expenses per {granularity}</caption>
            <thead className="sticky top-0 bg-card">
              <tr className="border-b border-border">
                <th scope="col" className="px-3 py-2 font-semibold">{granularity === "day" ? "Day" : "Month"}</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Income</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Expenses</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Net</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.bucket} className="border-b border-border last:border-0">
                  <th scope="row" className="px-3 py-1.5 font-normal">{bucketLabel(p.bucket, granularity)}</th>
                  <td className="px-3 py-1.5 text-right tabular-nums">{formatMoney(p.incomeMinor)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{formatMoney(p.expenseMinor)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{formatMoney(p.incomeMinor - p.expenseMinor, { signDisplay: "always" })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
