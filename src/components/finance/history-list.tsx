"use client";

import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, ChevronDown } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { loadMoreHistoryAction } from "@/app/(protected)/transactions/history-actions";
import { ActivityRow } from "@/components/finance/activity-row";
import { Money } from "@/components/finance/money";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatLocalDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { Activity } from "@/types/domain";

const dateOf = (a: Activity) => (a.kind === "transfer" ? a.item.transferDate : a.item.transactionDate);
const hrefOf = (a: Activity) => (a.kind === "transfer" ? `/transfers/${a.item.id}` : `/transactions/${a.item.id}`);
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** Weekday of a calendar date, computed in UTC so server and browser agree. */
const weekday = (date: string) => WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]!;

interface Day {
  date: string;
  items: Activity[];
  /** Posted income minus posted expenses on this day (transfers and voids excluded). */
  netMinor: bigint;
}

function groupByDay(items: Activity[]): Day[] {
  const days: Day[] = [];
  for (const a of items) {
    const date = dateOf(a);
    let day = days.at(-1);
    if (!day || day.date !== date) {
      day = { date, items: [], netMinor: 0n };
      days.push(day);
    }
    day.items.push(a);
    if (a.kind === "transaction" && a.item.status === "posted") {
      day.netMinor += a.item.type === "income" ? a.item.amountMinor : -a.item.amountMinor;
    }
  }
  return days;
}

function DayNet({ netMinor }: { netMinor: bigint }) {
  if (netMinor === 0n) return null;
  return (
    <span className={cn("text-xs font-semibold tabular-nums", netMinor > 0n ? "text-income" : "text-expense")}>
      <span className="sr-only">Day net </span>
      {formatMoney(netMinor, { signDisplay: "always" })}
    </span>
  );
}

function KindBadge({ activity: a }: { activity: Activity }) {
  if (a.kind === "transfer") {
    return <Badge variant="outline"><ArrowLeftRight className="size-3" aria-hidden="true" />Transfer</Badge>;
  }
  return a.item.type === "income" ? (
    <Badge variant="income"><ArrowDownLeft className="size-3" aria-hidden="true" />Income</Badge>
  ) : (
    <Badge variant="expense"><ArrowUpRight className="size-3" aria-hidden="true" />Expense</Badge>
  );
}

/**
 * History results (spec §6): a table on wide screens, cards on phones, both
 * grouped by day with the day's net. "Load more" fetches the next page by
 * cursor and appends it. The parent remounts this list (key) whenever the
 * ledger or filters change, so it never shows another ledger's or filter's rows.
 */
export function HistoryList({
  ledgerId,
  query,
  initial,
  initialCursor,
  total,
}: {
  ledgerId: string;
  query: string;
  initial: Activity[];
  initialCursor: string | null;
  /** Number of records matching the filters (all pages). */
  total: number;
}) {
  const [items, setItems] = useState(initial);
  const [cursor, setCursor] = useState(initialCursor);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const loadMore = () => {
    if (!cursor) return;
    setError(null);
    startTransition(async () => {
      const result = await loadMoreHistoryAction(ledgerId, query, cursor);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setItems((current) => {
        const seen = new Set(current.map((a) => `${a.kind}:${a.item.id}`));
        return [...current, ...result.page.items.filter((a) => !seen.has(`${a.kind}:${a.item.id}`))];
      });
      setCursor(result.page.nextCursor);
    });
  };

  const days = groupByDay(items);

  return (
    <div className="flex flex-col gap-4">
      {/* Phone: one card per day */}
      <div className="flex flex-col gap-4 md:hidden">
        {days.map((day) => (
          <section key={day.date} aria-label={formatLocalDate(day.date)} className="overflow-hidden rounded-xl border border-border bg-card">
            <h3 className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-4 py-2 text-sm font-semibold">
              <span>
                {formatLocalDate(day.date)} <span className="font-normal text-muted-foreground">· {weekday(day.date)}</span>
              </span>
              {day.items.length > 1 ? <DayNet netMinor={day.netMinor} /> : null}
            </h3>
            <ul className="divide-y divide-border">
              {day.items.map((a) => <ActivityRow key={`${a.kind}:${a.item.id}`} activity={a} showDate={false} />)}
            </ul>
          </section>
        ))}
      </div>

      {/* Wide screens: one table, a header row per day */}
      <div tabIndex={0} role="region" aria-label="History table (scrolls sideways)"
        className="hidden overflow-x-auto rounded-xl border border-border bg-card md:block">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">History, newest first, grouped by day</caption>
          <thead className="bg-muted/40">
            <tr className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
              <th scope="col" className="px-4 py-3 font-semibold">Description</th>
              <th scope="col" className="px-4 py-3 font-semibold">Account</th>
              <th scope="col" className="px-4 py-3 font-semibold">Type</th>
              <th scope="col" className="px-4 py-3 font-semibold">Reference</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold">Amount</th>
            </tr>
          </thead>
          {days.map((day) => (
            <tbody key={day.date} className="border-b border-border last:border-0">
              <tr className="bg-muted/20">
                <th scope="rowgroup" colSpan={4} className="px-4 py-2 text-left text-xs font-semibold">
                  {formatLocalDate(day.date)} <span className="font-normal text-muted-foreground">· {weekday(day.date)}</span>
                </th>
                <td className="px-4 py-2 text-right">{day.items.length > 1 ? <DayNet netMinor={day.netMinor} /> : null}</td>
              </tr>
              {day.items.map((a) => {
                const voided = a.item.status === "void";
                return (
                  <tr key={`${a.kind}:${a.item.id}`} className="group/row border-t border-border transition-colors hover:bg-accent/60">
                    <td className="max-w-80 px-4 py-3">
                      <Link href={hrefOf(a)} className={cn("font-semibold group-hover/row:underline", voided && "text-muted-foreground line-through")}>
                        {a.kind === "transfer" ? "Transfer" : (a.item.title ?? a.item.categoryName)}
                      </Link>
                      {a.kind === "transaction" && a.item.title ? (
                        <span className="block truncate text-muted-foreground">{a.item.categoryName}</span>
                      ) : a.kind === "transfer" && a.item.notes ? (
                        <span className="block truncate text-muted-foreground">{a.item.notes}</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      {a.kind === "transfer" ? `${a.item.fromAccountName} → ${a.item.toAccountName}` : a.item.accountName}
                    </td>
                    <td className="px-4 py-3">
                      <span className="flex flex-wrap items-center gap-1">
                        <KindBadge activity={a} />
                        {voided ? <Badge variant="muted">Void</Badge> : null}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{a.kind === "transaction" ? (a.item.reference ?? "—") : "—"}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <Money minor={a.item.amountMinor}
                        direction={voided || a.kind === "transfer" ? undefined : a.item.type}
                        className={cn("font-semibold", voided && "text-muted-foreground line-through")} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>

      {error ? <Alert variant="destructive" role="alert">{error}</Alert> : null}
      <div className="flex flex-col items-center gap-2">
        {cursor ? (
          <p className="text-sm text-muted-foreground" aria-live="polite">
            Showing {items.length.toLocaleString("en-US")} of {total.toLocaleString("en-US")}
          </p>
        ) : null}
        {cursor ? (
          <Button variant="outline" className="w-full sm:w-auto sm:min-w-48" onClick={loadMore} disabled={pending} aria-disabled={pending}>
            <ChevronDown aria-hidden="true" />
            {pending ? "Loading…" : "Load more"}
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground">That&apos;s everything{items.length > 0 ? ` (${items.length} shown)` : ""}.</p>
        )}
      </div>
    </div>
  );
}
