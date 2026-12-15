/**
 * Domain shapes used by services and UI. Money is always bigint minor units
 * inside the app (spec §10); it becomes an integer string only at JSON
 * boundaries (see lib/api/respond.ts).
 */

export type LedgerKind = "personal" | "parish";
export type AccountType = "cash" | "bank" | "other";
export type CategoryKind = "income" | "expense";

export interface Ledger {
  id: string;
  name: string;
  kind: LedgerKind;
  archivedAt: string | null;
}

export interface Account {
  id: string;
  ledgerId: string;
  name: string;
  type: AccountType;
  openingBalanceMinor: bigint;
  /** Calendar date "YYYY-MM-DD". */
  openingDate: string;
  archivedAt: string | null;
  version: number;
}

export interface Category {
  id: string;
  ledgerId: string;
  name: string;
  kind: CategoryKind;
  archivedAt: string | null;
  version: number;
  /** Entries (posted or void) that reference this category. */
  usageCount: number;
}

export interface Created<T> {
  record: T;
  /** True when an identical earlier request was replayed (HTTP 200, not 201). */
  replayed: boolean;
}

export type TransactionType = "income" | "expense";
export type PaymentMethod = "cash" | "bank_transfer" | "cheque" | "other";
export type RecordStatus = "posted" | "void";

export interface Transaction {
  id: string;
  ledgerId: string;
  accountId: string;
  accountName: string;
  categoryId: string;
  /** Category label at posting time (history keeps it after renames). */
  categoryName: string;
  type: TransactionType;
  amountMinor: bigint;
  /** Calendar date "YYYY-MM-DD". */
  transactionDate: string;
  title: string | null;
  notes: string | null;
  paymentMethod: PaymentMethod | null;
  reference: string | null;
  status: RecordStatus;
  voidReason: string | null;
  voidedAt: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface AuditEntry {
  id: string;
  action: string;
  createdAt: string;
  /** "you" (the viewer), "administrator" (provisioning) or "another user". */
  actor: "you" | "administrator" | "another user";
  reason: string | null;
  /** Human-readable field changes for updates (label, before, after). */
  changes: { field: string; before: string; after: string }[];
}

export interface AccountOption {
  id: string;
  name: string;
  type: AccountType;
  openingDate: string;
  balanceMinor: bigint;
  archived: boolean;
}

export interface CategoryOption {
  id: string;
  name: string;
  recent: boolean;
  archived: boolean;
}
