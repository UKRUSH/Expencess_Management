import Link from "next/link";
import { foldTail, historyHref } from "@/lib/finance/period";
import { formatMoney } from "@/lib/money";
import type { CategoryTotal } from "@/types/domain";

const KEEP = 6;

/**
 * Spending by category (spec §3.2): ranked horizontal bars in one hue,
 * largest first, the tail folded into "Other". Every value and share is
 * written out, so the list is its own table view; each category opens its
 * filtered history.
 */
export function CategoryBars({
  categories,
  totalMinor,
  from,
  to,
}: {
  categories: CategoryTotal[];
  totalMinor: bigint;
  from: string;
  to: string;
}) {
  const { shown, otherMinor, otherCount } = foldTail(categories, KEEP, (c) => c.totalMinor);
  const max = shown[0]?.totalMinor ?? 0n;
  const share = (value: bigint) => (totalMinor === 0n ? "0%" : `${Math.round(Number((value * 1000n) / totalMinor)) / 10}%`);
  const width = (value: bigint) => (max === 0n ? 0 : Math.max(1, Number((value * 1000n) / max) / 10));

  const rows = [
    ...shown.map((c) => ({
      key: c.categoryId,
      name: c.archived ? `${c.name} (archived)` : c.name,
      value: c.totalMinor,
      href: historyHref({ type: "expense", categoryId: c.categoryId, from, to, status: "posted" }),
    })),
    ...(otherCount > 0
      ? [{ key: "other", name: `Other (${otherCount} ${otherCount === 1 ? "category" : "categories"})`, value: otherMinor,
           href: historyHref({ type: "expense", from, to, status: "posted" }) }]
      : []),
  ];

  return (
    <ul className="flex flex-col gap-1" aria-label="Expenses by category, largest first">
      {rows.map((row) => (
        <li key={row.key}>
          <Link href={row.href} className="block rounded-lg px-2 py-2 transition-colors hover:bg-accent focus-visible:bg-accent">
            <span className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate font-medium">{row.name}</span>
              <span className="shrink-0 tabular-nums">
                <span className="font-semibold">{formatMoney(row.value)}</span>
                <span className="text-muted-foreground"> · {share(row.value)}</span>
              </span>
            </span>
            <span className="mt-1.5 block h-3" aria-hidden="true">
              <span className="block h-full rounded-r-[4px] bg-chart-expense" style={{ width: `${width(row.value)}%` }} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
