/**
 * The synthetic seed must reproduce the spec's worked examples exactly
 * (spec §6 and §16), using the §5 balance formulas written in plain SQL.
 * Part 7 replaces these inline queries with the real balance functions and
 * must keep the same numbers.
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMigratedDatabase } from "../../../scripts/db/pglite.mjs";
import { scalar } from "./helpers";

const OWNER = "00000000-0000-4000-8000-000000000001";
const PERSONAL = "10000000-0000-4000-8000-000000000001";
const PARISH = "10000000-0000-4000-8000-000000000002";
const PERSONAL_CASH = "20000000-0000-4000-8000-000000000001";
const PERSONAL_BANK = "20000000-0000-4000-8000-000000000002";
const PARISH_CASH = "20000000-0000-4000-8000-000000000003";
const PARISH_BANK = "20000000-0000-4000-8000-000000000004";

/** LKR -> minor units, for readable expectations. */
const lkr = (amount: number) => Math.round(amount * 100);

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDatabase({ seed: true });
});

afterAll(async () => {
  await db?.close();
});

/** §5: account balance as of a date (opening + income - expense + transfers in - out). */
function accountBalance(accountId: string, asOf: string) {
  return scalar(
    db,
    `select (
        (select coalesce(sum(opening_balance_minor), 0) from public.accounts
          where id = $1 and opening_date <= $2::date)
      + (select coalesce(sum(case type when 'income' then amount_minor else -amount_minor end), 0)
           from public.transactions
          where account_id = $1 and status = 'posted' and transaction_date <= $2::date)
      + (select coalesce(sum(amount_minor), 0) from public.transfers
          where to_account_id = $1 and status = 'posted' and transfer_date <= $2::date)
      - (select coalesce(sum(amount_minor), 0) from public.transfers
          where from_account_id = $1 and status = 'posted' and transfer_date <= $2::date)
     )::bigint as v`,
    [accountId, asOf],
  );
}

/** §5: ledger balance = sum of its account balances (transfers cancel out). */
async function ledgerBalance(ledgerId: string, asOf: string) {
  const accounts = await db.query<{ id: string }>(
    `select id from public.accounts where ledger_id = $1`,
    [ledgerId],
  );
  let total = 0;
  for (const { id } of accounts.rows) total += await accountBalance(id, asOf);
  return total;
}

function periodFlow(ledgerId: string, type: "income" | "expense", from: string, to: string) {
  return scalar(
    db,
    `select coalesce(sum(amount_minor), 0)::bigint as v from public.transactions
      where ledger_id = $1 and type = $2 and status = 'posted'
        and transaction_date between $3::date and $4::date`,
    [ledgerId, type, from, to],
  );
}

function openingMovements(ledgerId: string, from: string, to: string) {
  return scalar(
    db,
    `select coalesce(sum(opening_balance_minor), 0)::bigint as v from public.accounts
      where ledger_id = $1 and opening_date between $2::date and $3::date`,
    [ledgerId, from, to],
  );
}

describe("seed data", () => {
  it("loads the expected rows", async () => {
    expect(await scalar(db, `select count(*)::int as v from public.ledgers`)).toBe(2);
    expect(await scalar(db, `select count(*)::int as v from public.accounts`)).toBe(4);
    expect(await scalar(db, `select count(*)::int as v from public.transactions where status = 'posted'`)).toBe(15);
    expect(await scalar(db, `select count(*)::int as v from public.transactions where status = 'void'`)).toBe(1);
    expect(await scalar(db, `select count(*)::int as v from public.transfers`)).toBe(1);
    expect(
      await scalar(db, `select count(*)::int as v from public.ledger_members where user_id = $1 and role = 'owner'`, [OWNER]),
    ).toBe(2);
  });

  it("uses only synthetic example.test identities", async () => {
    const result = await db.query<{ email: string }>(`select email from public.app_users`);
    expect(result.rows.every((r) => r.email.endsWith("@example.test"))).toBe(true);
  });
});

describe("Parish, November 2026 (spec §6 worked example)", () => {
  const from = "2026-11-01";
  const to = "2026-11-30";

  it("opens at 10,000.00 (balance at the end of the day before the period)", async () => {
    expect(await ledgerBalance(PARISH, "2026-10-31")).toBe(lkr(10_000));
  });

  it("has income 80,000.00 and expenses 35,000.00 (void excluded)", async () => {
    expect(await periodFlow(PARISH, "income", from, to)).toBe(lkr(80_000));
    expect(await periodFlow(PARISH, "expense", from, to)).toBe(lkr(35_000));
  });

  it("closes at 55,000.00 = opening + net cash flow 45,000.00", async () => {
    const opening = await ledgerBalance(PARISH, "2026-10-31");
    const net = (await periodFlow(PARISH, "income", from, to)) - (await periodFlow(PARISH, "expense", from, to));
    const closing = await ledgerBalance(PARISH, to);
    expect(net).toBe(lkr(45_000));
    expect(closing).toBe(lkr(55_000));
    expect(closing).toBe(opening + net + (await openingMovements(PARISH, from, to)));
  });

  it("splits the closing balance across accounts, with the transfer moving cash to bank", async () => {
    expect(await accountBalance(PARISH_CASH, to)).toBe(lkr(18_500));
    expect(await accountBalance(PARISH_BANK, to)).toBe(lkr(36_500));
  });

  it("keeps the 15,000.00 transfer ledger-neutral", async () => {
    // The day before and the day of the transfer differ only by that day's
    // income/expense entries; on 18 Nov there are none.
    expect(await ledgerBalance(PARISH, "2026-11-18")).toBe(await ledgerBalance(PARISH, "2026-11-17"));
    expect(await accountBalance(PARISH_CASH, "2026-11-18")).toBe(
      (await accountBalance(PARISH_CASH, "2026-11-17")) - lkr(15_000),
    );
  });
});

describe("Personal, November 2026 (spec §16: new account opens mid-month)", () => {
  const from = "2026-11-01";
  const to = "2026-11-30";

  it("excludes the bank account before its opening date", async () => {
    expect(await accountBalance(PERSONAL_BANK, "2026-11-14")).toBe(0);
    expect(await ledgerBalance(PERSONAL, "2026-10-31")).toBe(lkr(10_000));
  });

  it("shows the 5,000.00 opening as a movement, not income", async () => {
    expect(await openingMovements(PERSONAL, from, to)).toBe(lkr(5_000));
    expect(await periodFlow(PERSONAL, "income", from, to)).toBe(lkr(25_000));
  });

  it("closes at 31,500.00 = 10,000 + net 16,500 + opening movement 5,000", async () => {
    const opening = await ledgerBalance(PERSONAL, "2026-10-31");
    const net = (await periodFlow(PERSONAL, "income", from, to)) - (await periodFlow(PERSONAL, "expense", from, to));
    const movements = await openingMovements(PERSONAL, from, to);
    expect(net).toBe(lkr(16_500));
    expect(await ledgerBalance(PERSONAL, to)).toBe(lkr(31_500));
    expect(await ledgerBalance(PERSONAL, to)).toBe(opening + net + movements);
    expect(await accountBalance(PERSONAL_CASH, to)).toBe(lkr(1_500));
    expect(await accountBalance(PERSONAL_BANK, to)).toBe(lkr(30_000));
  });
});

describe("ledger separation", () => {
  it("never shares accounts, categories or entries between ledgers", async () => {
    const crossed = await scalar(
      db,
      `select count(*)::int as v from public.transactions t
         join public.accounts a on a.id = t.account_id
         join public.categories c on c.id = t.category_id
        where a.ledger_id <> t.ledger_id or c.ledger_id <> t.ledger_id or c.kind <> t.type`,
    );
    expect(crossed).toBe(0);
  });
});
