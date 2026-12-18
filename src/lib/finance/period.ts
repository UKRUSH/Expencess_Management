/**
 * Dashboard period selection and small display helpers (spec §3.2). Pure and
 * framework-free, so they are unit tested and safe on server and client.
 */
import { APP_TIMEZONE } from "@/lib/config/app";
import {
  addDays,
  DATE_RANGE_PRESET_LABELS,
  DATE_RANGE_PRESETS,
  type DateRangePreset,
  endOfMonth,
  formatLocalDate,
  isValidLocalDate,
  rangeForPreset,
} from "@/lib/dates";

export const MAX_PERIOD_DAYS = 3660;

export interface DashboardPeriod {
  key: DateRangePreset | "custom";
  from: string;
  to: string;
  label: string;
  /** True when a requested custom range was invalid and the default was used instead. */
  fellBack: boolean;
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/**
 * ?range=this-month|last-month|this-year|custom (&from=&to= for custom).
 * Default: this month. A custom range must start today or earlier, end on or
 * after its start, and span at most ten years; otherwise this month is used.
 */
export function resolvePeriod(params: { range?: string; from?: string; to?: string }, today: string): DashboardPeriod {
  const preset = (DATE_RANGE_PRESETS as readonly string[]).includes(params.range ?? "") ? (params.range as DateRangePreset) : null;
  if (preset) return { key: preset, ...rangeForPreset(preset, today), label: DATE_RANGE_PRESET_LABELS[preset], fellBack: false };

  if (params.range === "custom") {
    const { from, to } = params;
    if (isValidLocalDate(from) && isValidLocalDate(to) && from <= today && from <= to && daysBetween(from, to) <= MAX_PERIOD_DAYS) {
      return { key: "custom", from, to, label: `${formatLocalDate(from)} – ${formatLocalDate(to)}`, fellBack: false };
    }
    return { key: "this-month", ...rangeForPreset("this-month", today), label: DATE_RANGE_PRESET_LABELS["this-month"], fellBack: true };
  }
  return { key: "this-month", ...rangeForPreset("this-month", today), label: DATE_RANGE_PRESET_LABELS["this-month"], fellBack: false };
}

/** Hour of day (0-23) in the app zone. */
export function localHour(now: Date = new Date(), timeZone: string = APP_TIMEZONE): number {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(now));
  return hour === 24 ? 0 : hour;
}

/** "Good morning" before 12:00, "Good afternoon" before 17:00, then "Good evening" (Asia/Colombo). */
export function greeting(hour: number, name?: string | null): string {
  const part = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const trimmed = name?.trim();
  return trimmed ? `${part}, ${trimmed}` : part;
}

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** Trend bucket label: "5 Nov" for a day, "Nov 2026" for a month. */
export function bucketLabel(bucket: string, granularity: "day" | "month"): string {
  const [y, m, d] = bucket.split("-").map(Number) as [number, number, number];
  return granularity === "month" ? `${MONTHS_SHORT[m - 1]} ${y}` : `${d} ${MONTHS_SHORT[m - 1]}`;
}

/**
 * Clean axis ticks for a maximum in minor units: 0 and 4 equal steps of
 * 1, 2 or 5 x 10^n whole rupees. Always at least one rupee per step.
 */
export function axisTicks(maxMinor: bigint): bigint[] {
  const maxMajor = Number(maxMinor) / 100;
  if (!(maxMajor > 0)) return [0n, 100n];
  const rough = maxMajor / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((f) => f * magnitude).find((s) => s >= rough) ?? 10 * magnitude;
  const stepMinor = BigInt(Math.max(1, Math.round(step))) * 100n;
  const ticks: bigint[] = [0n];
  while (ticks.at(-1)! < maxMinor) ticks.push(ticks.at(-1)! + stepMinor);
  return ticks;
}

/**
 * Axis label in rupees: full under 10,000 ("2,500"), compact from there on
 * ("20K", "1.5M"). Pass the axis maximum so one axis uses one style.
 */
export function axisLabel(minor: bigint, axisMaxMinor: bigint): string {
  const major = Number(minor / 100n);
  if (Number(axisMaxMinor / 100n) < 10_000) return major.toLocaleString("en-US");
  const units: [number, string][] = [[1e9, "B"], [1e6, "M"], [1e3, "K"]];
  for (const [size, suffix] of units) {
    if (Math.abs(major) >= size) return `${Number((major / size).toFixed(1))}${suffix}`;
  }
  return major.toLocaleString("en-US");
}

/** Fold a ranked list into its first `keep` items plus one "Other" total. */
export function foldTail<T>(items: T[], keep: number, total: (item: T) => bigint): { shown: T[]; otherMinor: bigint; otherCount: number } {
  const shown = items.slice(0, keep);
  const rest = items.slice(keep);
  return { shown, otherMinor: rest.reduce((sum, item) => sum + total(item), 0n), otherCount: rest.length };
}

/** History link for a dashboard metric or category (spec §3.2: metrics open filtered history). */
export function historyHref(filters: Record<string, string | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  const query = params.toString();
  return query ? `/transactions?${query}` : "/transactions";
}

/**
 * The comparison period for a report (spec §6: "previous-period comparison").
 * Whole calendar months compare with the same number of whole months just
 * before (March 2024 -> February 2024, with its leap day; a year -> the
 * previous year). Any other range compares with the same number of days
 * immediately before it.
 */
export function previousPeriod(from: string, to: string): { from: string; to: string } {
  const [fy, fm, fd] = from.split("-").map(Number) as [number, number, number];
  const [ty, tm] = to.split("-").map(Number) as [number, number, number];
  const prevTo = addDays(from, -1);
  if (fd === 1 && to === endOfMonth(to)) {
    const months = (ty * 12 + tm) - (fy * 12 + fm) + 1;
    const startIndex = fy * 12 + (fm - 1) - months;
    const year = Math.floor(startIndex / 12);
    const month = (startIndex % 12) + 1;
    return { from: `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-01`, to: prevTo };
  }
  const days = daysBetween(from, to);
  return { from: addDays(prevTo, -days), to: prevTo };
}

/** Calendar year bounds. */
export function yearRange(year: number): { from: string; to: string } {
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}

/**
 * What the dashboard compares a period with: the SAME STRETCH of the previous
 * period, so a month in progress isn't compared with a whole month.
 *   This month (1-18 Dec) -> 1-18 Nov;  this year (1 Jan-18 Dec) -> 1 Jan-18 Dec last year;
 *   last month -> the month before;     custom -> the same number of days just before.
 * Day numbers past the end of the shorter month are clamped (31 Mar -> 29 Feb).
 */
export function comparisonPeriod(period: DashboardPeriod, today: string): { from: string; to: string; label: string } {
  const end = period.to < today ? period.to : today;
  const shift = (date: string, months: number) => {
    const [y, m, d] = date.split("-").map(Number) as [number, number, number];
    const index = y * 12 + (m - 1) + months;
    const year = Math.floor(index / 12);
    const month = (index % 12) + 1;
    const first = `${year}-${String(month).padStart(2, "0")}-01`;
    const last = endOfMonth(first);
    const day = Math.min(d, Number(last.slice(8)));
    return `${first.slice(0, 8)}${String(day).padStart(2, "0")}`;
  };
  const labelOf = (from: string, to: string) => {
    const [fy, fm, fd] = from.split("-").map(Number) as [number, number, number];
    const [ty, tm, td] = to.split("-").map(Number) as [number, number, number];
    if (fy === ty && fm === tm) return `${fd}–${td} ${MONTHS_SHORT[tm - 1]}`;
    if (fy === ty) return `${fd} ${MONTHS_SHORT[fm - 1]} – ${td} ${MONTHS_SHORT[tm - 1]} ${ty}`;
    return `${formatLocalDate(from)} – ${formatLocalDate(to)}`;
  };
  let from: string;
  let to: string;
  switch (period.key) {
    case "this-month":
      from = shift(period.from, -1);
      to = shift(end, -1);
      break;
    case "this-year":
      from = shift(period.from, -12);
      to = shift(end, -12);
      break;
    case "last-month":
      ({ from, to } = previousPeriod(period.from, period.to));
      break;
    default:
      ({ from, to } = previousPeriod(period.from, end));
  }
  return { from, to, label: labelOf(from, to) };
}

/** Change from `previous` to `current` in whole percent, or null when there is nothing to compare with. */
export function percentChange(current: bigint, previous: bigint): number | null {
  if (previous === 0n) return null;
  return Math.round(Number(((current - previous) * 1000n) / (previous < 0n ? -previous : previous)) / 10);
}
