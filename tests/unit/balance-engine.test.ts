/**
 * Spec §5 formulas and the §16 acceptance scenarios, on the pure engine.
 * (tests/integration/postgres/balances.test.ts checks PostgreSQL gives the
 * same answers on randomly generated ledgers.)
 */
import { describe, expect, it } from "vitest";
import {
  accountBalance,
  type LedgerRecords,
  ledgerBalance,
  periodSummary,
} from "@/lib/finance/balance-engine";

const lkr = (n: number) => BigInt(Math.round(n * 100));

function ledger(partial: Partial<LedgerRecords>): LedgerRecords {
  return { accounts: [], flows: [], transfers: [], ...partial };
}

describe("spec §16 acceptance scenarios", () => {
  it("opening 10,000 + income 80,000 - expense 35,000 = closing 55,000; net flow 45,000", () => {
    const records = ledger({
      accounts: [{ id: "cash", openingBalanceMinor: lkr(10_000), openingDate: "2026-10-01" }],
      flows: [
        { accountId: "cash", type: "income", amountMinor: lkr(80_000), date: "2026-11-10", status: "posted" },
        { accountId: "cash", type: "expense", amountMinor: lkr(35_000), date: "2026-11-20", status: "posted" },
      ],
    });
    expect(periodSummary(records, "2026-11-01", "2026-11-30")).toEqual({
      openingBalance: lkr(10_000),
      openingMovements: 0n,
      income: lkr(80_000),
      expense: lkr(35_000),
      netCashFlow: lkr(45_000),
      closingBalance: lkr(55_000),
    });
  });

  it("a new account opening mid-month at 5,000 is an opening movement, not income", () => {
    const records = ledger({
      accounts: [
        { id: "cash", openingBalanceMinor: lkr(10_000), openingDate: "2026-10-01" },
        { id: "bank", openingBalanceMinor: lkr(5_000), openingDate: "2026-11-15" },
      ],
    });
    const summary = periodSummary(records, "2026-11-01", "2026-11-30");
    expect(summary).toMatchObject({ openingBalance: lkr(10_000), openingMovements: lkr(5_000), income: 0n, closingBalance: lkr(15_000) });
    // Before its opening date the account contributes nothing.
    expect(accountBalance(records.accounts[1]!, records, "2026-11-14")).toBe(0n);
    expect(accountBalance(records.accounts[1]!, records, "2026-11-15")).toBe(lkr(5_000));
  });

  it("a 5,000 transfer cash -> bank moves money between accounts but not the ledger total", () => {
    const accounts = [
      { id: "cash", openingBalanceMinor: lkr(20_000), openingDate: "2026-10-01" },
      { id: "bank", openingBalanceMinor: 0n, openingDate: "2026-10-01" },
    ];
    const before = ledger({ accounts });
    const after = ledger({
      accounts,
      transfers: [{ fromAccountId: "cash", toAccountId: "bank", amountMinor: lkr(5_000), date: "2026-11-18", status: "posted" }],
    });
    expect(accountBalance(accounts[0]!, after, "2026-11-30")).toBe(lkr(15_000));
    expect(accountBalance(accounts[1]!, after, "2026-11-30")).toBe(lkr(5_000));
    expect(ledgerBalance(after, "2026-11-30")).toBe(ledgerBalance(before, "2026-11-30"));
    const summary = periodSummary(after, "2026-11-01", "2026-11-30");
    expect(summary.income).toBe(0n);
    expect(summary.expense).toBe(0n);
  });

  it("voided entries and voided transfers are excluded", () => {
    const records = ledger({
      accounts: [
        { id: "cash", openingBalanceMinor: lkr(1_000), openingDate: "2026-10-01" },
        { id: "bank", openingBalanceMinor: 0n, openingDate: "2026-10-01" },
      ],
      flows: [{ accountId: "cash", type: "expense", amountMinor: lkr(500), date: "2026-11-02", status: "void" }],
      transfers: [{ fromAccountId: "cash", toAccountId: "bank", amountMinor: lkr(300), date: "2026-11-03", status: "void" }],
    });
    expect(accountBalance(records.accounts[0]!, records, "2026-11-30")).toBe(lkr(1_000));
    expect(accountBalance(records.accounts[1]!, records, "2026-11-30")).toBe(0n);
  });

  it("negative opening balances and overdrafts are kept exactly", () => {
    const records = ledger({
      accounts: [{ id: "bank", openingBalanceMinor: -lkr(250.5), openingDate: "2026-10-01" }],
      flows: [{ accountId: "bank", type: "expense", amountMinor: 1n, date: "2026-10-02", status: "posted" }],
    });
    expect(ledgerBalance(records, "2026-10-31")).toBe(-25_051n);
  });
});

describe("boundaries", () => {
  const records = ledger({
    accounts: [{ id: "cash", openingBalanceMinor: 0n, openingDate: "2024-01-01" }],
    flows: [
      { accountId: "cash", type: "income", amountMinor: 100n, date: "2024-02-29", status: "posted" },
      { accountId: "cash", type: "income", amountMinor: 10n, date: "2024-03-01", status: "posted" },
    ],
  });

  it("dates are inclusive, including leap days", () => {
    expect(ledgerBalance(records, "2024-02-28")).toBe(0n);
    expect(ledgerBalance(records, "2024-02-29")).toBe(100n);
    expect(periodSummary(records, "2024-02-01", "2024-02-29")).toMatchObject({ income: 100n, closingBalance: 100n });
    expect(periodSummary(records, "2024-03-01", "2024-03-31")).toMatchObject({ openingBalance: 100n, income: 10n, closingBalance: 110n });
  });

  it("opening balance of a period is the balance at the end of the previous day (across a year end)", () => {
    const yearEnd = ledger({
      accounts: [{ id: "cash", openingBalanceMinor: 700n, openingDate: "2025-12-31" }],
    });
    expect(periodSummary(yearEnd, "2026-01-01", "2026-01-31").openingBalance).toBe(700n);
    expect(periodSummary(yearEnd, "2025-12-01", "2025-12-31")).toMatchObject({ openingBalance: 0n, openingMovements: 700n, closingBalance: 700n });
  });
});
