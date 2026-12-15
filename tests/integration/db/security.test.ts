/**
 * Part 3: database security (spec §7, §10.3, §16 "Forged ledger ID or another
 * owner's record"). Everything runs through the real application role
 * `clergy_app` with RLS active. Scenario: anonymous, owner A, owner B,
 * disabled user, revoked member, forged ids.
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
  scenario,
  type Fixture,
} from "./actors";

const INSUFFICIENT_PRIVILEGE = "42501";
const READABLE_TABLES = [
  "app_users",
  "profiles",
  "ledgers",
  "ledger_members",
  "accounts",
  "categories",
  "transactions",
  "transfers",
  "audit_logs",
];

let db: PGlite;
let f: Fixture;
let txA: string; // a posted transaction in ledger A
let txB: string; // a posted transaction in ledger B

beforeAll(async () => {
  db = await createMigratedDatabase();
  f = await createFixture(db);
  const date = await dayOffset(db, -1);
  // SET LOCAL only works inside a transaction: commit these fixture entries.
  await db.exec("begin");
  await actAs(db, f.userA);
  txA = (await call<{ record: { id: string } }>(db, "create_transaction", f.ledgerA, id(), "expense", f.cashA, f.expenseA, 850000, date)).record.id;
  await actAs(db, f.userB);
  txB = (await call<{ record: { id: string } }>(db, "create_transaction", f.ledgerB, id(), "expense", f.cashB, f.expenseB, 150000, date)).record.id;
  await db.exec("commit");
});

afterAll(async () => {
  await db?.close();
});

describe("roles and grants", () => {
  it("clergy_app cannot bypass RLS and owns nothing", async () => {
    const role = await db.query<{ rolbypassrls: boolean; rolsuper: boolean; rolcanlogin: boolean }>(
      "select rolbypassrls, rolsuper, rolcanlogin from pg_roles where rolname = 'clergy_app'",
    );
    expect(role.rows[0]).toEqual({ rolbypassrls: false, rolsuper: false, rolcanlogin: false });
    expect(
      await count(db, `select count(*)::int as n from pg_class c join pg_roles r on r.oid = c.relowner where r.rolname = 'clergy_app'`),
    ).toBe(0);
  });

  it("every public table has RLS enabled", async () => {
    expect(
      await count(db, `select count(*)::int as n from pg_class c join pg_namespace n on n.oid = c.relnamespace
                       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`),
    ).toBe(0);
  });

  it.each([
    ["insert into public.transactions (ledger_id) values (gen_random_uuid())"],
    ["update public.transactions set amount_minor = 1"],
    ["delete from public.transactions"],
    ["update public.accounts set opening_balance_minor = 0"],
    ["insert into public.ledgers (name, kind) values ('Mine', 'parish')"],
    ["insert into public.ledger_members (ledger_id, user_id) values (gen_random_uuid(), gen_random_uuid())"],
    ["insert into public.app_users (id, email) values (gen_random_uuid(), 'x@example.test')"],
    ["insert into public.audit_logs (entity_type, entity_id, action, after_data) values ('profile', gen_random_uuid(), 'update', '{}')"],
    ["select * from public.idempotency_requests"],
    ["update public.profiles set created_at = now()"],
    ["select private.provision_user(gen_random_uuid(), 'x@example.test', 'X')"],
    ["select private.grant_ledger_role(gen_random_uuid(), gen_random_uuid(), 'owner')"],
    ["select private.account_balance_minor(gen_random_uuid())"],
  ])("the application role is denied: %s", async (sql) => {
    await scenario(db, async () => {
      await actAs(db, f.userA);
      const error = await failure(db, sql);
      expect(error.code, error.message).toBe(INSUFFICIENT_PRIVILEGE);
    });
  });
});

describe("no signed-in user", () => {
  it.each(READABLE_TABLES)("sees no rows in %s", async (table) => {
    await scenario(db, async () => {
      await actAs(db, null);
      expect(await count(db, `select count(*)::int as n from public.${table}`)).toBe(0);
    });
  });

  it("cannot call the write API", async () => {
    await scenario(db, async () => {
      await actAs(db, null);
      await expectApiError(db, { code: "CLA01" }, "create_category", f.ledgerA, id(), "Gifts", "income");
    });
  });

  it("a malformed user id fails closed", async () => {
    await scenario(db, async () => {
      await db.exec("set local role clergy_app");
      await db.query("select set_config('app.user_id', 'not-a-uuid', true)");
      const error = await failure(db, "select count(*) from public.ledgers");
      expect(error.code).toBe("22P02");
    });
  });
});

describe("owner A and owner B are isolated", () => {
  it("each owner sees only their own ledgers and entries", async () => {
    await scenario(db, async () => {
      await actAs(db, f.userA);
      const ledgersA = await db.query<{ id: string }>("select id from public.ledgers order by name");
      expect(ledgersA.rows.map((r) => r.id).sort()).toEqual([f.ledgerA, f.ledgerArchived].sort());
      expect(await count(db, "select count(*)::int as n from public.transactions where id = $1", [txB])).toBe(0);
      expect(await count(db, "select count(*)::int as n from public.accounts where ledger_id = $1", [f.ledgerB])).toBe(0);

      await actAs(db, f.userB);
      expect(await count(db, "select count(*)::int as n from public.ledgers")).toBe(1);
      expect(await count(db, "select count(*)::int as n from public.transactions where id = $1", [txA])).toBe(0);
      expect(await count(db, "select count(*)::int as n from public.audit_logs where ledger_id = $1", [f.ledgerA])).toBe(0);
    });
  });

  it("a forged ledger id is rejected exactly like a missing one", async () => {
    await scenario(db, async () => {
      await actAs(db, f.userA);
      const forged = await expectApiError(db, { code: "CLA04" }, "create_transaction",
        f.ledgerB, id(), "expense", f.cashB, f.expenseB, 100, await dayOffset(db, -1));
      const missing = await expectApiError(db, { code: "CLA04" }, "create_transaction",
        id(), id(), "expense", f.cashB, f.expenseB, 100, await dayOffset(db, -1));
      expect(forged.message).toBe(missing.message);
    });
  });

  it("another owner's record cannot be edited, voided or probed", async () => {
    await scenario(db, async () => {
      await actAs(db, f.userA);
      const other = await expectApiError(db, { code: "CLA04" }, "void_transaction", txB, 1, "Not mine");
      const nonexistent = await expectApiError(db, { code: "CLA04" }, "void_transaction", id(), 1, "Nothing");
      expect(other.message).toBe(nonexistent.message);
      await expectApiError(db, { code: "CLA04" }, "update_transaction",
        txB, 1, f.cashB, f.expenseB, 1, await dayOffset(db, -1));
      await expectApiError(db, { code: "CLA04" }, "archive_account", f.cashB, 1, true);
      await expectApiError(db, { code: "CLA04" }, "rename_category", f.expenseB, 1, "Hacked");
    });
  });

  it("an account or category from another ledger cannot be used in my ledger", async () => {
    await scenario(db, async () => {
      await actAs(db, f.userA);
      await expectApiError(db, { code: "CLV01", column: "account_id" }, "create_transaction",
        f.ledgerA, id(), "expense", f.cashB, f.expenseA, 100, await dayOffset(db, -1));
      await expectApiError(db, { code: "CLV01", column: "category_id" }, "create_transaction",
        f.ledgerA, id(), "expense", f.cashA, f.expenseB, 100, await dayOffset(db, -1));
      await expectApiError(db, { code: "CLV01", column: "to_account_id" }, "create_transfer",
        f.ledgerA, id(), f.cashA, f.cashB, 100, await dayOffset(db, -1));
    });
  });
});

describe("user lifecycle", () => {
  it("a disabled user loses all access even with membership", async () => {
    await scenario(db, async () => {
      await actAs(db, f.userDisabled);
      for (const table of READABLE_TABLES) {
        expect(await count(db, `select count(*)::int as n from public.${table}`), table).toBe(0);
      }
      await expectApiError(db, { code: "CLA01" }, "create_category", f.ledgerA, id(), "Gifts", "income");
    });
  });

  it("a user id that was never provisioned (e.g. a Neon Auth self sign-up) gets nothing", async () => {
    await scenario(db, async () => {
      await actAs(db, id());
      expect(await count(db, "select count(*)::int as n from public.ledgers")).toBe(0);
      await expectApiError(db, { code: "CLA01" }, "create_category", f.ledgerA, id(), "Gifts", "income");
    });
  });

  it("revoking membership removes access immediately", async () => {
    await scenario(db, async () => {
      await actAsOwner(db);
      await db.query("select private.revoke_ledger_role($1, $2)", [f.ledgerA, f.userA]);
      await actAs(db, f.userA);
      expect(await count(db, "select count(*)::int as n from public.ledgers where id = $1", [f.ledgerA])).toBe(0);
      expect(await count(db, "select count(*)::int as n from public.transactions where id = $1", [txA])).toBe(0);
      await expectApiError(db, { code: "CLA04" }, "void_transaction", txA, 1, "Gone");
    });
  });

  it("reserved roles (assistant/auditor) grant nothing in P0", async () => {
    await scenario(db, async () => {
      await actAsOwner(db);
      await db.query("select private.grant_ledger_role($1, $2, 'auditor')", [f.ledgerA, f.userB]);
      await actAs(db, f.userB);
      expect(await count(db, "select count(*)::int as n from public.ledgers where id = $1", [f.ledgerA])).toBe(0);
    });
  });
});

describe("own profile and audit visibility", () => {
  it("a user reads and edits only their own profile preferences", async () => {
    await scenario(db, async () => {
      await actAs(db, f.userA);
      expect(await count(db, "select count(*)::int as n from public.profiles")).toBe(1);
      expect(await count(db, "select count(*)::int as n from public.app_users")).toBe(1);
      const own = await db.query("update public.profiles set theme = 'dark' where id = $1", [f.userA]);
      expect(own.affectedRows).toBe(1);
      const other = await db.query("update public.profiles set theme = 'dark' where id = $1", [f.userB]);
      expect(other.affectedRows).toBe(0);
    });
  });

  it("audit history is visible to ledger owners only", async () => {
    await scenario(db, async () => {
      await actAs(db, f.userA);
      expect(await count(db, "select count(*)::int as n from public.audit_logs where entity_id = $1", [txA])).toBe(1);
      await actAs(db, f.userB);
      expect(await count(db, "select count(*)::int as n from public.audit_logs where entity_id = $1", [txA])).toBe(0);
    });
  });
});
