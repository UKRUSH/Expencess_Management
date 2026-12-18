/**
 * Calendar ("local") dates for postings, openings and report ranges (spec §10, §15).
 *
 * A LocalDate is a "YYYY-MM-DD" string with no time or zone: it maps directly to
 * PostgreSQL DATE. Arithmetic runs on UTC midnight so the server's zone never
 * affects results. "Today" is resolved in the app zone (Asia/Colombo).
 */
import { APP_TIMEZONE } from "@/lib/config/app";

export type LocalDate = string;

const LOCAL_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** month is 1-12. */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

interface DateParts {
  year: number;
  month: number;
  day: number;
}

function parts(date: LocalDate): DateParts {
  const match = LOCAL_DATE_PATTERN.exec(date);
  if (!match) throw new RangeError(`Invalid local date: ${date}`);
  const [, y, m, d] = match;
  return { year: Number(y), month: Number(m), day: Number(d) };
}

function fromParts({ year, month, day }: DateParts): LocalDate {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Strict YYYY-MM-DD with a real calendar day (rejects 2026-02-30, 2025-02-29). */
export function isValidLocalDate(value: unknown): value is LocalDate {
  if (typeof value !== "string") return false;
  const match = LOCAL_DATE_PATTERN.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || year > 9999) return false;
  if (month < 1 || month > 12) return false;
  return day >= 1 && day <= daysInMonth(year, month);
}

/** Today's calendar date in the given IANA zone (default Asia/Colombo). */
export function todayLocalDate(
  timeZone: string = APP_TIMEZONE,
  now: Date = new Date(),
): LocalDate {
  const formatted = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(formatted.find((p) => p.type === type)?.value);
  return fromParts({ year: get("year"), month: get("month"), day: get("day") });
}

/** -1 if a < b, 0 if equal, 1 if a > b. Valid ISO dates sort lexically. */
export function compareLocalDates(a: LocalDate, b: LocalDate): -1 | 0 | 1 {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function toUtcMs(date: LocalDate): number {
  const { year, month, day } = parts(date);
  return Date.UTC(year, month - 1, day);
}

function fromUtcMs(ms: number): LocalDate {
  const d = new Date(ms);
  return fromParts({
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  });
}

export function addDays(date: LocalDate, days: number): LocalDate {
  return fromUtcMs(toUtcMs(date) + days * MS_PER_DAY);
}

export function startOfMonth(date: LocalDate): LocalDate {
  return fromParts({ ...parts(date), day: 1 });
}

export function endOfMonth(date: LocalDate): LocalDate {
  const { year, month } = parts(date);
  return fromParts({ year, month, day: daysInMonth(year, month) });
}

export function startOfYear(date: LocalDate): LocalDate {
  return fromParts({ year: parts(date).year, month: 1, day: 1 });
}

export function endOfYear(date: LocalDate): LocalDate {
  return fromParts({ year: parts(date).year, month: 12, day: 31 });
}

/** Inclusive date range; both ends are calendar dates (spec §5). */
export interface LocalDateRange {
  from: LocalDate;
  to: LocalDate;
}

export const DATE_RANGE_PRESETS = ["this-month", "last-month", "this-year"] as const;
export type DateRangePreset = (typeof DATE_RANGE_PRESETS)[number];

export const DATE_RANGE_PRESET_LABELS: Record<DateRangePreset, string> = {
  "this-month": "This month",
  "last-month": "Last month",
  "this-year": "This year",
};

/** Resolve a preset to an inclusive range relative to `today`. */
export function rangeForPreset(
  preset: DateRangePreset,
  today: LocalDate,
): LocalDateRange {
  switch (preset) {
    case "this-month":
      return { from: startOfMonth(today), to: endOfMonth(today) };
    case "last-month": {
      const lastMonthDay = addDays(startOfMonth(today), -1);
      return { from: startOfMonth(lastMonthDay), to: endOfMonth(lastMonthDay) };
    }
    case "this-year":
      return { from: startOfYear(today), to: endOfYear(today) };
  }
}

/** The report opening balance is the balance at the end of the day before `from`. */
export function dayBefore(date: LocalDate): LocalDate {
  return addDays(date, -1);
}

const MONTHS_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

/**
 * Deterministic display format "15 Dec 2026". It does not depend on server or
 * browser locale, so server and client render identical text.
 */
export function formatLocalDate(date: LocalDate): string {
  const { year, month, day } = parts(date);
  return `${day} ${MONTHS_SHORT[month - 1]} ${year}`;
}

const TIMESTAMP = new Intl.DateTimeFormat("en-GB", {
  timeZone: APP_TIMEZONE,
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** An instant (ISO string) shown in Asia/Colombo time, e.g. "15 Dec 2026, 14:05". */
export function formatTimestamp(iso: string): string {
  return TIMESTAMP.format(new Date(iso));
}
