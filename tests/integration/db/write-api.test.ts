/**
 * Part 3: audited write API (spec §4, §5, §10.2, §15, §16). Each test runs as
 * owner A through the application role and is rolled back afterwards.
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createMigratedDatabase } from "../../../scripts/db/pglite.mjs";
import {
  actAs,
  actAsOwner,
  call,
  count,
  createFixture,
  dayOffset,
  expectApiError,
  failure,
  id,
  type Fixture,
} from "./actors";

interface Txn {
  id: string;
  version: number;
  status: string;
  amount_minor: number;
  title: string | null;
  notes: string | null;
  reference: string | null;
  account_id: string;
  category_id: string;
  category_name_snapshot: string;
  transaction_date: string;
}
interface Created<T> {
  record: T;
  replayed: boolean;
}

let db: PGlite;
let f: Fixture;
let yesterday: string;
let today: string;
let tomorrow: string;

beforeAll(async () => {
  db = await createMigratedDatabase();
  f = await createFixture(db);
  yesterday = await dayOffset(db, -1);
  today = await dayOffset(db, 0);
  tomorrow = await dayOffset(db, 1);
});

afterAll(async () => {
  await db?.close();
});

// Each test: fresh transaction as owner A, rolled back afterwards.
beforeEach(async () => {
  await db.exec("begin");
  await actAs(db, f.userA);
  return async () => {
    await db.exec("rollback");
  };
});

const createExpense = (requestId = id(), amount = 850000, overrides: { date?: string; title?: string | null } = {}) =>
  call<Created<Txn>>(db, "create_transaction", f.ledgerA, requestId, "expense", f.cashA, f.expenseA,
    amount, overrides.date ?? yesterday, overrides.title ?? "Electricity bill", null, "bank_transfer", "CEB-1");

async function balance(accountId: string): Promise<number> {
  await actAsOwner(db);
  const result = await db.query<{ v: number }>("select private.account_balance_minor($1) as v", [accountId]);
  await actAs(db, f.userA);
  return result.rows[0]!.v;
}

async function auditRows(entityId: string) {
  await actAsOwner(db);
  const result = await db.query<{ action: string; actor_id: string; reason: string | null; before_data: unknown; after_data: unknown }>(
    "select action, actor_id, reason, before_data, after_data from public.audit_logs where entity_id = $1 order by id",
    [entityId],
  );
  await actAs(db, f.userA);
  return result.rows;
}

describe("create_transaction", () => {
  it("creates a posted entry and an audit row in the same transaction", async () => {
    const result = await createExpense();
    expect(result.replayed).toBe(false);
    expect(result.record).toMatchObject({ status: "posted", version: 1, amount_minor: 850000, category_name_snapshot: "Utilities" });
    const audit = await auditRows(result.record.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: "create", actor_id: f.userA, before_data: null });
  });

  it("an identical retry returns the original entry (exactly one row, one audit)", async () => {
    const requestId = id();
    const first = await createExpense(requestId);
    const retry = await createExpense(requestId);
    expect(retry.replayed).toBe(true);
    expect(retry.record.id).toBe(first.record.id);
    expect(await count(db, "select count(*)::int as n from public.transactions where id = $1", [first.record.id])).toBe(1);
    expect(await auditRows(first.record.id)).toHaveLength(1);
  });

  it("reusing a request id with a different payload is a conflict", async () => {
    const requestId = id();
    await createExpense(requestId, 850000);
    await expectApiError(db, { code: "CLC02", column: "client_request_id" }, "create_transaction",
      f.ledgerA, requestId, "expense", f.cashA, f.expenseA, 999, yesterday);
  });

  it("reusing a request id for a different operation is a conflict", async () => {
    const requestId = id();
    await createExpense(requestId);
    await expectApiError(db, { code: "CLC02" }, "create_category", f.ledgerA, requestId, "Gifts", "income");
  });

  it("trims text and stores blanks as null", async () => {
    const { record } = await call<Created<Txn>>(db, "create_transaction", f.ledgerA, id(), "income", f.cashA, f.incomeA,
      2000000, yesterday, "  Feast day  ", "   ", null, "");
    expect(record).toMatchObject({ title: "Feast day", notes: null, reference: null });
  });

  it.each([
    ["future date", { date: "tomorrow" }, "transaction_date"],
    ["date before the account opened", { date: "beforeOpening" }, "transaction_date"],
  ])("rejects a %s", async (_label, { date }, column) => {
    const value = date === "tomorrow" ? tomorrow : await dayOffset(db, -91);
    await expectApiError(db, { code: "CLV01", column }, "create_transaction",
      f.ledgerA, id(), "expense", f.cashA, f.expenseA, 100, value);
  });

  it("accepts today's date", async () => {
    const { record } = await createExpense(id(), 100, { date: today });
    expect(record.transaction_date).toBe(today);
  });

  it("rejects archived accounts and categories for new entries", async () => {
    await expectApiError(db, { code: "CLV01", column: "account_id" }, "create_transaction",
      f.ledgerA, id(), "expense", f.archivedAccountA, f.expenseA, 100, yesterday);
    await expectApiError(db, { code: "CLV01", column: "category_id" }, "create_transaction",
      f.ledgerA, id(), "expense", f.cashA, f.archivedExpenseA, 100, yesterday);
  });

  it("rejects a category of the wrong type and an unknown type", async () => {
    await expectApiError(db, { code: "CLV01", column: "category_id" }, "create_transaction",
      f.ledgerA, id(), "income", f.cashA, f.expenseA, 100, yesterday);
    await expectApiError(db, { code: "CLV01", column: "type" }, "create_transaction",
      f.ledgerA, id(), "transfer", f.cashA, f.expenseA, 100, yesterday);
  });

  it("static rules still surface with their constraint name", async () => {
    await expectApiError(db, { code: "23514", constraint: "transactions_amount_range" }, "create_transaction",
      f.ledgerA, id(), "expense", f.cashA, f.expenseA, 0, yesterday);
    await expectApiError(db, { code: "23514", constraint: "transactions_title_valid" }, "create_transaction",
      f.ledgerA, id(), "expense", f.cashA, f.expenseA, 100, yesterday, "x".repeat(121));
  });

  it("an archived ledger accepts no changes", async () => {
    await expectApiError(db, { code: "CLS01" }, "create_category", f.ledgerArchived, id(), "Gifts", "income");
  });

  it("a failed create leaves no idempotency claim behind", async () => {
    const requestId = id();
    await expectApiError(db, { code: "CLV01" }, "create_transaction",
      f.ledgerA, requestId, "expense", f.cashA, f.expenseA, 100, tomorrow);
    const retried = await createExpense(requestId, 100);
    expect(retried.replayed).toBe(false);
  });
});

describe("update_transaction", () => {
  it("updates with the expected version, bumps it and audits before/after", async () => {
    const { record } = await createExpense();
    const updated = await call<Txn>(db, "update_transaction", record.id, 1, f.bankA, f.expenseA, 900000, yesterday,
      "Electricity (corrected)", "Meter re-read", "bank_transfer", "CEB-1");
    expect(updated).toMatchObject({ version: 2, amount_minor: 900000, account_id: f.bankA, notes: "Meter re-read" });
    const audit = await auditRows(record.id);
    expect(audit.map((a) => a.action)).toEqual(["create", "update"]);
    expect(audit[1]!.before_data).toMatchObject({ amount_minor: 850000, version: 1 });
    expect(audit[1]!.after_data).toMatchObject({ amount_minor: 900000, version: 2 });
  });

  it("rejects a stale version (no silent overwrite)", async () => {
    const { record } = await createExpense();
    await call(db, "update_transaction", record.id, 1, f.cashA, f.expenseA, 1, yesterday);
    const error = await expectApiError(db, { code: "CLC01", column: "version" }, "update_transaction",
      record.id, 1, f.cashA, f.expenseA, 2, yesterday);
    expect(error.detail).toBe("2");
  });

  it("an unchanged save does not create a new version or audit row", async () => {
    const { record } = await createExpense();
    const same = await call<Txn>(db, "update_transaction", record.id, 1, f.cashA, f.expenseA, 850000, yesterday,
      "Electricity bill", null, "bank_transfer", "CEB-1");
    expect(same.version).toBe(1);
    expect(await auditRows(record.id)).toHaveLength(1);
  });

  it("a new category updates the snapshot; the type can never change", async () => {
    const otherExpense = (await call<Created<{ id: string }>>(db, "create_category", f.ledgerA, id(), "Maintenance", "expense")).record.id;
    const { record } = await createExpense();
    const updated = await call<Txn>(db, "update_transaction", record.id, 1, f.cashA, otherExpense, 850000, yesterday);
    expect(updated.category_name_snapshot).toBe("Maintenance");
    await expectApiError(db, { code: "CLV01", column: "category_id" }, "update_transaction",
      record.id, 2, f.cashA, f.incomeA, 850000, yesterday);
  });

  it("keeps an unchanged archived account, but cannot switch to one", async () => {
    const { record } = await createExpense();
    await actAsOwner(db);
    await db.query("update public.accounts set archived_at = now() where id = $1", [f.cashA]);
    await actAs(db, f.userA);
    const kept = await call<Txn>(db, "update_transaction", record.id, 1, f.cashA, f.expenseA, 1000, yesterday);
    expect(kept.version).toBe(2);
    await expectApiError(db, { code: "CLV01", column: "account_id" }, "update_transaction",
      record.id, 2, f.archivedAccountA, f.expenseA, 1000, yesterday);
  });
});

describe("void_transaction", () => {
  it("requires a reason, excludes the entry from balances and preserves the audit trail", async () => {
    const before = await balance(f.cashA);
    const { record } = await createExpense(id(), 850000);
    expect(await balance(f.cashA)).toBe(before - 850000);

    await expectApiError(db, { code: "CLV01", column: "void_reason" }, "void_transaction", record.id, 1, "  ");
    const voided = await call<Txn & { void_reason: string; voided_by: string }>(db, "void_transaction", record.id, 1, "Duplicate entry");
    expect(voided).toMatchObject({ status: "void", void_reason: "Duplicate entry", voided_by: f.userA, version: 2 });
    expect(await balance(f.cashA)).toBe(before);

    const audit = await auditRows(record.id);
    expect(audit.map((a) => a.action)).toEqual(["create", "void"]);
    expect(audit[1]!.reason).toBe("Duplicate entry");
  });

  it("a void entry cannot be voided again or edited", async () => {
    const { record } = await createExpense();
    await call(db, "void_transaction", record.id, 1, "Mistake");
    await expectApiError(db, { code: "CLS01" }, "void_transaction", record.id, 2, "Again");
    await expectApiError(db, { code: "CLS01" }, "update_transaction", record.id, 2, f.cashA, f.expenseA, 1, yesterday);
  });

  it("void records are never deleted", async () => {
    const { record } = await createExpense();
    await call(db, "void_transaction", record.id, 1, "Mistake");
    expect(await count(db, "select count(*)::int as n from public.transactions where id = $1", [record.id])).toBe(1);
  });
});

describe("transfers (spec §16: 5,000 cash -> bank)", () => {
  it("moves money between accounts without changing the ledger total", async () => {
    const cash = await balance(f.cashA);
    const bank = await balance(f.bankA);
    const { record } = await call<Created<{ id: string; version: number }>>(db, "create_transfer",
      f.ledgerA, id(), f.cashA, f.bankA, 500000, yesterday, "Deposit");
    expect(await balance(f.cashA)).toBe(cash - 500000);
    expect(await balance(f.bankA)).toBe(bank + 500000);
    await call(db, "void_transfer", record.id, 1, "Entered twice");
    expect(await balance(f.cashA)).toBe(cash);
    expect(await balance(f.bankA)).toBe(bank);
  });

  it("rejects the same account, archived accounts and dates before either opening", async () => {
    await expectApiError(db, { code: "CLV01", column: "to_account_id" }, "create_transfer",
      f.ledgerA, id(), f.cashA, f.cashA, 100, yesterday);
    await expectApiError(db, { code: "CLV01", column: "to_account_id" }, "create_transfer",
      f.ledgerA, id(), f.cashA, f.archivedAccountA, 100, yesterday);
    await expectApiError(db, { code: "CLV01", column: "transfer_date" }, "create_transfer",
      f.ledgerA, id(), f.cashA, f.bankA, 100, await dayOffset(db, -91));
  });

  it("supports replay and versioned edits", async () => {
    const requestId = id();
    const first = await call<Created<{ id: string }>>(db, "create_transfer", f.ledgerA, requestId, f.cashA, f.bankA, 100, yesterday);
    const again = await call<Created<{ id: string }>>(db, "create_transfer", f.ledgerA, requestId, f.cashA, f.bankA, 100, yesterday);
    expect(again).toMatchObject({ replayed: true, record: { id: first.record.id } });
    const edited = await call<{ version: number; amount_minor: number }>(db, "update_transfer",
      first.record.id, 1, f.bankA, f.cashA, 200, yesterday, "Reversed direction");
    expect(edited).toMatchObject({ version: 2, amount_minor: 200 });
    await expectApiError(db, { code: "CLC01" }, "update_transfer", first.record.id, 1, f.cashA, f.bankA, 300, yesterday);
  });
});

describe("accounts", () => {
  it("creates an account (idempotently) with a signed opening balance", async () => {
    const requestId = id();
    const created = await call<Created<{ id: string; name: string; opening_balance_minor: number }>>(db, "create_account",
      f.ledgerA, requestId, "  Parish   savings ", "bank", -250000, yesterday);
    expect(created.record).toMatchObject({ name: "Parish savings", opening_balance_minor: -250000 });
    const replay = await call<Created<{ id: string }>>(db, "create_account",
      f.ledgerA, requestId, "Parish savings", "bank", -250000, yesterday);
    expect(replay).toMatchObject({ replayed: true, record: { id: created.record.id } });
  });

  it("keeps active names unique and opening dates out of the future", async () => {
    await expectApiError(db, { code: "23505", constraint: "accounts_active_name_key" }, "create_account",
      f.ledgerA, id(), "CASH", "cash", 0, yesterday);
    await expectApiError(db, { code: "CLV01", column: "opening_date" }, "create_account",
      f.ledgerA, id(), "Later", "cash", 0, tomorrow);
  });

  it("archiving with a remaining balance needs explicit acknowledgement (no silent write-off)", async () => {
    const error = await expectApiError(db, { code: "CLV01", column: "acknowledge_balance" }, "archive_account", f.cashA, 1, false);
    expect(error.detail).toBe("1000000");
    const archived = await call<{ archived_at: string | null }>(db, "archive_account", f.cashA, 1, true);
    expect(archived.archived_at).not.toBeNull();
    expect(await balance(f.cashA)).toBe(1000000); // still counted
    const audit = await auditRows(f.cashA);
    expect(audit.at(-1)).toMatchObject({ action: "archive" });
    const restored = await call<{ archived_at: string | null; version: number }>(db, "unarchive_account", f.cashA, 2);
    expect(restored).toMatchObject({ archived_at: null, version: 3 });
  });

  it("an empty account archives without acknowledgement", async () => {
    const archived = await call<{ archived_at: string | null }>(db, "archive_account", f.bankA, 1);
    expect(archived.archived_at).not.toBeNull();
  });

  it("opening corrections are audited and cannot orphan earlier entries", async () => {
    await createExpense(id(), 100, { date: await dayOffset(db, -30) });
    await expectApiError(db, { code: "CLV01", column: "reason" }, "correct_account_opening",
      f.cashA, 1, 2000000, f.openingDate, "");
    const orphan = await expectApiError(db, { code: "CLV01", column: "opening_date" }, "correct_account_opening",
      f.cashA, 1, 1000000, await dayOffset(db, -10), "Opened later");
    expect(orphan.detail).toBe(await dayOffset(db, -30));
    const corrected = await call<{ opening_balance_minor: number; version: number }>(db, "correct_account_opening",
      f.cashA, 1, 1200000, f.openingDate, "Counted cash box again");
    expect(corrected).toMatchObject({ opening_balance_minor: 1200000, version: 2 });
    const audit = await auditRows(f.cashA);
    expect(audit.at(-1)).toMatchObject({ action: "correct_opening", reason: "Counted cash box again" });
  });
});

describe("categories", () => {
  it("rename keeps the label on existing entries; archive blocks new use; unarchive restores", async () => {
    const { record } = await createExpense();
    await call(db, "rename_category", f.expenseA, 1, "Electricity & water");
    expect(await count(db, "select count(*)::int as n from public.transactions where id = $1 and category_name_snapshot = 'Utilities'", [record.id])).toBe(1);

    await call(db, "archive_category", f.expenseA, 2);
    await expectApiError(db, { code: "CLV01", column: "category_id" }, "create_transaction",
      f.ledgerA, id(), "expense", f.cashA, f.expenseA, 100, yesterday);
    await expectApiError(db, { code: "CLS01" }, "archive_category", f.expenseA, 3);

    await call(db, "unarchive_category", f.expenseA, 3);
    const again = await createExpense();
    expect(again.record.category_name_snapshot).toBe("Electricity & water");
  });

  it("names are unique among active categories of the same kind", async () => {
    await expectApiError(db, { code: "23505", constraint: "categories_active_name_key" }, "create_category",
      f.ledgerA, id(), " donations ", "income");
    const created = await call<Created<{ name: string }>>(db, "create_category", f.ledgerA, id(), "Donations", "expense");
    expect(created.record.name).toBe("Donations");
  });
});

describe("provisioning (owner only)", () => {
  it("provisions a user with profile and audit, grants and revokes ledgers", async () => {
    await actAsOwner(db);
    const user = id();
    await db.query("select private.provision_user($1, '  New.Priest@Example.TEST ', '  Fr.  John ')", [user]);
    const row = await db.query<{ email: string; display_name: string }>(
      "select u.email, p.display_name from public.app_users u join public.profiles p using (id) where u.id = $1", [user]);
    expect(row.rows[0]).toEqual({ email: "new.priest@example.test", display_name: "Fr. John" });

    await db.query("select private.grant_ledger_role($1, $2, 'owner')", [f.ledgerA, user]);
    await db.query("select private.grant_ledger_role($1, $2, 'owner')", [f.ledgerA, user]); // no-op
    await db.query("select private.revoke_ledger_role($1, $2)", [f.ledgerA, user]);
    const actions = await db.query<{ action: string }>(
      "select action from public.audit_logs where entity_id = $1 order by id", [user]);
    expect(actions.rows.map((r) => r.action)).toEqual(["create", "grant", "revoke"]);
    const actors = await count(db, "select count(*)::int as n from public.audit_logs where entity_id = $1 and actor_id is not null", [user]);
    expect(actors).toBe(0);
  });

  it("rejects duplicate emails", async () => {
    await actAsOwner(db);
    const error = await failure(db, "select private.provision_user($1, 'OWNER-A@example.test', 'Copy')", [id()]);
    expect(error.code).toBe("23505");
  });
});
