/**
 * Part 7: transfers, the balance engine and opening corrections end to end on
 * real PostgreSQL 18.7 through a real app login (clergy_app_login ->
 * clergy_app, RLS on), via src/lib/db. Includes a seeded property test that
 * compares the database balances with the pure TypeScript engine.
 */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startEmbeddedPostgres } from "../../../scripts/db/embedded.mjs";
import type { CurrentUser } from "@/lib/auth/identity";
import { closePool } from "@/lib/db/client";
import { classifyDbError } from "@/lib/db/errors";
import { addDays } from "@/lib/dates";
import { listRecentActivity } from "@/lib/finance/activity";
import { accountBalance, ledgerBalance, type LedgerRecords } from "@/lib/finance/balance-engine";
import { correctAccountOpening, getLedgerBalances } from "@/lib/finance/balances";
import { createTransaction } from "@/lib/finance/transactions";
import {
  createTransfer,
  getTransferDetail,
  getTransferFormData,
  updateTransfer,
  voidTransfer,
} from "@/lib/finance/transfers";
import type { CreateTransferInput } from "@/lib/validation/transfers";

let stop: () => Promise<void>;
let owner: pg.Client;
const A: CurrentUser = { id: crypto.randomUUID(), email: "a@example.test", displayName: "A", sessionVersion: 1 };
const B: CurrentUser = { id: crypto.randomUUID(), email: "b@example.test", displayName: "B", sessionVersion: 1 };
let ledger: string;
let personal: string;
let cash: string;
let bank: string;
let late: string;
let oldBox: string;
let personalWallet: string;
let offerings: string;
let today: string;
let yesterday: string;

const transfer = (over: Partial<CreateTransferInput> = {}): CreateTransferInput => ({
  ledgerId: ledger,
  clientRequestId: crypto.randomUUID(),
  fromAccountId: cash,
  toAccountId: bank,
  amountMinor: 300_000n,
  transferDate: yesterday,
  notes: "Sunday collection deposited",
  ...over,
});

async function failure(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return classifyDbError(error);
  }
  throw new Error("expected an error");
}

const balanceOf = async (user: CurrentUser, ledgerId: string, accountId: string, asOf?: string) =>
  (await getLedgerBalances(user, ledgerId, asOf)).accounts.find((a) => a.accountId === accountId)!;

beforeAll(async () => {
  const started = await startEmbeddedPostgres();
  stop = started.stop;
  owner = new pg.Client({ connectionString: started.url });
  await owner.connect();
  const password = crypto.randomUUID();
  await owner.query(`create role clergy_app_login login password '${password}'`);
  await owner.query("grant clergy_app to clergy_app_login with inherit true, set true");
  const url = new URL(started.url);
  url.username = "clergy_app_login";
  url.password = password;
  process.env.DATABASE_URL = url.toString();

  for (const u of [A, B]) await owner.query("select private.provision_user($1, $2, $3)", [u.id, u.email, u.displayName]);
  ledger = (await owner.query<{ id: string }>("select private.create_ledger('Parish', 'parish') as id")).rows[0]!.id;
  personal = (await owner.query<{ id: string }>("select private.create_ledger('Personal', 'personal') as id")).rows[0]!.id;
  for (const l of [ledger, personal]) await owner.query("select private.grant_ledger_role($1, $2, 'owner')", [l, A.id]);
  today = (await owner.query<{ d: string }>("select to_char((now() at time zone 'Asia/Colombo')::date, 'YYYY-MM-DD') as d")).rows[0]!.d;
  yesterday = addDays(today, -1);

  const ids = await owner.query<{ id: string; name: string }>(
    `insert into public.accounts (ledger_id, name, type, opening_balance_minor, opening_date, archived_at) values
       ($1, 'Cash', 'cash', 1000000, $2::date - 60, null),
       ($1, 'Bank', 'bank', 0, $2::date - 60, null),
       ($1, 'Late', 'other', 500000, $2::date - 5, null),
       ($1, 'Old box', 'cash', 0, $2::date - 60, now())
     returning id, name`, [ledger, today]);
  [cash, bank, late, oldBox] = ["Cash", "Bank", "Late", "Old box"].map((n) => ids.rows.find((r) => r.name === n)!.id) as
    [string, string, string, string];
  personalWallet = (await owner.query<{ id: string }>(
    "insert into public.accounts (ledger_id, name, type, opening_balance_minor, opening_date) values ($1, 'Wallet', 'cash', 0, $2::date - 60) returning id",
    [personal, today],
  )).rows[0]!.id;
  offerings = (await owner.query<{ id: string }>(
    "insert into public.categories (ledger_id, name, kind) values ($1, 'Offerings', 'income') returning id", [ledger],
  )).rows[0]!.id;
}, 180_000);

afterAll(async () => {
  await closePool();
  await owner?.end();
  await stop?.();
}, 60_000);

describe("recording transfers", () => {
  it("moves money between accounts once, never changes the ledger total, and replays a retry", async () => {
    const before = await getLedgerBalances(A, ledger);
    const input = transfer();
    const first = await createTransfer(A, input);
    const retry = await createTransfer(A, input);
    expect(first.replayed).toBe(false);
    expect(retry).toMatchObject({ replayed: true, record: { id: first.record.id } });
    expect(first.record).toMatchObject({
      fromAccountName: "Cash", toAccountName: "Bank", amountMinor: 300_000n, transferDate: yesterday,
      notes: "Sunday collection deposited", status: "posted", version: 1,
    });

    const after = await getLedgerBalances(A, ledger);
    expect(after.totalMinor).toBe(before.totalMinor);
    const delta = (id: string) =>
      after.accounts.find((a) => a.accountId === id)!.balanceMinor - before.accounts.find((a) => a.accountId === id)!.balanceMinor;
    expect(delta(cash)).toBe(-300_000n);
    expect(delta(bank)).toBe(300_000n);
  });

  it("the same request id with a different payload is a conflict on the request id", async () => {
    const input = transfer();
    await createTransfer(A, input);
    expect(await failure(createTransfer(A, { ...input, amountMinor: 1n }))).toMatchObject({
      kind: "conflict", field: "client_request_id",
    });
  });

  it("rejects bad legs and dates with the right field (the database is the authority)", async () => {
    expect(await failure(createTransfer(A, transfer({ toAccountId: cash })))).toMatchObject({ kind: "validation", field: "to_account_id" });
    expect(await failure(createTransfer(A, transfer({ toAccountId: oldBox })))).toMatchObject({ kind: "validation", field: "to_account_id" });
    expect(await failure(createTransfer(A, transfer({ fromAccountId: oldBox })))).toMatchObject({ kind: "validation", field: "from_account_id" });
    // An account of another ledger, even one the user owns.
    expect(await failure(createTransfer(A, transfer({ toAccountId: personalWallet })))).toMatchObject({ kind: "validation", field: "to_account_id" });
    expect(await failure(createTransfer(A, transfer({ transferDate: addDays(today, 1) })))).toMatchObject({ kind: "validation", field: "transfer_date" });
    // Before the later of the two opening dates.
    expect(await failure(createTransfer(A, transfer({ toAccountId: late, transferDate: addDays(today, -6) }))))
      .toMatchObject({ kind: "validation", field: "transfer_date" });
    expect(await failure(createTransfer(A, transfer({ amountMinor: 0n })))).toMatchObject({ kind: "validation" });
  });

  it("a user without access can't create, read or see balances (indistinguishable from missing)", async () => {
    const { record } = await createTransfer(A, transfer());
    expect((await failure(createTransfer(B, transfer()))).status).toBe(404);
    expect(await getTransferDetail(B, record.id)).toBeNull();
    expect((await failure(getLedgerBalances(B, ledger))).status).toBe(404);
    expect((await failure(voidTransfer(B, { id: record.id, version: 1, reason: "x" }))).status).toBe(404);
  });

  it("form data lists active accounts with live balances; archived only when kept", async () => {
    const accounts = await getTransferFormData(A, ledger);
    expect(accounts.map((a) => a.name)).toEqual(["Bank", "Cash", "Late"]);
    const kept = await getTransferFormData(A, ledger, [oldBox]);
    expect(kept.find((a) => a.id === oldBox)).toMatchObject({ archived: true });
    const current = await getLedgerBalances(A, ledger);
    for (const a of accounts) {
      expect(a.balanceMinor).toBe(current.accounts.find((b) => b.accountId === a.id)!.balanceMinor);
    }
  });
});

describe("correcting and voiding transfers", () => {
  it("an audited correction updates both sides; a stale version is refused", async () => {
    const { record } = await createTransfer(A, transfer({ amountMinor: 100_000n }));
    const lateBefore = (await balanceOf(A, ledger, late)).balanceMinor;
    const bankBefore = (await balanceOf(A, ledger, bank)).balanceMinor;

    const updated = await updateTransfer(A, {
      id: record.id, version: 1, fromAccountId: cash, toAccountId: late,
      amountMinor: 120_000n, transferDate: yesterday, notes: null,
    });
    expect(updated).toMatchObject({ toAccountName: "Late", amountMinor: 120_000n, notes: null, version: 2 });
    expect((await balanceOf(A, ledger, late)).balanceMinor - lateBefore).toBe(120_000n);
    expect((await balanceOf(A, ledger, bank)).balanceMinor - bankBefore).toBe(-100_000n);

    expect(await failure(updateTransfer(A, {
      id: record.id, version: 1, fromAccountId: cash, toAccountId: bank,
      amountMinor: 1n, transferDate: yesterday, notes: null,
    }))).toMatchObject({ kind: "conflict" });

    const detail = await getTransferDetail(A, record.id);
    expect(detail!.audit.map((e) => e.action)).toEqual(["create", "update"]);
    const changes = Object.fromEntries(detail!.audit[1]!.changes.map((c) => [c.field, [c.before, c.after]]));
    expect(changes.To).toEqual(["Bank", "Late"]);
    expect(changes.Amount?.[1]).toContain("1,200.00");
    expect(changes.Notes).toBeDefined();
    expect(detail!.audit[0]!.actor).toBe("you");
  });

  it("voiding restores both balances, keeps the record, and can't be repeated or edited", async () => {
    const before = await getLedgerBalances(A, ledger);
    const { record } = await createTransfer(A, transfer({ amountMinor: 70_000n }));
    const voided = await voidTransfer(A, { id: record.id, version: 1, reason: "Entered twice" });
    expect(voided).toMatchObject({ status: "void", voidReason: "Entered twice", version: 2 });
    const after = await getLedgerBalances(A, ledger);
    expect(after).toEqual(before);

    expect(await failure(voidTransfer(A, { id: record.id, version: 2, reason: "again" }))).toMatchObject({ kind: "conflict" });
    expect(await failure(updateTransfer(A, {
      id: record.id, version: 2, fromAccountId: cash, toAccountId: bank, amountMinor: 1n, transferDate: yesterday, notes: null,
    }))).toMatchObject({ kind: "conflict" });
    expect((await getTransferDetail(A, record.id))!.audit.map((e) => [e.action, e.reason])).toEqual([
      ["create", null], ["void", "Entered twice"],
    ]);
  });
});

describe("balances", () => {
  it("as of a past date ignores later records; an account opened later contributes nothing", async () => {
    const asOf = addDays(today, -10);
    const balances = await getLedgerBalances(A, ledger, asOf);
    expect(balances.asOf).toBe(asOf);
    expect(balances.accounts.find((a) => a.accountId === late)).toEqual({ accountId: late, opened: false, balanceMinor: 0n });
    // Nothing above is dated before yesterday, so cash still holds its opening balance.
    expect(balances.accounts.find((a) => a.accountId === cash)!.balanceMinor).toBe(1_000_000n);
    expect(balances.totalMinor).toBe(1_000_000n);
  });

  it("refuses a future as-of date with the as_of field", async () => {
    expect(await failure(getLedgerBalances(A, ledger, addDays(today, 1)))).toMatchObject({ kind: "validation", field: "as_of" });
  });

  it("archived accounts keep counting in the ledger total", async () => {
    const before = await getLedgerBalances(A, ledger);
    await owner.query("update public.accounts set opening_balance_minor = 5000 where id = $1", [oldBox]);
    const after = await getLedgerBalances(A, ledger);
    expect(after.totalMinor - before.totalMinor).toBe(5_000n);
    await owner.query("update public.accounts set opening_balance_minor = 0 where id = $1", [oldBox]);
  });
});

describe("opening balance correction", () => {
  it("is audited with its reason and shifts every balance from the opening date", async () => {
    const [account] = (await owner.query<{ version: number }>("select version from public.accounts where id = $1", [bank])).rows;
    const before = await balanceOf(A, ledger, bank);
    const corrected = await correctAccountOpening(A, {
      id: bank, version: account!.version, openingBalanceMinor: 25_000n,
      openingDate: addDays(today, -60), reason: "Statement showed Rs 250 on day one",
    });
    expect(corrected).toMatchObject({ openingBalanceMinor: 25_000n, version: account!.version + 1 });
    expect((await balanceOf(A, ledger, bank)).balanceMinor - before.balanceMinor).toBe(25_000n);

    const audit = await owner.query<{ action: string; reason: string }>(
      "select action, reason from public.audit_logs where entity_type = 'account' and entity_id = $1 order by id desc limit 1", [bank]);
    expect(audit.rows[0]).toEqual({ action: "correct_opening", reason: "Statement showed Rs 250 on day one" });
  });

  it("refuses a missing reason, a stale version, and an opening date after the first entry", async () => {
    await createTransaction(A, {
      ledgerId: ledger, clientRequestId: crypto.randomUUID(), type: "income", accountId: cash, categoryId: offerings,
      amountMinor: 10_000n, transactionDate: addDays(today, -30), title: null, notes: null, paymentMethod: null, reference: null,
    });
    const version = (await owner.query<{ version: number }>("select version from public.accounts where id = $1", [cash])).rows[0]!.version;
    const base = { id: cash, version, openingBalanceMinor: 1_000_000n, openingDate: addDays(today, -60), reason: "Fix" };
    expect(await failure(correctAccountOpening(A, { ...base, reason: "   " }))).toMatchObject({ field: "reason" });
    expect(await failure(correctAccountOpening(A, { ...base, version: version - 1 }))).toMatchObject({ kind: "conflict" });
    expect(await failure(correctAccountOpening(A, { ...base, openingDate: addDays(today, -20) })))
      .toMatchObject({ kind: "validation", field: "opening_date" });
    expect(await failure(correctAccountOpening(B, base))).toMatchObject({ status: 404 });
  });
});

describe("unified recent activity", () => {
  it("merges entries and transfers, newest first, each tagged with its kind", async () => {
    const activity = await listRecentActivity(A, ledger, 50);
    expect(new Set(activity.map((a) => a.kind))).toEqual(new Set(["transaction", "transfer"]));
    const dates = activity.map((a) => (a.kind === "transfer" ? a.item.transferDate : a.item.transactionDate));
    expect([...dates].sort().reverse()).toEqual(dates);
    expect(await listRecentActivity(A, ledger, 3)).toHaveLength(3);
  });
});

// -----------------------------------------------------------------------------
// Property test: SQL balance engine == TypeScript balance engine
// -----------------------------------------------------------------------------
/** Small deterministic PRNG (mulberry32) so failures are reproducible. */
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

describe("property: database balances match the TypeScript engine", () => {
  it("for random ledgers and as-of dates (seeded)", async () => {
    const rand = prng(20261216);
    const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
    const pick = <T>(items: T[]) => items[int(0, items.length - 1)]!;
    const amount = () => (rand() < 0.1 ? BigInt(int(1, 9_999_999)) * 1_000_000n : BigInt(int(1, 50_000_000)));
    const later = (a: string, b: string) => (a > b ? a : b);

    for (let round = 0; round < 20; round++) {
      const ledgerId = (await owner.query<{ id: string }>("select private.create_ledger($1, 'parish') as id", [`P${round}`])).rows[0]!.id;
      await owner.query("select private.grant_ledger_role($1, $2, 'owner')", [ledgerId, A.id]);
      const cats = await owner.query<{ id: string; kind: "income" | "expense" }>(
        "insert into public.categories (ledger_id, name, kind) values ($1, 'In', 'income'), ($1, 'Out', 'expense') returning id, kind",
        [ledgerId]);
      const categoryOf = (kind: "income" | "expense") => cats.rows.find((c) => c.kind === kind)!.id;

      const records: LedgerRecords = { accounts: [], flows: [], transfers: [] };
      const accountCount = int(1, 4);
      for (let i = 0; i < accountCount; i++) {
        const opening = BigInt(int(-2_000_000, 20_000_000));
        const openingDate = addDays(today, -int(0, 90));
        const { id } = (await owner.query<{ id: string }>(
          `insert into public.accounts (ledger_id, name, type, opening_balance_minor, opening_date, archived_at)
           values ($1, $2, 'cash', $3, $4, case when $5 then now() end) returning id`,
          [ledgerId, `A${i}`, opening.toString(), openingDate, rand() < 0.2],
        )).rows[0]!;
        records.accounts.push({ id, openingBalanceMinor: opening, openingDate });
      }

      const daysSince = (date: string) => Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);
      for (let i = int(0, 25); i > 0; i--) {
        const account = pick(records.accounts);
        const type = rand() < 0.5 ? "income" : "expense";
        const date = addDays(today, -int(0, daysSince(account.openingDate)));
        const status = rand() < 0.15 ? "void" : "posted";
        const amountMinor = amount();
        await owner.query(
          `insert into public.transactions (ledger_id, account_id, category_id, type, amount_minor, transaction_date,
             category_name_snapshot, status, void_reason, voided_at, voided_by, created_by, client_request_id)
           values ($1, $2, $3, $4, $5, $6, 'x', $7, case when $7 = 'void' then 'test' end,
                   case when $7 = 'void' then now() end, case when $7 = 'void' then $8::uuid end, $8, gen_random_uuid())`,
          [ledgerId, account.id, categoryOf(type), type, amountMinor.toString(), date, status, A.id]);
        records.flows.push({ accountId: account.id, type, amountMinor, date, status });
      }
      if (records.accounts.length >= 2) {
        for (let i = int(0, 10); i > 0; i--) {
          const from = pick(records.accounts);
          const to = pick(records.accounts.filter((a) => a.id !== from.id));
          const date = addDays(today, -int(0, daysSince(later(from.openingDate, to.openingDate))));
          const status = rand() < 0.15 ? "void" : "posted";
          const amountMinor = amount();
          await owner.query(
            `insert into public.transfers (ledger_id, from_account_id, to_account_id, amount_minor, transfer_date,
               status, void_reason, voided_at, voided_by, created_by, client_request_id)
             values ($1, $2, $3, $4, $5, $6, case when $6 = 'void' then 'test' end,
                     case when $6 = 'void' then now() end, case when $6 = 'void' then $7::uuid end, $7, gen_random_uuid())`,
            [ledgerId, from.id, to.id, amountMinor.toString(), date, status, A.id]);
          records.transfers.push({ fromAccountId: from.id, toAccountId: to.id, amountMinor, date, status });
        }
      }

      const dates = [today, addDays(today, -int(1, 30)), addDays(today, -int(31, 100)), ...records.accounts.map((a) => a.openingDate)];
      for (const asOf of dates) {
        const db = await getLedgerBalances(A, ledgerId, asOf);
        const context = `round ${round}, as of ${asOf}`;
        expect(db.totalMinor, context).toBe(ledgerBalance(records, asOf));
        for (const account of records.accounts) {
          const row = db.accounts.find((a) => a.accountId === account.id)!;
          expect(row.balanceMinor, `${context}, account ${account.id}`).toBe(accountBalance(account, records, asOf));
          expect(row.opened, context).toBe(account.openingDate <= asOf);
        }
      }
    }
  }, 120_000);
});
