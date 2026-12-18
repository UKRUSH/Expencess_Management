import { CalendarDays, Landmark } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AccountsManager } from "@/app/(protected)/accounts/accounts-manager";
import { NoLedger } from "@/components/feedback/no-ledger";
import { PageSkeleton } from "@/components/feedback/page-skeleton";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addDays, formatLocalDate, isValidLocalDate, startOfMonth, todayLocalDate } from "@/lib/dates";
import { getLedgerBalances } from "@/lib/finance/balances";
import { getLedgerContext } from "@/lib/finance/ledger-context";
import { listAccounts } from "@/lib/finance/setup";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Accounts" };

export default function AccountsPage({ searchParams }: PageProps<"/accounts">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AccountsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function AccountsContent({ searchParams }: { searchParams: PageProps<"/accounts">["searchParams"] }) {
  const { user, active } = await getLedgerContext();
  if (!active) {
    return (
      <>
        <PageHeader title="Accounts" />
        <NoLedger />
      </>
    );
  }

  const today = todayLocalDate();
  const requested = (await searchParams).asOf;
  // A bad or future date falls back to today rather than failing the page.
  const asOf = typeof requested === "string" && isValidLocalDate(requested) && requested <= today ? requested : today;
  const isToday = asOf === today;

  const [accounts, balances] = await Promise.all([
    listAccounts(user, active.id),
    getLedgerBalances(user, active.id, asOf),
  ]);
  const readOnly = active.archivedAt !== null;
  const activeCount = accounts.filter((a) => a.archivedAt === null).length;
  const archivedCount = accounts.length - activeCount;
  const overdrawnCount = balances.accounts.filter((b) => b.opened && b.balanceMinor < 0n).length;
  const endOfLastMonth = addDays(startOfMonth(today), -1);
  const endOfLastYear = `${Number(today.slice(0, 4)) - 1}-12-31`;

  return (
    <>
      <PageHeader title="Accounts" description={`${active.name} ledger · where its money is kept`} />
      {readOnly ? <Alert>This ledger is archived. It can be viewed but not changed.</Alert> : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <section aria-label="Ledger balance" className="dash-hero dash-rise flex flex-col justify-between gap-5 rounded-2xl p-5 sm:p-7 lg:col-span-2" style={{ "--rise": 0 } as React.CSSProperties}>
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-semibold">Ledger balance {isToday ? "now" : `at the end of ${formatLocalDate(asOf)}`}</p>
              <p data-ledger-total className="mt-1 break-words font-bold leading-tight">
                <span className="text-2xl">LKR </span>
                <span className="text-4xl tracking-tight sm:text-5xl">{formatMoney(balances.totalMinor, { showCurrency: false })}</span>
              </p>
              <p className="mt-1 text-sm text-white/90">All accounts, including archived ones. Transfers don&apos;t change it.</p>
            </div>
            <span className="dash-chip size-11 bg-white/15 ring-1 ring-white/25" aria-hidden="true">
              <Landmark className="size-5" />
            </span>
          </div>
          <ul className="flex flex-wrap gap-2 text-sm" aria-label="Accounts summary">
            <li className="rounded-full bg-white/12 px-3 py-1.5 ring-1 ring-white/20">
              <span className="font-semibold">{activeCount}</span> active
            </li>
            {archivedCount > 0 ? (
              <li className="rounded-full bg-white/12 px-3 py-1.5 ring-1 ring-white/20"><span className="font-semibold">{archivedCount}</span> archived</li>
            ) : null}
            {overdrawnCount > 0 ? (
              <li className="rounded-full bg-white px-3 py-1.5 font-semibold text-red-700">{overdrawnCount} overdrawn</li>
            ) : null}
          </ul>
        </section>

        <Card className="dash-rise" style={{ "--rise": 1 } as React.CSSProperties}>
          <CardContent className="flex h-full flex-col gap-4 pt-5 sm:pt-6">
            <div className="flex items-start gap-3">
              <span className="dash-chip dash-chip-neutral size-9" aria-hidden="true"><CalendarDays className="size-4" /></span>
              <div>
                <p className="font-semibold">Balances on a date</p>
                <p className="text-sm text-muted-foreground">See every account as it stood at the end of a day.</p>
              </div>
            </div>
            <form method="get" className="flex flex-wrap items-end gap-2" aria-label="Show balances on a date">
              <div className="flex flex-col gap-2">
                <Label htmlFor="asOf">Balances as of</Label>
                <Input id="asOf" name="asOf" type="date" defaultValue={asOf} max={today} required className="w-auto" />
              </div>
              <Button type="submit" variant="outline">Show</Button>
            </form>
            <nav aria-label="Date shortcuts" className="mt-auto flex flex-wrap gap-2">
              {[
                { label: "Today", href: "/accounts", current: isToday },
                { label: "End of last month", href: `/accounts?asOf=${endOfLastMonth}`, current: asOf === endOfLastMonth },
                { label: "End of last year", href: `/accounts?asOf=${endOfLastYear}`, current: asOf === endOfLastYear },
              ].map((shortcut) => (
                <Link key={shortcut.label} href={shortcut.href} aria-current={shortcut.current ? "page" : undefined}
                  className={cn("inline-flex h-9 items-center rounded-full border border-border px-3 text-sm font-medium transition-colors",
                    shortcut.current ? "bg-accent font-semibold text-primary-text" : "hover:bg-accent")}>
                  {shortcut.label}
                </Link>
              ))}
            </nav>
          </CardContent>
        </Card>
      </div>

      <AccountsManager
        ledgerId={active.id}
        accounts={accounts}
        balances={balances.accounts}
        asOf={asOf}
        isToday={isToday}
        today={today}
        readOnly={readOnly}
      />
    </>
  );
}
