/**
 * History filters (spec §6). The same filters drive the History page (URL
 * query, amounts typed as decimals) and GET /api/v1/transactions (amounts as
 * integer minor strings). Search is bounded; page size is capped.
 */
import { z } from "zod";
import { isValidLocalDate } from "@/lib/dates";
import { localDate, minorString, moneyText, uuid } from "@/lib/validation/common";

export const HISTORY_TYPES = ["income", "expense", "transfer"] as const;
export type HistoryType = (typeof HISTORY_TYPES)[number];
export const HISTORY_STATUSES = ["posted", "void"] as const;
export const SEARCH_MAX = 100;
export const PAGE_SIZE = 25;
export const PAGE_SIZE_MAX = 100;

/** Normalized filters used by the history service. */
export interface HistoryFilters {
  from?: string;
  to?: string;
  type?: HistoryType;
  accountId?: string;
  categoryId?: string;
  minMinor?: bigint;
  maxMinor?: bigint;
  status?: (typeof HISTORY_STATUSES)[number];
  q?: string;
}

const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === "" || value === null ? undefined : value), schema.optional());

const search = z
  .string()
  .transform((value) => value.trim().replace(/\s+/g, " "))
  .pipe(z.string().max(SEARCH_MAX, { message: `Search for at most ${SEARCH_MAX} characters.` }))
  .transform((value) => (value === "" ? undefined : value));

const shared = {
  from: optional(localDate),
  to: optional(localDate),
  type: optional(z.enum(HISTORY_TYPES, { message: "Unknown type." })),
  accountId: optional(uuid),
  categoryId: optional(uuid),
  status: optional(z.enum(HISTORY_STATUSES, { message: "Unknown status." })),
  q: optional(search),
};

type Normalizable = Omit<HistoryFilters, "minMinor" | "maxMinor"> & { min?: bigint; max?: bigint };

function checkRanges<T extends Normalizable>(value: T, ctx: z.RefinementCtx) {
  if (value.from && value.to && value.from > value.to) {
    ctx.addIssue({ code: "custom", path: ["to"], message: "The end date must be on or after the start date." });
  }
  if (value.min !== undefined && value.max !== undefined && value.min > value.max) {
    ctx.addIssue({ code: "custom", path: ["max"], message: "The maximum must be at least the minimum." });
  }
  if (value.categoryId && value.type === "transfer") {
    ctx.addIssue({ code: "custom", path: ["categoryId"], message: "Transfers have no category." });
  }
}

const normalize = ({ min, max, ...rest }: Normalizable): HistoryFilters => {
  const filters: HistoryFilters = { ...rest, minMinor: min, maxMinor: max };
  for (const key of Object.keys(filters) as (keyof HistoryFilters)[]) {
    if (filters[key] === undefined) delete filters[key];
  }
  return filters;
};

/** History page URL: ?q=&type=&accountId=&categoryId=&status=&from=&to=&min=&max= (amounts as decimals). */
export const historyQuery = z
  .object({
    ...shared,
    min: optional(moneyText({ allowZero: true })),
    max: optional(moneyText({ allowZero: true })),
  })
  .superRefine(checkRanges)
  .transform(normalize);

/** API: the same filters, amounts as integer minor strings, plus ledgerId, cursor and limit. */
export const historyApiQuery = z
  .object({
    ...shared,
    ledgerId: uuid,
    min: optional(minorString({ allowZero: true })),
    max: optional(minorString({ allowZero: true })),
    cursor: optional(z.string().max(200)),
    limit: optional(z.coerce.number().int().min(1).max(PAGE_SIZE_MAX)),
  })
  .superRefine(checkRanges)
  .transform(({ ledgerId, cursor, limit, ...rest }) => ({ ledgerId, cursor, limit: limit ?? PAGE_SIZE, filters: normalize(rest) }));

/** Keys of the page query, in display order (used for chips and resets). */
export const HISTORY_QUERY_KEYS = ["q", "type", "accountId", "categoryId", "status", "from", "to", "min", "max"] as const;

/**
 * Parse page filters leniently: anything invalid is dropped (and reported) so
 * a bad link still shows History rather than an error page.
 */
export function parseHistoryQuery(raw: Record<string, string | string[] | undefined>): {
  filters: HistoryFilters;
  values: Partial<Record<(typeof HISTORY_QUERY_KEYS)[number], string>>;
  ignored: string[];
} {
  const values: Partial<Record<(typeof HISTORY_QUERY_KEYS)[number], string>> = {};
  for (const key of HISTORY_QUERY_KEYS) {
    const value = raw[key];
    const text = Array.isArray(value) ? value[0] : value;
    if (typeof text === "string" && text.trim() !== "") values[key] = text;
  }
  const ignored: string[] = [];
  for (;;) {
    const result = historyQuery.safeParse(values);
    if (result.success) return { filters: result.data, values, ignored };
    const bad = new Set(result.error.issues.map((issue) => String(issue.path[0] ?? "")));
    let dropped = false;
    for (const key of bad) {
      if (key in values) {
        delete values[key as keyof typeof values];
        ignored.push(key);
        dropped = true;
      }
    }
    if (!dropped) return { filters: {}, values: {}, ignored: [...ignored, ...Object.keys(values)] };
  }
}

// -----------------------------------------------------------------------------
// Cursor: (date, created_at, id) of the last row seen, opaque to clients.
// -----------------------------------------------------------------------------
export interface HistoryCursor {
  date: string;
  /** created_at as an exact UTC timestamp with microseconds. */
  createdAt: string;
  id: string;
}

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

export function encodeCursor(cursor: HistoryCursor): string {
  return Buffer.from(`${cursor.date}|${cursor.createdAt}|${cursor.id}`, "utf8").toString("base64url");
}

/** Null for anything malformed (callers answer 400). */
export function decodeCursor(text: string): HistoryCursor | null {
  let decoded: string;
  try {
    decoded = Buffer.from(text, "base64url").toString("utf8");
  } catch {
    return null;
  }
  const [date, createdAt, id, extra] = decoded.split("|");
  if (extra !== undefined || !date || !createdAt || !id) return null;
  if (!isValidLocalDate(date) || !TIMESTAMP.test(createdAt) || !uuid.safeParse(id).success) return null;
  return { date, createdAt, id };
}
