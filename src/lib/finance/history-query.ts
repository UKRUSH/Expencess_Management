/**
 * History filter values as they appear in the URL (spec §6). Plain module:
 * shared by the server page and the client filter bar.
 */
export type FilterKey = "q" | "type" | "accountId" | "categoryId" | "status" | "from" | "to" | "min" | "max";
export type FilterValues = Partial<Record<FilterKey, string>>;

const ORDER: FilterKey[] = ["q", "type", "accountId", "categoryId", "status", "from", "to", "min", "max"];

/** Canonical query string (fixed key order, empty values dropped). */
export function toQuery(values: FilterValues): string {
  const params = new URLSearchParams();
  for (const key of ORDER) {
    const value = values[key]?.trim();
    if (value) params.set(key, value);
  }
  return params.toString();
}
