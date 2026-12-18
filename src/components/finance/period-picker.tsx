import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SegmentedLinks } from "@/components/ui/segmented-links";
import type { DashboardPeriod } from "@/lib/finance/period";
import { cn } from "@/lib/utils";

/**
 * Period presets plus a custom range (spec §3.2, §6). Works without
 * JavaScript: presets are links and the custom range is a GET form; `keep`
 * carries other query parameters (e.g. report kind, account) along.
 */
export function PeriodPicker({
  basePath,
  period,
  today,
  keep = {},
}: {
  basePath: string;
  period: DashboardPeriod;
  today: string;
  keep?: Record<string, string | undefined>;
}) {
  const href = (range: string) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(keep)) if (value) params.set(key, value);
    params.set("range", range);
    return `${basePath}?${params.toString()}`;
  };
  return (
    <div className="flex flex-col gap-2">
      <SegmentedLinks
        label="Period"
        segments={[
          { href: href("this-month"), label: "This month", active: period.key === "this-month" },
          { href: href("last-month"), label: "Last month", active: period.key === "last-month" },
          { href: href("this-year"), label: "This year", active: period.key === "this-year" },
        ]}
      />
      <details className="group" open={period.key === "custom" || period.fellBack}>
        <summary className={cn("flex h-11 cursor-pointer items-center text-sm font-semibold text-primary-text",
          period.key === "custom" && "underline")}>
          Custom range{period.key === "custom" ? `: ${period.label}` : "…"}
        </summary>
        <form method="get" action={basePath} className="flex flex-wrap items-end gap-2 pb-2" aria-label="Custom period">
          {Object.entries(keep).map(([key, value]) => (value ? <input key={key} type="hidden" name={key} value={value} /> : null))}
          <input type="hidden" name="range" value="custom" />
          <div className="flex flex-col gap-1">
            <Label htmlFor="period-from">From</Label>
            <Input id="period-from" name="from" type="date" required max={today} defaultValue={period.from} className="w-auto" />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="period-to">To</Label>
            <Input id="period-to" name="to" type="date" required defaultValue={period.to} className="w-auto" />
          </div>
          <Button type="submit" variant="outline">Show</Button>
        </form>
      </details>
    </div>
  );
}
