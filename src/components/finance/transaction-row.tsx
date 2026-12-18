import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { Money } from "@/components/finance/money";
import { Badge } from "@/components/ui/badge";
import { formatLocalDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { Transaction } from "@/types/domain";

/**
 * One entry in a list: title (or category), date and account, signed amount
 * (+ income / - expense, spec §15), and a Void badge when voided.
 */
export function TransactionRow({ transaction: t, showDate = true }: { transaction: Transaction; /** Off inside a day group, whose header shows the date. */ showDate?: boolean }) {
  const voided = t.status === "void";
  return (
    <li>
      <Link
        href={`/transactions/${t.id}`}
        className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-accent sm:px-5"
      >
        <div className="min-w-0 flex-1">
          <p className={cn("truncate font-semibold", voided && "text-muted-foreground line-through")}>
            {t.title ?? t.categoryName}
          </p>
          <p className="truncate text-sm text-muted-foreground">
            {showDate ? `${formatLocalDate(t.transactionDate)} · ` : ""}{t.accountName}
            {t.title ? ` · ${t.categoryName}` : ""}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <Money
            minor={t.amountMinor}
            direction={voided ? undefined : t.type}
            className={cn("font-semibold", voided && "text-muted-foreground line-through")}
          />
          {voided ? <Badge variant="muted">Void</Badge> : <span className="sr-only">{t.type === "income" ? "Income" : "Expense"}</span>}
        </div>
        <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Link>
    </li>
  );
}
