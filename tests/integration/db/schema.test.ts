/**
 * Part 2 schema tests: migrations apply from zero, and every static rule from
 * spec §10.1/§10.2 rejects bad rows. Runs on PGlite (real PostgreSQL in WASM).
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMigratedDatabase, migrationFiles } from "../../../scripts/db/pglite.mjs";
import { expectDbError, expectDbOk, inRollback, RESTRICTED_DELETE, SQLSTATE } from "./helpers";

const USER = "00000000-0000-4000-8000-00000000000a";
const LEDGER_A = "a0000000-0000-4000-8000-000000000001";
const LEDGER_B = "b0000000-0000-4000-8000-000000000001";
const A_CASH = "a1000000-0000-4000-8000-000000000001";
const A_BANK = "a1000000-0000-4000-8000-000000000002";
const B_CASH = "b1000000-0000-4000-8000-000000000001";
const A_INCOME = "a2000000-0000-4000-8000-000000000001";
const A_EXPENSE = "a2000000-0000-4000-8000-000000000002";
const B_EXPENSE = "b2000000-0000-4000-8000-000000000001";
const A_TX = "a3000000-0000-4000-8000-000000000001";

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDatabase();
  await db.exec(`
    insert into public.app_users (id, email) values ('${USER}', 'tester@example.test');
    insert into public.ledgers (id, name, kind) values
      ('${LEDGER_A}', 'Ledger A', 'parish'), ('${LEDGER_B}', 'Ledger B', 'personal');
    insert into public.ledger_members (ledger_id, user_id) values ('${LEDGER_A}', '${USER}');
    insert into public.accounts (id, ledger_id, name, type, opening_balance_minor, opening_date) values
      ('${A_CASH}', '${LEDGER_A}', 'Cash', 'cash', 100000, '2026-01-01'),
      ('${A_BANK}', '${LEDGER_A}', 'Bank', 'bank', 0, '2026-01-01'),
      ('${B_CASH}', '${LEDGER_B}', 'Cash', 'cash', 0, '2026-01-01');
    insert into public.categories (id, ledger_id, name, kind) values
      ('${A_INCOME}', '${LEDGER_A}', 'Donations', 'income'),
      ('${A_EXPENSE}', '${LEDGER_A}', 'Utilities', 'expense'),
      ('${B_EXPENSE}', '${LEDGER_B}', 'Utilities', 'expense');
    insert into public.transactions (id, ledger_id, account_id, category_id, type, amount_minor,
      transaction_date, category_name_snapshot, created_by, client_request_id) values
      ('${A_TX}', '${LEDGER_A}', '${A_CASH}', '${A_EXPENSE}', 'expense', 850000, '2026-12-01',
       'Utilities', '${USER}', 'c0000000-0000-4000-8000-000000000001');
  `);
});

afterAll(async () => {
  await db?.close();
});

/** Insert a transaction with sensible defaults; override any column. */
function insertTransaction(overrides: Record<string, string | number | null> = {}) {
  const row: Record<string, string | number | null> = {
    ledger_id: LEDGER_A,
    account_id: A_CASH,
    category_id: A_INCOME,
    type: "income",
    amount_minor: 2000000,
    transaction_date: "2026-12-10",
    category_name_snapshot: "Donations",
    created_by: USER,
    client_request_id: crypto.randomUUID(),
    ...overrides,
  };
  const columns = Object.keys(row);
  const sql = `insert into public.transactions (${columns.join(", ")})
               values (${columns.map((_, i) => `$${i + 1}`).join(", ")})`;
  return { sql, params: Object.values(row) };
}

function insertTransfer(overrides: Record<string, string | number | null> = {}) {
  const row: Record<string, string | number | null> = {
    ledger_id: LEDGER_A,
    from_account_id: A_CASH,
    to_account_id: A_BANK,
    amount_minor: 500000,
    transfer_date: "2026-12-10",
    created_by: USER,
    client_request_id: crypto.randomUUID(),
    ...overrides,
  };
  const columns = Object.keys(row);
  const sql = `insert into public.transfers (${columns.join(", ")})
               values (${columns.map((_, i) => `$${i + 1}`).join(", ")})`;
  return { sql, params: Object.values(row) };
}

describe("migrations", () => {
  it("use timestamped filenames in a stable order", () => {
    const files = migrationFiles();
    expect(files.length).toBeGreaterThanOrEqual(4);
    expect(files).toEqual([...files].sort());
  });

  it("create every table with row level security enabled", async () => {
    const result = await db.query<{ relname: string; relrowsecurity: boolean }>(`
      select c.relname, c.relrowsecurity from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' order by 1`);
    expect(result.rows.map((r) => r.relname)).toEqual([
      "accounts",
      "app_users",
      "audit_logs",
      "categories",
      "idempotency_requests",
      "ledger_members",
      "ledgers",
      "profiles",
      "transactions",
      "transfers",
    ]);
    expect(result.rows.every((r) => r.relrowsecurity)).toBe(true);
  });

  it("give idempotency_requests no policy at all (api functions only)", async () => {
    const result = await db.query(
      `select 1 from pg_policies where schemaname = 'public' and tablename = 'idempotency_requests'`,
    );
    expect(result.rows).toHaveLength(0);
  });

  it("create the indexes required by spec §10.2", async () => {
    const result = await db.query<{ indexname: string }>(
      `select indexname from pg_indexes where schemaname = 'public'`,
    );
    const names = result.rows.map((r) => r.indexname);
    for (const name of [
      "ledger_members_user_ledger_idx",
      "transactions_history_idx",
      "transactions_account_date_idx",
      "transactions_category_date_idx",
      "transfers_history_idx",
      "transfers_from_account_date_idx",
      "transfers_to_account_date_idx",
      "accounts_active_name_key",
      "categories_active_name_key",
    ]) {
      expect(names).toContain(name);
    }
  });

  it("store money as bigint and calendar dates as date", async () => {
    const result = await db.query<{ table_name: string; column_name: string; data_type: string }>(`
      select table_name, column_name, data_type from information_schema.columns
      where table_schema = 'public'
        and (column_name like '%_minor' or column_name in ('transaction_date', 'transfer_date', 'opening_date'))
      order by 1, 2`);
    for (const row of result.rows) {
      const expected = row.column_name.endsWith("_minor") ? "bigint" : "date";
      expect(row.data_type, `${row.table_name}.${row.column_name}`).toBe(expected);
    }
    expect(result.rows).toHaveLength(6);
  });
});

describe("ledgers, members and profiles", () => {
  it("default to LKR and accept only LKR", async () => {
    await expectDbError(db, `insert into public.ledgers (name, kind, currency) values ('X', 'parish', 'USD')`, [], {
      code: SQLSTATE.checkViolation,
      constraint: "ledgers_currency_lkr",
    });
  });

  it("accept only personal or parish ledgers", async () => {
    await expectDbError(db, `insert into public.ledgers (name, kind) values ('X', 'business')`, [], {
      code: SQLSTATE.checkViolation,
      constraint: "ledgers_kind_valid",
    });
  });

  it("require canonical names (trimmed, single spaces, 1-80 chars)", async () => {
    for (const name of [" Parish", "Parish ", "Par  ish", "", "x".repeat(81)]) {
      await expectDbError(db, `insert into public.ledgers (name, kind) values ($1, 'parish')`, [name], {
        code: SQLSTATE.checkViolation,
        constraint: "ledgers_name_valid",
      });
    }
  });

  it("allow only known member roles", async () => {
    await expectDbError(
      db,
      `insert into public.ledger_members (ledger_id, user_id, role) values ($1, $2, 'admin')`,
      [LEDGER_B, USER],
      { code: SQLSTATE.checkViolation, constraint: "ledger_members_role_valid" },
    );
  });

  it("require a provisioned app user for membership and profiles", async () => {
    const ghost = crypto.randomUUID();
    await expectDbError(db, `insert into public.ledger_members (ledger_id, user_id) values ($1, $2)`, [LEDGER_B, ghost], {
      code: SQLSTATE.foreignKeyViolation,
    });
    await expectDbError(db, `insert into public.profiles (id) values ($1)`, [ghost], {
      code: SQLSTATE.foreignKeyViolation,
    });
  });

  it("validate profile preferences", async () => {
    await expectDbOk(db, `insert into public.profiles (id) values ($1)`, [USER]);
    await expectDbError(db, `insert into public.profiles (id, theme) values ($1, 'blue')`, [USER], {
      code: SQLSTATE.checkViolation,
      constraint: "profiles_theme_valid",
    });
    await expectDbError(db, `insert into public.profiles (id, language) values ($1, 'fr')`, [USER], {
      code: SQLSTATE.checkViolation,
      constraint: "profiles_language_valid",
    });
    await expectDbError(db, `insert into public.profiles (id, timezone) values ($1, 'Asia/Colombo; drop')`, [USER], {
      code: SQLSTATE.checkViolation,
      constraint: "profiles_timezone_format",
    });
  });

  it("refuse to delete a ledger that has accounts", async () => {
    await expectDbError(db, `delete from public.ledgers where id = $1`, [LEDGER_A], {
      code: RESTRICTED_DELETE,
    });
  });
});

describe("accounts", () => {
  it("allow negative opening balances within range", async () => {
    await expectDbOk(
      db,
      `insert into public.accounts (ledger_id, name, type, opening_balance_minor, opening_date)
       values ($1, 'Overdrawn', 'bank', -500000, '2026-01-01')`,
      [LEDGER_A],
    );
  });

  it("reject out-of-range opening balances and unknown types", async () => {
    await expectDbError(
      db,
      `insert into public.accounts (ledger_id, name, type, opening_balance_minor, opening_date)
       values ($1, 'Huge', 'cash', 100000000000000, '2026-01-01')`,
      [LEDGER_A],
      { code: SQLSTATE.checkViolation, constraint: "accounts_opening_balance_range" },
    );
    await expectDbError(
      db,
      `insert into public.accounts (ledger_id, name, type, opening_date) values ($1, 'Card', 'credit', '2026-01-01')`,
      [LEDGER_A],
      { code: SQLSTATE.checkViolation, constraint: "accounts_type_valid" },
    );
  });

  it("keep active account names unique per ledger, ignoring case", async () => {
    await expectDbError(
      db,
      `insert into public.accounts (ledger_id, name, type, opening_date) values ($1, 'CASH', 'cash', '2026-01-01')`,
      [LEDGER_A],
      { code: SQLSTATE.uniqueViolation, constraint: "accounts_active_name_key" },
    );
  });

  it("allow reusing a name once the old account is archived", async () => {
    await inRollback(db, async () => {
      await db.query(`update public.accounts set archived_at = now() where id = $1`, [A_BANK]);
      await db.query(
        `insert into public.accounts (ledger_id, name, type, opening_date) values ($1, 'Bank', 'bank', '2026-06-01')`,
        [LEDGER_A],
      );
    });
  });

  it("never move to another ledger", async () => {
    await expectDbError(db, `update public.accounts set ledger_id = $1 where id = $2`, [LEDGER_B, A_BANK], {
      code: SQLSTATE.checkViolation,
      message: /ledger_id cannot be changed/,
    });
  });

  it("cannot be deleted while transactions reference them", async () => {
    await expectDbError(db, `delete from public.accounts where id = $1`, [A_CASH], {
      code: RESTRICTED_DELETE,
    });
  });

  it("stamp updated_at on every update", async () => {
    await inRollback(db, async () => {
      await db.query(`update public.accounts set updated_at = '2020-01-01' where id = $1`, [A_BANK]);
      await db.query(`update public.accounts set name = 'Bank account' where id = $1`, [A_BANK]);
      const result = await db.query<{ newer: boolean }>(
        `select updated_at > '2020-01-02' as newer from public.accounts where id = $1`,
        [A_BANK],
      );
      expect(result.rows[0]?.newer).toBe(true);
    });
  });
});

describe("categories", () => {
  it("accept only income or expense", async () => {
    await expectDbError(db, `insert into public.categories (ledger_id, name, kind) values ($1, 'Gifts', 'gift')`, [LEDGER_A], {
      code: SQLSTATE.checkViolation,
      constraint: "categories_kind_valid",
    });
  });

  it("keep active names unique per ledger and kind, ignoring case", async () => {
    await expectDbError(db, `insert into public.categories (ledger_id, name, kind) values ($1, 'DONATIONS', 'income')`, [LEDGER_A], {
      code: SQLSTATE.uniqueViolation,
      constraint: "categories_active_name_key",
    });
    // Same name is fine for the other kind and in another ledger.
    await expectDbOk(db, `insert into public.categories (ledger_id, name, kind) values ($1, 'Donations', 'expense')`, [LEDGER_A]);
    await expectDbOk(db, `insert into public.categories (ledger_id, name, kind) values ($1, 'Donations', 'income')`, [LEDGER_B]);
  });

  it("reject names with stray whitespace", async () => {
    await expectDbError(db, `insert into public.categories (ledger_id, name, kind) values ($1, 'Mass  intentions', 'income')`, [LEDGER_A], {
      code: SQLSTATE.checkViolation,
      constraint: "categories_name_valid",
    });
  });

  it("cannot change kind while transactions use them", async () => {
    await expectDbError(db, `update public.categories set kind = 'income' where id = $1`, [A_EXPENSE], {
      code: SQLSTATE.foreignKeyViolation,
    });
  });

  it("cannot be deleted while transactions use them", async () => {
    await expectDbError(db, `delete from public.categories where id = $1`, [A_EXPENSE], {
      code: RESTRICTED_DELETE,
    });
  });
});

describe("transactions", () => {
  it("accept a valid posted entry with defaults", async () => {
    await inRollback(db, async () => {
      const { sql, params } = insertTransaction({ title: "Feast day donation" });
      await db.query(sql, params);
      const result = await db.query<{ status: string; version: number }>(
        `select status, version from public.transactions where title = 'Feast day donation'`,
      );
      expect(result.rows[0]).toEqual({ status: "posted", version: 1 });
    });
  });

  it.each([0, -100, 100000000000000])("reject amount %s", async (amount) => {
    const { sql, params } = insertTransaction({ amount_minor: amount });
    await expectDbError(db, sql, params, {
      code: SQLSTATE.checkViolation,
      constraint: "transactions_amount_range",
    });
  });

  it("reject an account from another ledger", async () => {
    const { sql, params } = insertTransaction({ account_id: B_CASH });
    await expectDbError(db, sql, params, {
      code: SQLSTATE.foreignKeyViolation,
      constraint: "transactions_account_same_ledger_fkey",
    });
  });

  it("reject a category from another ledger", async () => {
    const { sql, params } = insertTransaction({ type: "expense", category_id: B_EXPENSE });
    await expectDbError(db, sql, params, {
      code: SQLSTATE.foreignKeyViolation,
      constraint: "transactions_category_same_ledger_kind_fkey",
    });
  });

  it("reject income booked to an expense category", async () => {
    const { sql, params } = insertTransaction({ type: "income", category_id: A_EXPENSE });
    await expectDbError(db, sql, params, {
      code: SQLSTATE.foreignKeyViolation,
      constraint: "transactions_category_same_ledger_kind_fkey",
    });
  });

  it.each([
    [{ type: "transfer" }, "transactions_type_valid"],
    [{ payment_method: "crypto" }, "transactions_payment_method_valid"],
    [{ title: "x".repeat(121) }, "transactions_title_valid"],
    [{ title: "   " }, "transactions_title_valid"],
    [{ notes: "x".repeat(2001) }, "transactions_notes_length"],
    [{ reference: "x".repeat(121) }, "transactions_reference_valid"],
    [{ status: "deleted" }, "transactions_status_valid"],
    [{ transaction_date: "1899-12-31" }, "transactions_date_range"],
  ])("reject %j (%s)", async (override, constraint) => {
    const { sql, params } = insertTransaction(override);
    await expectDbError(db, sql, params, { code: SQLSTATE.checkViolation, constraint });
  });

  it("accept the maximum allowed lengths", async () => {
    const { sql, params } = insertTransaction({
      title: "t".repeat(120),
      notes: "n".repeat(2000),
      reference: "r".repeat(120),
      payment_method: "bank_transfer",
    });
    await expectDbOk(db, sql, params);
  });

  it("require complete void metadata, and none on posted rows", async () => {
    const voidWithoutReason = insertTransaction({ status: "void", voided_at: "2026-12-11T10:00:00Z", voided_by: USER });
    await expectDbError(db, voidWithoutReason.sql, voidWithoutReason.params, {
      code: SQLSTATE.checkViolation,
      constraint: "transactions_void_metadata",
    });
    const postedWithReason = insertTransaction({ void_reason: "Duplicate" });
    await expectDbError(db, postedWithReason.sql, postedWithReason.params, {
      code: SQLSTATE.checkViolation,
      constraint: "transactions_void_metadata",
    });
    const validVoid = insertTransaction({
      status: "void",
      void_reason: "Duplicate entry",
      voided_at: "2026-12-11T10:00:00Z",
      voided_by: USER,
    });
    await expectDbOk(db, validVoid.sql, validVoid.params);
  });

  it("use each client request id once per ledger", async () => {
    const requestId = crypto.randomUUID();
    await inRollback(db, async () => {
      const first = insertTransaction({ client_request_id: requestId });
      await db.query(first.sql, first.params);
      const second = insertTransaction({ client_request_id: requestId });
      let code: string | undefined;
      try {
        await db.query(second.sql, second.params);
      } catch (error) {
        code = (error as { code?: string }).code;
      }
      expect(code).toBe(SQLSTATE.uniqueViolation);
    });
  });

  it("never move between ledgers", async () => {
    await expectDbError(db, `update public.transactions set ledger_id = $1 where id = $2`, [LEDGER_B, A_TX], {
      code: SQLSTATE.checkViolation,
      message: /ledger_id cannot be changed/,
    });
  });
});

describe("transfers", () => {
  it("accept a same-ledger transfer between two accounts", async () => {
    const { sql, params } = insertTransfer();
    await expectDbOk(db, sql, params);
  });

  it("reject a transfer to the same account", async () => {
    const { sql, params } = insertTransfer({ to_account_id: A_CASH });
    await expectDbError(db, sql, params, {
      code: SQLSTATE.checkViolation,
      constraint: "transfers_distinct_accounts",
    });
  });

  it("reject a cross-ledger transfer (disallowed in P0)", async () => {
    const { sql, params } = insertTransfer({ to_account_id: B_CASH });
    await expectDbError(db, sql, params, {
      code: SQLSTATE.foreignKeyViolation,
      constraint: "transfers_to_account_same_ledger_fkey",
    });
  });

  it("reject non-positive amounts and incomplete voids", async () => {
    const zero = insertTransfer({ amount_minor: 0 });
    await expectDbError(db, zero.sql, zero.params, {
      code: SQLSTATE.checkViolation,
      constraint: "transfers_amount_range",
    });
    const badVoid = insertTransfer({ status: "void", void_reason: "Mistake" });
    await expectDbError(db, badVoid.sql, badVoid.params, {
      code: SQLSTATE.checkViolation,
      constraint: "transfers_void_metadata",
    });
  });
});

describe("audit_logs", () => {
  const insertAudit = `insert into public.audit_logs (ledger_id, actor_id, entity_type, entity_id, action, after_data)
                       values ($1, $2, 'transaction', $3, 'create', '{"amount_minor": "850000"}')`;

  it("accept inserts", async () => {
    await expectDbOk(db, insertAudit, [LEDGER_A, USER, A_TX]);
  });

  it("are append-only: update, delete and truncate are rejected", async () => {
    await inRollback(db, async () => {
      await db.query(insertAudit, [LEDGER_A, USER, A_TX]);
      for (const statement of [
        `update public.audit_logs set action = 'void'`,
        `delete from public.audit_logs`,
        `truncate public.audit_logs`,
      ]) {
        await db.exec("savepoint attempt");
        let code: string | undefined;
        try {
          await db.exec(statement);
        } catch (error) {
          code = (error as { code?: string }).code;
        }
        await db.exec("rollback to savepoint attempt");
        expect(code, statement).toBe(SQLSTATE.restrictViolation);
      }
    });
  });

  it("require a ledger except for profile events, and some data", async () => {
    await expectDbError(
      db,
      `insert into public.audit_logs (entity_type, entity_id, action, after_data) values ('transaction', $1, 'create', '{}')`,
      [A_TX],
      { code: SQLSTATE.checkViolation, constraint: "audit_logs_ledger_required" },
    );
    await expectDbOk(
      db,
      `insert into public.audit_logs (actor_id, entity_type, entity_id, action, after_data) values ($1, 'profile', $1, 'update', '{}')`,
      [USER],
    );
    await expectDbError(
      db,
      `insert into public.audit_logs (ledger_id, entity_type, entity_id, action) values ($1, 'transaction', $2, 'create')`,
      [LEDGER_A, A_TX],
      { code: SQLSTATE.checkViolation, constraint: "audit_logs_has_data" },
    );
  });
});

describe("idempotency_requests", () => {
  const insert = `insert into public.idempotency_requests (ledger_id, actor_id, request_id, operation, payload_hash, resource_id)
                  values ($1, $2, $3, $4, $5, $6)`;
  const hash = "a".repeat(64);

  it("reject reusing a request id across operation types", async () => {
    const requestId = crypto.randomUUID();
    await inRollback(db, async () => {
      await db.query(insert, [LEDGER_A, USER, requestId, "transaction.create", hash, A_TX]);
      let code: string | undefined;
      try {
        await db.query(insert, [LEDGER_A, USER, requestId, "transfer.create", hash, A_TX]);
      } catch (error) {
        code = (error as { code?: string }).code;
      }
      expect(code).toBe(SQLSTATE.uniqueViolation);
    });
  });

  it("require a SHA-256 hex payload hash and a known operation", async () => {
    await expectDbError(db, insert, [LEDGER_A, USER, crypto.randomUUID(), "transaction.create", "not-a-hash", A_TX], {
      code: SQLSTATE.checkViolation,
      constraint: "idempotency_requests_payload_hash_format",
    });
    await expectDbError(db, insert, [LEDGER_A, USER, crypto.randomUUID(), "ledger.delete", hash, A_TX], {
      code: SQLSTATE.checkViolation,
      constraint: "idempotency_requests_operation_valid",
    });
  });
});
