import { formatFlowAmount, formatMoney, type FlowDirection } from "@/lib/money";
import { cn } from "@/lib/utils";

interface MoneyProps {
  /** Amount in minor units. */
  minor: bigint;
  /**
   * Income/expense: shows +/- and colour. Colour is never the only cue, because
   * the sign and the surrounding label carry the meaning (spec §13).
   */
  direction?: FlowDirection;
  className?: string;
}

/** Exact LKR amount with tabular figures. */
export function Money({ minor, direction, className }: MoneyProps) {
  const text = direction ? formatFlowAmount(minor, direction) : formatMoney(minor);
  return (
    <span
      className={cn(
        "tabular-nums whitespace-nowrap",
        direction === "income" && "text-income",
        direction === "expense" && "text-expense",
        className,
      )}
    >
      {text}
    </span>
  );
}
