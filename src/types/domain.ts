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

export interface Transfer {
  id: string;
  ledgerId: string;
  fromAccountId: string;
  fromAccountName: string;
  toAccountId: string;
  toAccountName: string;
  amountMinor: bigint;
  /** Calendar date "YYYY-MM-DD". */
  transferDate: string;
  notes: string | null;
  status: RecordStatus;
  voidReason: string | null;
  voidedAt: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

/** One row of the unified history: income/expense or transfer (spec §6). */
export type Activity = { kind: "transaction"; item: Transaction } | { kind: "transfer"; item: Transfer };

export interface AccountBalance {
  accountId: string;
  /** False when the account opens after the as-of date (it contributes zero). */
  opened: boolean;
  balanceMinor: bigint;
}

export interface LedgerBalances {
  asOf: string;
  totalMinor: bigint;
  accounts: AccountBalance[];
}

/** One page of unified history (spec §6): newest first, stable cursor. */
export interface HistoryPage {
  items: Activity[];
  /** Opaque cursor for the next page, or null at the end. */
  nextCursor: string | null;
}

/** Totals over the WHOLE filtered history (not just the visible page). Voids never count. */
export interface HistoryTotals {
  count: number;
  incomeMinor: bigint;
  expenseMinor: bigint;
  transferMinor: bigint;
}

export interface TrendPoint {
  /** First day of the bucket, "YYYY-MM-DD". */
  bucket: string;
  incomeMinor: bigint;
  expenseMinor: bigint;
}

export interface CategoryTotal {
  categoryId: string;
  name: string;
  kind: TransactionType;
  archived: boolean;
  totalMinor: bigint;
  count: number;
}

/** Dashboard period summary (spec §3.2, §5): computed in the database. */
export interface LedgerSummary {
  from: string;
  to: string;
  /** min(to, today): the closing balance date. */
  asOf: string;
  granularity: "day" | "month";
  openingBalanceMinor: bigint;
  /** Opening balances of accounts opened inside the period (not income). */
  openingMovementsMinor: bigint;
  incomeMinor: bigint;
  expenseMinor: bigint;
  netMinor: bigint;
  closingBalanceMinor: bigint;
  trend: TrendPoint[];
  categories: CategoryTotal[];
}

// -----------------------------------------------------------------------------
// Reports (spec §6). Each report separates PERIOD TOTALS (flows inside the
// period) from AS-OF BALANCES (snapshots at a date), and states the ledger,
// currency, period and generation time.
// -----------------------------------------------------------------------------
export interface ReportHeader {
  ledger: { id: string; name: string };
  currency: "LKR";
  /** ISO timestamp (UTC) when the report was computed. */
  generatedAt: string;
}

export interface BalanceSnapshot {
  asOf: string;
  totalMinor: bigint;
  accounts: { accountId: string; name: string; archived: boolean; opened: boolean; balanceMinor: bigint }[];
}

export interface MonthlyReport extends ReportHeader {
  kind: "monthly";
  period: { from: string; to: string; asOf: string };
  /** As-of balances: end of the day before `from`, and end of `asOf`. */
  balances: { opening: BalanceSnapshot; closing: BalanceSnapshot };
  /** Period totals: posted flows dated inside the period. */
  totals: { openingMovementsMinor: bigint; incomeMinor: bigint; expenseMinor: bigint; netMinor: bigint };
}

export interface CategoryReportRow {
  categoryId: string;
  name: string;
  archived: boolean;
  currentMinor: bigint;
  previousMinor: bigint;
  /** Share of this kind's period total, in percent (one decimal); null when the total is zero. */
  sharePercent: number | null;
  count: number;
}

export interface CategoryReportSide {
  totalMinor: bigint;
  previousTotalMinor: bigint;
  rows: CategoryReportRow[];
}

export interface CategoryReport extends ReportHeader {
  kind: "category";
  period: { from: string; to: string };
  previous: { from: string; to: string };
  income: CategoryReportSide;
  expense: CategoryReportSide;
}

export type StatementLineKind = "opening" | "income" | "expense" | "transfer_in" | "transfer_out";

export interface StatementLine {
  kind: StatementLineKind;
  id: string | null;
  date: string;
  description: string;
  category: string | null;
  counterparty: string | null;
  reference: string | null;
  /** Signed: money in is positive, money out negative. */
  amountMinor: bigint;
  /** Running balance after this line. */
  balanceMinor: bigint;
}

export interface AccountStatement extends ReportHeader {
  kind: "account";
  account: { id: string; name: string; type: AccountType; openingDate: string; archived: boolean };
  period: { from: string; to: string; asOf: string };
  startingBalanceMinor: bigint;
  endingBalanceMinor: bigint;
  totals: { openingMinor: bigint; incomeMinor: bigint; expenseMinor: bigint; transfersInMinor: bigint; transfersOutMinor: bigint };
  lines: StatementLine[];
}

export interface AnnualMonth {
  /** "YYYY-MM". */
  month: string;
  incomeMinor: bigint;
  expenseMinor: bigint;
  netMinor: bigint;
  /** True for months after today (no figures yet). */
  future: boolean;
}

export interface AnnualReport extends ReportHeader {
  kind: "annual";
  year: number;
  period: { from: string; to: string; asOf: string };
  /** As-of balances: end of the previous year, and end of the year (or today). */
  openingBalanceMinor: bigint;
  closingBalanceMinor: bigint;
  /** Period totals for the year. */
  openingMovementsMinor: bigint;
  incomeMinor: bigint;
  expenseMinor: bigint;
  netMinor: bigint;
  months: AnnualMonth[];
}

export type Report = MonthlyReport | CategoryReport | AccountStatement | AnnualReport;
