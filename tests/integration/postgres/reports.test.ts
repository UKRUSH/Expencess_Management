/**
 * Part 9: reports and CSV export on real PostgreSQL 18.7 through a real app
 * login (RLS on). Seed reconciliation for every report, account statements =
 * TypeScript engine on random ledgers, report totals = sum of the underlying
 * records, and the CSV export (whole filtered set, metadata, neutralization).
 */
import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startEmbeddedPostgres } from "../../../scripts/db/embedded.mjs";
import type { CurrentUser } from "@/lib/auth/identity";
import { closePool } from "@/lib/db/client";
import { classifyDbError } from "@/lib/db/errors";
import { addDays } from "@/lib/dates";
import { accountBalance, type LedgerRecords } from "@/lib/finance/balance-engine";
import { ExportTooLargeError, historyTotals, listHistoryForExport } from "@/lib/finance/history";
import { historyCsv, reportCsv } from "@/lib/finance/exports";
import { accountStatement, annualReport, categoryReport, monthlyReport, ReportNotFoundError, runReport } from "@/lib/finance/reports";
import { getLedgerSummary } from "@/lib/finance/summary";

let stop: () => Promise<void>;
let owner: pg.Client;
let today: string;
let OWNER: CurrentUser;
const B: CurrentUser = { id: crypto.randomUUID(), email: "b@example.test", displayName: "B", sessionVersion: 1 };
const PERSONAL = { id: "10000000-0000-4000-8000-000000000001", name: "Personal" };
const PARISH = { id: "10000000-0000-4000-8000-000000000002", name: "Parish" };
const LEDGERS = [PERSONAL, PARISH];
const PERSONAL_BANK = "20000000-0000-4000-8000-000000000002";
const PARISH_CASH = "20000000-0000-4000-8000-000000000003";
const PARISH_BANK = "20000000-0000-4000-8000-000000000004";
const lkr = (n: number) => BigInt(n) * 100n;

async function failure(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error instanceof ReportNotFoundError ? { kind: "not_found", status: 404 } : classifyDbError(error);
  }
  throw new Error("expected an error");
}

function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

beforeAll(async () => {
  const started = await startEmbeddedPostgres();
  stop = started.stop;
  owner = new pg.Client({ connectionString: started.url });
  await owner.connect();
  await owner.query(readFileSync("db/seed.sql", "utf8"));
  const password = crypto.randomUUID();
  await owner.query(`create role clergy_app_login login password '${password}'`);
  await owner.query("grant clergy_app to clergy_app_login with inherit true, set true");
  const url = new URL(started.url);
  url.username = "clergy_app_login";
  url.password = password;
  process.env.DATABASE_URL = url.toString();
  const o = (await owner.query<{ id: string; session_version: number }>(
    "select id, session_version from public.app_users where email = 'owner@example.test'")).rows[0]!;
  OWNER = { id: o.id, email: "owner@example.test", displayName: "Owner", sessionVersion: o.session_version };
  await owner.query("select private.provision_user($1, $2, $3)", [B.id, B.email, B.displayName]);
  today = (await owner.query<{ d: string }>("select to_char((now() at time zone 'Asia/Colombo')::date, 'YYYY-MM-DD') as d")).rows[0]!.d;
}, 180_000);

afterAll(async () => {
  await closePool();
  await owner?.end();
  await stop?.();
}, 60_000);

const sqlSum = async (ledgerId: string, type: string, from: string, to: string) =>
  BigInt((await owner.query<{ s: string }>(
    `select coalesce(sum(amount_minor), 0)::text as s from public.transactions
      where ledger_id = $1 and type = $2 and status = 'posted' and transaction_date between $3 and $4`,
    [ledgerId, type, from, to])).rows[0]!.s);

// -----------------------------------------------------------------------------
describe("monthly summary (§6 example)", () => {
  it("Parish November: 10,000 + 80,000 - 35,000 = 55,000, split by account", async () => {
    const r = await monthlyReport(OWNER, PARISH, "2026-11-01", "2026-11-30");
    expect(r).toMatchObject({ kind: "monthly", currency: "LKR", ledger: PARISH, period: { from: "2026-11-01", to: "2026-11-30", asOf: "2026-11-30" } });
    expect(r.balances.opening).toMatchObject({ asOf: "2026-10-31", totalMinor: lkr(10_000) });
    expect(r.balances.closing).toMatchObject({ asOf: "2026-11-30", totalMinor: lkr(55_000) });
    expect(r.totals).toEqual({ openingMovementsMinor: 0n, incomeMinor: lkr(80_000), expenseMinor: lkr(35_000), netMinor: lkr(45_000) });
    const closing = Object.fromEntries(r.balances.closing.accounts.map((a) => [a.accountId, a.balanceMinor]));
    expect(closing[PARISH_CASH]).toBe(lkr(18_500));
    expect(closing[PARISH_BANK]).toBe(lkr(36_500));
    expect(r.balances.closing.accounts.reduce((s, a) => s + a.balanceMinor, 0n)).toBe(r.balances.closing.totalMinor);
    expect(r.balances.closing.totalMinor).toBe(r.balances.opening.totalMinor + r.totals.openingMovementsMinor + r.totals.netMinor);
    expect(Date.parse(r.generatedAt)).toBeGreaterThan(Date.now() - 60_000);
  });

  it("Personal November shows the new account's 5,000 as an opening movement, not income", async () => {
    const r = await monthlyReport(OWNER, PERSONAL, "2026-11-01", "2026-11-30");
    expect(r.totals).toMatchObject({ openingMovementsMinor: lkr(5_000), incomeMinor: lkr(25_000), netMinor: lkr(16_500) });
    expect(r.balances.opening.accounts.find((a) => a.accountId === PERSONAL_BANK)).toMatchObject({ opened: false, balanceMinor: 0n });
    expect(r.balances.closing.totalMinor).toBe(lkr(31_500));
  });
});

describe("category breakdown", () => {
  it("totals equal the underlying records, shares add up, and the previous month is compared", async () => {
    const r = await categoryReport(OWNER, PARISH, "2026-11-01", "2026-11-30");
    expect(r.previous).toEqual({ from: "2026-10-01", to: "2026-10-31" });
    for (const kind of ["income", "expense"] as const) {
      const side = r[kind];
      expect(side.totalMinor).toBe(await sqlSum(PARISH.id, kind, "2026-11-01", "2026-11-30"));
      expect(side.previousTotalMinor).toBe(await sqlSum(PARISH.id, kind, "2026-10-01", "2026-10-31"));
      expect(side.rows.reduce((s, row) => s + row.currentMinor, 0n)).toBe(side.totalMinor);
      expect(side.rows.reduce((s, row) => s + row.previousMinor, 0n)).toBe(side.previousTotalMinor);
      const shares = side.rows.reduce((s, row) => s + (row.sharePercent ?? 0), 0);
      if (side.totalMinor > 0n) expect(Math.abs(shares - 100)).toBeLessThanOrEqual(0.1 * side.rows.length);
    }
    expect(r.income.totalMinor).toBe(lkr(80_000));
    expect(r.expense.totalMinor).toBe(lkr(35_000));
  });
});

describe("annual report", () => {
  it("12 months that add up to the year; opening is the end of the previous year", async () => {
    const r = await annualReport(OWNER, PARISH, 2026);
    expect(r.months.map((m) => m.month)).toEqual(Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`));
    expect(r.months.find((m) => m.month === "2026-11")).toMatchObject({ incomeMinor: lkr(80_000), expenseMinor: lkr(35_000), netMinor: lkr(45_000) });
    expect(r.months.reduce((s, m) => s + m.incomeMinor, 0n)).toBe(r.incomeMinor);
    expect(r.months.reduce((s, m) => s + m.expenseMinor, 0n)).toBe(r.expenseMinor);
    expect(r.incomeMinor).toBe(await sqlSum(PARISH.id, "income", "2026-01-01", "2026-12-31"));
    expect(r.openingBalanceMinor).toBe(0n);
    expect(r.closingBalanceMinor).toBe(r.openingBalanceMinor + r.openingMovementsMinor + r.netMinor);
    expect(r.months.filter((m) => m.future).map((m) => m.month)).toEqual(
      Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`).filter((m) => m > today.slice(0, 7)));
  });

  it("a future year is refused", async () => {
    expect(await failure(annualReport(OWNER, PARISH, Number(today.slice(0, 4)) + 1))).toMatchObject({ field: "from" });
  });
});

describe("account statement", () => {
  it("Parish cash, November: starting + every line = ending, with the transfer out to the bank", async () => {
    const s = await accountStatement(OWNER, LEDGERS, PARISH_CASH, "2026-11-01", "2026-11-30");
    expect(s).toMatchObject({ kind: "account", ledger: PARISH, account: { id: PARISH_CASH, name: "Parish cash fund" } });
    expect(s.endingBalanceMinor).toBe(lkr(18_500));
    expect(s.startingBalanceMinor + s.lines.reduce((sum, l) => sum + l.amountMinor, 0n)).toBe(s.endingBalanceMinor);
    let running = s.startingBalanceMinor;
    for (const line of s.lines) {
      running += line.amountMinor;
      expect(line.balanceMinor).toBe(running);
    }
    expect([...s.lines.map((l) => l.date)].sort()).toEqual(s.lines.map((l) => l.date));
    expect(s.lines.find((l) => l.kind === "transfer_out")).toMatchObject({
      date: "2026-11-18", amountMinor: -lkr(15_000), counterparty: "Parish bank account",
    });
    // The voided entry never appears.
    const voided = (await owner.query<{ id: string }>("select id from public.transactions where status = 'void'")).rows.map((r) => r.id);
    expect(s.lines.some((l) => l.id !== null && voided.includes(l.id))).toBe(false);
    const t = s.totals;
    expect(s.startingBalanceMinor + t.openingMinor + t.incomeMinor - t.expenseMinor + t.transfersInMinor - t.transfersOutMinor).toBe(s.endingBalanceMinor);
  });

  it("an account opened inside the period starts at zero and shows its opening balance as a line", async () => {
    const s = await accountStatement(OWNER, LEDGERS, PERSONAL_BANK, "2026-11-01", "2026-11-30");
    expect(s.startingBalanceMinor).toBe(0n);
    expect(s.lines[0]).toMatchObject({ kind: "opening", date: "2026-11-15", amountMinor: lkr(5_000), balanceMinor: lkr(5_000) });
    expect(s.totals.openingMinor).toBe(lkr(5_000));
    expect(s.endingBalanceMinor).toBe(lkr(30_000));
  });

  it("other people's accounts are not found; a statement for another ledger's account is refused", async () => {
    expect((await failure(accountStatement(B, LEDGERS, PARISH_CASH, "2026-11-01", "2026-11-30"))).status).toBe(404);
    expect((await failure(runReport(OWNER, LEDGERS, { ledgerId: PERSONAL.id, kind: "account", accountId: PARISH_CASH, from: "2026-11-01", to: "2026-11-30" }))).status).toBe(404);
    expect((await failure(runReport(B, [], { ledgerId: PARISH.id, kind: "monthly" }))).status).toBe(404);
    expect(await failure(accountStatement(OWNER, LEDGERS, PARISH_CASH, "2026-11-30", "2026-11-01"))).toMatchObject({ field: "to" });
  });

  it("property: statements match the TypeScript engine on random ledgers (seeded)", async () => {
    const rand = prng(9_2026);
    const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
    const pick = <T>(items: T[]) => items[int(0, items.length - 1)]!;
    const later = (a: string, b: string) => (a > b ? a : b);
    const span = (d: string) => Math.round((Date.parse(today) - Date.parse(d)) / 86_400_000);

    for (let round = 0; round < 8; round++) {
      const ledgerId = (await owner.query<{ id: string }>("select private.create_ledger($1, 'parish') as id", [`R${round}`])).rows[0]!.id;
      await owner.query("select private.grant_ledger_role($1, $2, 'owner')", [ledgerId, OWNER.id]);
      const ledgers = [...LEDGERS, { id: ledgerId, name: `R${round}` }];
      const cats = (await owner.query<{ id: string; kind: "income" | "expense" }>(
        "insert into public.categories (ledger_id, name, kind) values ($1, 'In', 'income'), ($1, 'Out', 'expense') returning id, kind",
        [ledgerId])).rows;
      const records: LedgerRecords = { accounts: [], flows: [], transfers: [] };
      for (let i = int(2, 3); i > 0; i--) {
        const opening = BigInt(int(-500_000, 5_000_000));
        const openingDate = addDays(today, -int(0, 200));
        const { id } = (await owner.query<{ id: string }>(
          "insert into public.accounts (ledger_id, name, type, opening_balance_minor, opening_date) values ($1, $2, 'bank', $3, $4) returning id",
          [ledgerId, `A${i}`, opening.toString(), openingDate])).rows[0]!;
        records.accounts.push({ id, openingBalanceMinor: opening, openingDate });
      }
      for (let i = int(5, 30); i > 0; i--) {
        const account = pick(records.accounts);
        const category = pick(cats);
        const date = addDays(today, -int(0, span(account.openingDate)));
        const status = rand() < 0.2 ? "void" : "posted";
        const amountMinor = BigInt(int(1, 2_000_000));
        await owner.query(
          `insert into public.transactions (ledger_id, account_id, category_id, type, amount_minor, transaction_date,
             category_name_snapshot, status, void_reason, voided_at, voided_by, created_by, client_request_id)
           values ($1, $2, $3, $4, $5, $6, 'x', $7, case when $7 = 'void' then 'test' end,
                   case when $7 = 'void' then now() end, case when $7 = 'void' then $8::uuid end, $8, gen_random_uuid())`,
          [ledgerId, account.id, category.id, category.kind, amountMinor.toString(), date, status, OWNER.id]);
        records.flows.push({ accountId: account.id, type: category.kind, amountMinor, date, status });
      }
      for (let i = int(1, 8); i > 0; i--) {
        const from = pick(records.accounts);
        const to = pick(records.accounts.filter((a) => a.id !== from.id));
        const date = addDays(today, -int(0, span(later(from.openingDate, to.openingDate))));
        const status = rand() < 0.2 ? "void" : "posted";
        const amountMinor = BigInt(int(1, 1_000_000));
        await owner.query(
          `insert into public.transfers (ledger_id, from_account_id, to_account_id, amount_minor, transfer_date, status,
             void_reason, voided_at, voided_by, created_by, client_request_id)
           values ($1, $2, $3, $4, $5, $6, case when $6 = 'void' then 'test' end, case when $6 = 'void' then now() end,
                   case when $6 = 'void' then $7::uuid end, $7, gen_random_uuid())`,
          [ledgerId, from.id, to.id, amountMinor.toString(), date, status, OWNER.id]);
        records.transfers.push({ fromAccountId: from.id, toAccountId: to.id, amountMinor, date, status });
      }

      for (const account of records.accounts) {
        const from = addDays(today, -int(0, 220));
        const to = addDays(from, int(0, 120));
        const asOf = to < today ? to : today;
        const s = await accountStatement(OWNER, ledgers, account.id, from, to);
        const ctx = `round ${round}, ${account.id}, ${from}..${to}`;
        expect(s.startingBalanceMinor, ctx).toBe(accountBalance(account, records, addDays(from, -1)));
        expect(s.endingBalanceMinor, ctx).toBe(accountBalance(account, records, asOf));
        expect(s.startingBalanceMinor + s.lines.reduce((sum, l) => sum + l.amountMinor, 0n), ctx).toBe(s.endingBalanceMinor);
        expect(s.lines.at(-1)?.balanceMinor ?? s.startingBalanceMinor, ctx).toBe(s.endingBalanceMinor);
        const expectedLines =
          records.flows.filter((f) => f.accountId === account.id && f.status === "posted" && f.date >= from && f.date <= asOf).length +
          records.transfers.filter((t) => t.status === "posted" && (t.fromAccountId === account.id || t.toAccountId === account.id) && t.date >= from && t.date <= asOf).length +
          (account.openingDate >= from && account.openingDate <= asOf ? 1 : 0);
        expect(s.lines.length, ctx).toBe(expectedLines);
      }
    }
  }, 120_000);
});

// -----------------------------------------------------------------------------
describe("CSV export", () => {
  it("exports the entire filtered history (not a page): count and totals equal the history totals", async () => {
    const filters = { from: "2026-10-01", to: "2026-12-31" };
    const items = await listHistoryForExport(OWNER, PARISH.id, filters);
    const totals = await historyTotals(OWNER, PARISH.id, filters);
    expect(items.length).toBe(totals.count);
    const dates = items.map((a) => (a.kind === "transfer" ? a.item.transferDate : a.item.transactionDate));
    expect([...dates].sort()).toEqual(dates);

    const file = await historyCsv(OWNER, PARISH, filters, "From 1 Oct 2026; To 31 Dec 2026");
    expect(file.filename).toMatch(/^clergy-ledger_parish_history_2026-10-01_2026-12-31_\d{4}-\d{2}-\d{2}\.csv$/);
    const lines = file.csv.replace(/^﻿/, "").split("\r\n");
    expect(lines[0]).toBe("Clergy Ledger export");
    expect(lines).toContain("Report,History");
    expect(lines).toContain("Ledger,Parish");
    expect(lines).toContain("Currency,LKR");
    expect(lines).toContain(`Records,${totals.count}`);
    const income = Number(totals.incomeMinor) / 100;
    expect(lines).toContain(`Posted income,${income.toFixed(2)}`);
    const headerAt = lines.indexOf("Date,Kind,Status,Title,Category,Account,From account,To account,Amount,Currency,Payment method,Reference,Notes,Void reason,Record ID,Created (UTC)");
    expect(headerAt).toBeGreaterThan(0);
    expect(lines.length - headerAt - 2).toBe(totals.count); // data rows (minus header and trailing empty line)
    expect(lines.some((l) => l.startsWith("2026-11-18,Transfer,Posted,,,,Parish cash fund,Parish bank account,15000.00,LKR"))).toBe(true);
  });

  it("neutralizes formulas typed into records, end to end", async () => {
    const cat = (await owner.query<{ id: string }>("select id from public.categories where ledger_id = $1 and kind = 'expense' limit 1", [PARISH.id])).rows[0]!.id;
    await owner.query(
      `insert into public.transactions (ledger_id, account_id, category_id, type, amount_minor, transaction_date, title, notes,
         category_name_snapshot, created_by, client_request_id)
       values ($1, $2, $3, 'expense', 100, '2026-10-02', '=HYPERLINK("http://evil.example","click")', '+cmd', 'x', $4, gen_random_uuid())`,
      [PARISH.id, PARISH_CASH, cat, OWNER.id]);
    const file = await historyCsv(OWNER, PARISH, { from: "2026-10-02", to: "2026-10-02" }, "");
    expect(file.csv).toContain(`"'=HYPERLINK(""http://evil.example"",""click"")"`);
    expect(file.csv).toContain(",'+cmd,");
    expect(file.csv).not.toMatch(/,=HYPERLINK/);
    await owner.query("delete from public.transactions where amount_minor = 100 and transaction_date = '2026-10-02'");
  });

  it("refuses an export above the limit instead of cutting it short", async () => {
    await expect(listHistoryForExport(OWNER, PARISH.id, {}, 3)).rejects.toBeInstanceOf(ExportTooLargeError);
    await expect(listHistoryForExport(OWNER, PARISH.id, {}, 3)).rejects.toMatchObject({ count: (await historyTotals(OWNER, PARISH.id)).count });
  });

  it("report CSVs carry the reconciliation and the period metadata", async () => {
    const monthly = reportCsv(await monthlyReport(OWNER, PARISH, "2026-11-01", "2026-11-30")).csv.split("\r\n");
    expect(monthly).toContain("Report,Monthly summary");
    expect(monthly).toContain("Period,2026-11-01 to 2026-11-30");
    expect(monthly).toContain("Opening balance (as of 2026-10-31),10000.00");
    expect(monthly).toContain("Income,80000.00");
    expect(monthly).toContain("Expenses,-35000.00");
    expect(monthly).toContain("Closing balance (as of 2026-11-30),55000.00");

    const statement = reportCsv(await accountStatement(OWNER, LEDGERS, PERSONAL_BANK, "2026-11-01", "2026-11-30")).csv.split("\r\n");
    expect(statement.some((l) => l.startsWith("2026-11-15,Opening balance,Opening balance,,,,5000.00,5000.00,"))).toBe(true);
    expect(statement.some((l) => l.startsWith("2026-11-30,Ending balance,,,,,,30000.00"))).toBe(true);

    const annual = reportCsv(await annualReport(OWNER, PARISH, 2026)).csv.split("\r\n");
    expect(annual).toContain("November 2026,80000.00,-35000.00,45000.00");

    const categories = reportCsv(await categoryReport(OWNER, PARISH, "2026-11-01", "2026-11-30")).csv;
    expect(categories).toContain("Compared with,2026-10-01 to 2026-10-31");
    const summary = await getLedgerSummary(OWNER, PARISH.id, "2026-11-01", "2026-11-30");
    expect(categories).toContain(`Total,${(Number(summary.expenseMinor) / 100).toFixed(2)},100,`);
  });
});
