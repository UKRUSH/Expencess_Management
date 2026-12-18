import { ArrowLeftRight, ChevronRight } from "lucide-react";
import Link from "next/link";
import { Money } from "@/components/finance/money";
import { TransactionRow } from "@/components/finance/transaction-row";
import { Badge } from "@/components/ui/badge";
import { formatLocalDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { Activity, Transfer } from "@/types/domain";

/** One history line: an income/expense entry, or a transfer (spec §6: transfers distinguished). */
export function ActivityRow({ activity, showDate = true }: { activity: Activity; /** Off inside a day group. */ showDate?: boolean }) {
  return activity.kind === "transaction"
    ? <TransactionRow transaction={activity.item} showDate={showDate} />
    : <TransferRow transfer={activity.item} showDate={showDate} />;
}

/**
 * A transfer is neither income nor expense: unsigned amount, neutral colour,
 * an icon and a "Transfer" label (never colour alone, spec §13).
 */
export function TransferRow({ transfer: x, showDate = true }: { transfer: Transfer; showDate?: boolean }) {
  const voided = x.status === "void";
  return (
    <li>
      <Link href={`/transfers/${x.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-accent sm:px-5">
        <ArrowLeftRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className={cn("truncate font-semibold", voided && "text-muted-foreground line-through")}>
            <span className="sr-only">Transfer: </span>
            {x.fromAccountName} → {x.toAccountName}
          </p>
          <p className="truncate text-sm text-muted-foreground">
            {[showDate ? formatLocalDate(x.transferDate) : null, x.notes].filter(Boolean).join(" · ") || "Between accounts"}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <Money minor={x.amountMinor} className={cn("font-semibold", voided && "text-muted-foreground line-through")} />
          {voided ? <Badge variant="muted">Void</Badge> : <Badge variant="outline">Transfer</Badge>}
        </div>
        <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Link>
    </li>
  );
}
