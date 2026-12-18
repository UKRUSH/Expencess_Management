/**
 * The spec §5 balance formulas as pure functions over records (no I/O).
 *
 * PostgreSQL (private.account_balance_minor / api.ledger_balances) is the
 * authority the app uses. This independent implementation exists to check it:
 * tests run both on the same randomly generated ledgers and require identical
 * results, so a mistake in either shows up. Reports (Part 9) also use
 * periodSummary to prove their totals reconcile.
 *
 * All dates are inclusive "YYYY-MM-DD" strings; money is bigint minor units.
 */

export interface AccountRecord {
  id: string;
  openingBalanceMinor: bigint;
  openingDate: string;
}

export interface FlowRecord {
  accountId: string;
  type: "income" | "expense";
  amountMinor: bigint;
  date: string;
  status: "posted" | "void";
}

export interface TransferRecord {
  fromAccountId: string;
  toAccountId: string;
  amountMinor: bigint;
  date: string;
  status: "posted" | "void";
}

export interface LedgerRecords {
  accounts: AccountRecord[];
  flows: FlowRecord[];
  transfers: TransferRecord[];
}

const sum = (values: bigint[]) => values.reduce((a, b) => a + b, 0n);
const upTo = (date: string, asOf: string) => date <= asOf;
const within = (date: string, from: string, to: string) => date >= from && date <= to;

/** Calendar day before a "YYYY-MM-DD" date. */
function dayBefore(date: string): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d) - 86_400_000);
  return t.toISOString().slice(0, 10);
}

/**
 * Account balance(as_of) = opening balance effective by as_of
 *   + posted income - posted expenses + transfers in - transfers out (through as_of).
 */
export function accountBalance(account: AccountRecord, records: LedgerRecords, asOf: string): bigint {
  const opening = upTo(account.openingDate, asOf) ? account.openingBalanceMinor : 0n;
  const flows = records.flows.filter((f) => f.accountId === account.id && f.status === "posted" && upTo(f.date, asOf));
  const income = sum(flows.filter((f) => f.type === "income").map((f) => f.amountMinor));
  const expense = sum(flows.filter((f) => f.type === "expense").map((f) => f.amountMinor));
  const posted = records.transfers.filter((t) => t.status === "posted" && upTo(t.date, asOf));
  const transfersIn = sum(posted.filter((t) => t.toAccountId === account.id).map((t) => t.amountMinor));
  const transfersOut = sum(posted.filter((t) => t.fromAccountId === account.id).map((t) => t.amountMinor));
  return opening + income - expense + transfersIn - transfersOut;
}

/** Ledger balance(as_of) = sum of all account balances in the ledger. */
export function ledgerBalance(records: LedgerRecords, asOf: string): bigint {
  return sum(records.accounts.map((a) => accountBalance(a, records, asOf)));
}

export interface PeriodSummary {
  /** Balance at the end of the day before `from`. */
  openingBalance: bigint;
  /** Opening balances of accounts opened inside the period: shown separately, never income. */
  openingMovements: bigint;
  income: bigint;
  expense: bigint;
  netCashFlow: bigint;
  closingBalance: bigint;
}

/**
 * Period closing balance = period opening balance + net cash flow
 *                        + opening balances introduced during the period.
 * Transfers cancel out at ledger level, so they are in neither income nor expense.
 */
export function periodSummary(records: LedgerRecords, from: string, to: string): PeriodSummary {
  const openingBalance = ledgerBalance(records, dayBefore(from));
  const openingMovements = sum(
    records.accounts.filter((a) => within(a.openingDate, from, to)).map((a) => a.openingBalanceMinor),
  );
  const posted = records.flows.filter((f) => f.status === "posted" && within(f.date, from, to));
  const income = sum(posted.filter((f) => f.type === "income").map((f) => f.amountMinor));
  const expense = sum(posted.filter((f) => f.type === "expense").map((f) => f.amountMinor));
  const netCashFlow = income - expense;
  return {
    openingBalance,
    openingMovements,
    income,
    expense,
    netCashFlow,
    closingBalance: openingBalance + netCashFlow + openingMovements,
  };
}
