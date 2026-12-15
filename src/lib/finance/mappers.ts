/**
 * Database row -> domain object. Accepts both query rows (int8 as string,
 * timestamptz as Date) and api.* jsonb results (int8 as number, timestamps as
 * ISO strings), so services can map either.
 */
import type { Account, AccountType, Category, CategoryKind, Ledger, LedgerKind } from "@/types/domain";

type Timestamp = Date | string | null;

const iso = (value: Timestamp): string | null =>
  value === null ? null : value instanceof Date ? value.toISOString() : value;

/** int8 from a query (string) or from jsonb (number below 2^53, see D30). */
export function toMinor(value: string | number | bigint): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new RangeError("Unsafe integer amount from database");
    return BigInt(value);
  }
  if (!/^-?\d+$/.test(value)) throw new RangeError("Invalid integer amount from database");
  return BigInt(value);
}

export interface LedgerRow {
  id: string;
  name: string;
  kind: string;
  archived_at: Timestamp;
}

export const toLedger = (row: LedgerRow): Ledger => ({
  id: row.id,
  name: row.name,
  kind: row.kind as LedgerKind,
  archivedAt: iso(row.archived_at),
});

export interface AccountRow {
  id: string;
  ledger_id: string;
  name: string;
  type: string;
  opening_balance_minor: string | number;
  opening_date: string;
  archived_at: Timestamp;
  version: number;
}

export const toAccount = (row: AccountRow): Account => ({
  id: row.id,
  ledgerId: row.ledger_id,
  name: row.name,
  type: row.type as AccountType,
  openingBalanceMinor: toMinor(row.opening_balance_minor),
  openingDate: row.opening_date,
  archivedAt: iso(row.archived_at),
  version: row.version,
});

export interface CategoryRow {
  id: string;
  ledger_id: string;
  name: string;
  kind: string;
  archived_at: Timestamp;
  version: number;
  usage_count?: number;
}

export const toCategory = (row: CategoryRow): Category => ({
  id: row.id,
  ledgerId: row.ledger_id,
  name: row.name,
  kind: row.kind as CategoryKind,
  archivedAt: iso(row.archived_at),
  version: row.version,
  usageCount: row.usage_count ?? 0,
});
