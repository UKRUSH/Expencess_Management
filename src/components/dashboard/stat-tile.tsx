import { ArrowDownLeft, ArrowUpRight, Minus, Scale, TrendingDown, TrendingUp, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { percentChange } from "@/lib/finance/period";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

const KINDS = {
  income: { icon: ArrowDownLeft, chip: "dash-chip-income", upIsGood: true },
  expense: { icon: ArrowUpRight, chip: "dash-chip-expense", upIsGood: false },
  net: { icon: Scale, chip: "dash-chip-neutral", upIsGood: true },
} as const satisfies Record<string, { icon: LucideIcon; chip: string; upIsGood: boolean }>;

/**
 * KPI tile (dataviz stat tile): label, value, and a delta against the same
 * stretch of the previous period. The delta says "more"/"less" in words, so
 * colour (good = income tone, bad = expense tone) is never the only cue.
 */
export function StatTile({
  kind,
  label,
  valueMinor,
  previousMinor,
  compareLabel,
  href,
  index = 0,
}: {
  kind: keyof typeof KINDS;
  label: string;
  valueMinor: bigint;
  previousMinor: bigint;
  compareLabel: string;
  href: string;
  index?: number;
}) {
  const { icon: Icon, chip, upIsGood } = KINDS[kind];
  const value = kind === "net" ? formatMoney(valueMinor, { signDisplay: "always" }) : formatMoney(valueMinor);
  return (
    <Link href={href} className="dash-rise rounded-xl" style={{ "--rise": index + 2 } as React.CSSProperties}>
      <Card className="dash-lift h-full hover:bg-accent/40">
        <CardContent className="flex h-full flex-col gap-3 pt-5 sm:pt-6">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-medium text-muted-foreground">{label}</p>
            <span className={cn("dash-chip size-9", chip)} aria-hidden="true">
              <Icon className="size-4" />
            </span>
          </div>
          <p className="break-words text-2xl font-semibold">{value}</p>
          <Delta kind={kind} current={valueMinor} previous={previousMinor} compareLabel={compareLabel} upIsGood={upIsGood} />
        </CardContent>
      </Card>
    </Link>
  );
}

function Delta({ kind, current, previous, compareLabel, upIsGood }: {
  kind: keyof typeof KINDS; current: bigint; previous: bigint; compareLabel: string; upIsGood: boolean;
}) {
  // Net can change sign, so it shows the difference in money; income/expense show a percentage.
  if (kind === "net") {
    const diff = current - previous;
    const tone = diff === 0n ? "text-muted-foreground" : (diff > 0n) === upIsGood ? "text-income" : "text-expense";
    return (
      <p className={cn("mt-auto flex items-center gap-1.5 text-sm font-medium", tone)}>
        <DeltaIcon direction={diff > 0n ? "up" : diff < 0n ? "down" : "same"} />
        <span>{diff === 0n ? "Same as" : `${formatMoney(diff, { signDisplay: "always" })} vs`} {compareLabel}</span>
      </p>
    );
  }
  const change = percentChange(current, previous);
  if (change === null) {
    return <p className="mt-auto text-sm text-muted-foreground">Nothing in {compareLabel} to compare with</p>;
  }
  const direction = change > 0 ? "up" : change < 0 ? "down" : "same";
  const tone = direction === "same" ? "text-muted-foreground" : (direction === "up") === upIsGood ? "text-income" : "text-expense";
  return (
    <p className={cn("mt-auto flex items-center gap-1.5 text-sm font-medium", tone)}>
      <DeltaIcon direction={direction} />
      <span>
        {direction === "same"
          ? `Same as ${compareLabel}`
          : change >= 200
            ? `${(Number(current) / Number(previous)).toFixed(1)} times ${compareLabel}`
            : `${Math.abs(change)}% ${direction === "up" ? "more" : "less"} than ${compareLabel}`}
      </span>
    </p>
  );
}

function DeltaIcon({ direction }: { direction: "up" | "down" | "same" }) {
  const Icon = direction === "up" ? TrendingUp : direction === "down" ? TrendingDown : Minus;
  return <Icon className="size-4 shrink-0" aria-hidden="true" />;
}
