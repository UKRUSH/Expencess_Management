/**
 * CSV writing for exports (spec §6, §14). Pure and dependency-free.
 *
 * - RFC 4180: comma separated, CRLF line ends, fields quoted when they hold a
 *   comma, quote, CR or LF; quotes doubled.
 * - Formula injection: user text that starts with = + - @ TAB or CR is
 *   prefixed with an apostrophe, so spreadsheets show it as text instead of
 *   running it. Amounts are written by the app (never user text) as plain
 *   numbers, e.g. -8500.00, so they stay numeric.
 * - A UTF-8 byte-order mark lets spreadsheet apps read non-ASCII text
 *   (e.g. Sinhala) correctly.
 */

/** A text cell (user-controlled or app text) or an exact amount. */
export type Cell = string | null | undefined | { amountMinor: bigint } | { number: number };

const DANGEROUS_START = /^[=+\-@\t\r]/;

/** Neutralize spreadsheet formulas in text that came from a person. */
export function neutralize(text: string): string {
  return DANGEROUS_START.test(text) ? `'${text}` : text;
}

/** Exact minor units as a plain decimal number: 850000n -> "8500.00", -5n -> "-0.05". */
export function amountCell(minor: bigint): string {
  const negative = minor < 0n;
  const magnitude = negative ? -minor : minor;
  return `${negative ? "-" : ""}${magnitude / 100n}.${(magnitude % 100n).toString().padStart(2, "0")}`;
}

function quote(field: string): string {
  return /[",\r\n]/.test(field) ? `"${field.replace(/"/g, '""')}"` : field;
}

export function cell(value: Cell): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    return "amountMinor" in value ? amountCell(value.amountMinor) : String(value.number);
  }
  return quote(neutralize(value));
}

export const BOM = "\uFEFF";

/** Rows to a CSV document (with BOM, CRLF line ends, trailing CRLF). */
export function toCsv(rows: Cell[][]): string {
  return BOM + rows.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}

/** Safe ASCII download name: "clergy-ledger_parish_monthly_2026-11-01_2026-11-30.csv". */
export function csvFilename(parts: string[]): string {
  const slug = parts
    .map((p) => p.normalize("NFKD").replace(/[^A-Za-z0-9-]+/g, "-").replace(/-{2,}/g, "-").replace(/^-+|-+$/g, "").toLowerCase())
    .filter(Boolean)
    .join("_");
  return `${slug || "export"}.csv`.slice(0, 150);
}
