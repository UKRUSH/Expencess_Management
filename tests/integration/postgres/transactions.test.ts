/**
 * Part 6: income/expense services end to end on real PostgreSQL 18.7 through
 * a real app login (clergy_app_login -> clergy_app, RLS on), via src/lib/db.
 */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startEmbeddedPostgres } from "../../../scripts/db/embedded.mjs";
import type { CurrentUser } from "@/lib/auth/identity";
import { closePool } from "@/lib/db/client";
import { classifyDbError } from "@/lib/db/errors";
import {
  createTransaction,
  getEntryFormData,
  getTransactionDetail,
  listRecentTransactions,
  updateTransaction,
  voidTransaction,
} from "@/lib/finance/transactions";
import type { CreateTransactionInput } from "@/lib/validation/transactions";

let stop: () => Promise<void>;
let owner: pg.Client;
const A: CurrentUser = { id: crypto.randomUUID(), email: "a@example.test", displayName: "A", sessionVersion: 1 };
const B: CurrentUser = { id: crypto.randomUUID(), email: "b@example.test", displayName: "B", sessionVersion: 1 };
let ledger: string;
let cash: string;
let bank: string;
let oldBox: string;
let utilities: string;
let supplies: string;
let printing: string;
let donations: string;
let yesterday: string;

const entry = (over: Partial<CreateTransactionInput> = {}): CreateTransactionInput => ({
  ledgerId: ledger,
  clientRequestId: crypto.randomUUID(),
  type: "expense",
  accountId: cash,
  categoryId: utilities,
  amountMinor: 850_000n,
  transactionDate: yesterday,
  title: "Electricity bill",
  notes: null,
  paymentMethod: "bank_transfer",
  reference: "CEB-DEC",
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
  await owner.query("select private.grant_ledger_role($1, $2, 'owner')", [ledger, A.id]);
  yesterday = (await owner.query<{ d: string }>("select to_char((now() at time zone 'Asia/Colombo')::date - 1, 'YYYY-MM-DD') as d")).rows[0]!.d;

  const ids = await owner.query<{ id: string; name: string }>(
    `insert into public.accounts (ledger_id, name, type, opening_balance_minor, opening_date, archived_at) values
       ($1, 'Cash', 'cash', 1000000, current_date - 60, null),
       ($1, 'Bank', 'bank', 0, current_date - 60, null),
       ($1, 'Old box', 'cash', 0, current_date - 60, now())
     returning id, name`, [ledger]);
  [cash, bank, oldBox] = ["Cash", "Bank", "Old box"].map((n) => ids.rows.find((r) => r.name === n)!.id) as [string, string, string];
  const cats = await owner.query<{ id: string; name: string }>(
    `insert into public.categories (ledger_id, name, kind, archived_at) values
       ($1, 'Utilities', 'expense', null), ($1, 'Supplies', 'expense', null),
       ($1, 'Printing', 'expense', now()), ($1, 'Donations', 'income', null)
     returning id, name`, [ledger]);
  [utilities, supplies, printing, donations] = ["Utilities", "Supplies", "Printing", "Donations"]
    .map((n) => cats.rows.find((r) => r.name === n)!.id) as [string, string, string, string];
}, 180_000);

afterAll(async () => {
  await closePool();
  await owner?.end();
  await stop?.();
}, 60_000);

describe("recording entries", () => {
  it("creates an entry once; a retry with the same request id replays it", async () => {
    const input = entry();
    const first = await createTransaction(A, input);
    const retry = await createTransaction(A, input);
    expect(first.replayed).toBe(false);
    expect(retry).toMatchObject({ replayed: true, record: { id: first.record.id } });
    expect(first.record).toMatchObject({
      accountName: "Cash", categoryName: "Utilities", amountMinor: 850_000n, transactionDate: yesterday,
      title: "Electricity bill", paymentMethod: "bank_transfer", status: "posted", version: 1,
    });
  });

  it("the same request id with a different amount is a conflict on the request id", async () => {
    const input = entry();
    await createTransaction(A, input);
    const error = await failure(createTransaction(A, { ...input, amountMinor: 1n }));
    expect(error).toMatchObject({ kind: "conflict", field: "client_request_id" });
  });

  it("rejects archived accounts/categories, wrong-type categories and future dates with the right field", async () => {
    expect(await failure(createTransaction(A, entry({ accountId: oldBox })))).toMatchObject({ field: "account_id" });
    expect(await failure(createTransaction(A, entry({ categoryId: printing })))).toMatchObject({ field: "category_id" });
    expect(await failure(createTransaction(A, entry({ categoryId: donations })))).toMatchObject({ field: "category_id" });
    const tomorrow = (await owner.query<{ d: string }>("select to_char((now() at time zone 'Asia/Colombo')::date + 1, 'YYYY-MM-DD') as d")).rows[0]!.d;
    expect(await failure(createTransaction(A, entry({ transactionDate: tomorrow })))).toMatchObject({ field: "transaction_date" });
  });

  it("another user can't record into this ledger or see its entries", async () => {
    expect(await failure(createTransaction(B, entry()))).toMatchObject({ status: 404 });
    expect(await listRecentTransactions(B, ledger)).toEqual([]);
  });
});

describe("entry form data", () => {
  it("lists active accounts with current balances and recent categories first", async () => {
    const data = await getEntryFormData(A, ledger, "expense");
    expect(data.accounts.map((a) => a.name)).toEqual(["Bank", "Cash"]);
    const cashOption = data.accounts.find((a) => a.id === cash)!;
    // opening 10,000.00 minus the expenses recorded above
    const spent = (await owner.query<{ s: string }>(
      "select coalesce(sum(amount_minor), 0)::text as s from public.transactions where account_id = $1 and status = 'posted'", [cash])).rows[0]!.s;
    expect(cashOption.balanceMinor).toBe(1_000_000n - BigInt(spent));
    expect(data.categories.map((c) => c.name)).toEqual(["Supplies", "Utilities"]);
    expect(data.categories.find((c) => c.id === utilities)!.recent).toBe(true);
    expect(data.defaultAccountId).toBe(cash);
  });

  it("keeps an entry's archived account/category available when editing it", async () => {
    const data = await getEntryFormData(A, ledger, "expense", { accountId: oldBox, categoryId: printing });
    expect(data.accounts.find((a) => a.id === oldBox)?.archived).toBe(true);
    expect(data.categories.find((c) => c.id === printing)?.archived).toBe(true);
  });
});

describe("editing and voiding", () => {
  it("edits with the expected version, records readable changes, and rejects stale edits", async () => {
    const { record } = await createTransaction(A, entry());
    const updated = await updateTransaction(A, {
      id: record.id, version: 1, accountId: bank, categoryId: supplies, amountMinor: 900_000n,
      transactionDate: yesterday, title: "Electricity (corrected)", notes: "Meter re-read", paymentMethod: "cheque", reference: null,
    });
    expect(updated).toMatchObject({ version: 2, accountName: "Bank", categoryName: "Supplies", amountMinor: 900_000n });

    const stale = await failure(updateTransaction(A, { ...updated, id: record.id, version: 1 }));
    expect(stale).toMatchObject({ kind: "conflict", status: 409 });

    const detail = await getTransactionDetail(A, record.id);
    expect(detail!.audit.map((a) => [a.action, a.actor])).toEqual([["create", "you"], ["update", "you"]]);
    expect(detail!.audit[1]!.changes).toEqual(expect.arrayContaining([
      { field: "Amount", before: "LKR 8,500.00", after: "LKR 9,000.00" },
      { field: "Account", before: "Cash", after: "Bank" },
      { field: "Category", before: "Utilities", after: "Supplies" },
    ]));
  });

  it("voiding needs the current version, keeps the entry, and removes it from the balance", async () => {
    const before = (await getEntryFormData(A, ledger, "expense")).accounts.find((a) => a.id === cash)!.balanceMinor;
    const { record } = await createTransaction(A, entry({ amountMinor: 123_400n }));
    const during = (await getEntryFormData(A, ledger, "expense")).accounts.find((a) => a.id === cash)!.balanceMinor;
    expect(during).toBe(before - 123_400n);

    const voided = await voidTransaction(A, { id: record.id, version: 1, reason: "Entered twice" });
    expect(voided).toMatchObject({ status: "void", voidReason: "Entered twice", version: 2 });
    const after = (await getEntryFormData(A, ledger, "expense")).accounts.find((a) => a.id === cash)!.balanceMinor;
    expect(after).toBe(before);
    expect((await getTransactionDetail(A, record.id))!.audit.at(-1)).toMatchObject({ action: "void", reason: "Entered twice" });
    expect(await failure(voidTransaction(A, { id: record.id, version: 2, reason: "Again" }))).toMatchObject({ status: 409 });
  });

  it("another user gets nothing for an existing entry id", async () => {
    const { record } = await createTransaction(A, entry());
    expect(await getTransactionDetail(B, record.id)).toBeNull();
    expect(await failure(voidTransaction(B, { id: record.id, version: 1, reason: "Not mine" }))).toMatchObject({ status: 404 });
  });

  it("balances are only for ledgers the caller can read", async () => {
    expect(await failure(getEntryFormData(B, ledger, "expense"))).toMatchObject({ status: 404 });
  });
});
