/**
 * Part 5: ledger/account/category services end to end on a real PostgreSQL
 * 18.7 server, connected exactly like production: through a LOGIN role that
 * is a member of clergy_app (RLS on), via src/lib/db (pool + withDb).
 */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startEmbeddedPostgres } from "../../../scripts/db/embedded.mjs";
import type { CurrentUser } from "@/lib/auth/identity";
import { closePool } from "@/lib/db/client";
import { classifyDbError } from "@/lib/db/errors";
import {
  archiveAccount,
  archiveCategory,
  chooseActiveLedger,
  createAccount,
  createCategory,
  listAccounts,
  listCategories,
  listLedgers,
  renameCategory,
  updateAccount,
} from "@/lib/finance/setup";

let stop: () => Promise<void>;
let owner: pg.Client;
const A: CurrentUser = { id: crypto.randomUUID(), email: "a@example.test", displayName: "A", sessionVersion: 1 };
const B: CurrentUser = { id: crypto.randomUUID(), email: "b@example.test", displayName: "B", sessionVersion: 1 };
let ledgerA: string;
let ledgerB: string;

async function expectError(promise: Promise<unknown>) {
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

  // The application's own login, exactly as `npm run db:app-login` creates it.
  const password = crypto.randomUUID();
  await owner.query(`create role clergy_app_login login password '${password}'`);
  await owner.query("grant clergy_app to clergy_app_login with inherit true, set true");
  const url = new URL(started.url);
  url.username = "clergy_app_login";
  url.password = password;
  process.env.DATABASE_URL = url.toString();

  for (const user of [A, B]) {
    await owner.query("select private.provision_user($1, $2, $3)", [user.id, user.email, user.displayName]);
  }
  ledgerA = (await owner.query<{ id: string }>("select private.create_ledger('Parish A', 'parish') as id")).rows[0]!.id;
  ledgerB = (await owner.query<{ id: string }>("select private.create_ledger('Personal B', 'personal') as id")).rows[0]!.id;
  await owner.query("select private.grant_ledger_role($1, $2, 'owner')", [ledgerA, A.id]);
  await owner.query("select private.grant_ledger_role($1, $2, 'owner')", [ledgerB, B.id]);
}, 180_000);

afterAll(async () => {
  await closePool();
  await owner?.end();
  await stop?.();
}, 60_000);

describe("ledgers", () => {
  it("each user sees only their own ledgers", async () => {
    expect((await listLedgers(A)).map((l) => l.id)).toEqual([ledgerA]);
    expect((await listLedgers(B)).map((l) => l.id)).toEqual([ledgerB]);
  });

  it("a remembered ledger id the user can't see falls back to their own (never trusted)", async () => {
    const ledgers = await listLedgers(A);
    expect(chooseActiveLedger(ledgers, ledgerB)?.id).toBe(ledgerA);
    expect(chooseActiveLedger(ledgers, "not-a-uuid")?.id).toBe(ledgerA);
    expect(chooseActiveLedger([], ledgerA)).toBeNull();
  });

  it("a stale session version reads nothing", async () => {
    expect(await listLedgers({ ...A, sessionVersion: 99 })).toEqual([]);
  });
});

describe("accounts", () => {
  it("creates idempotently and returns exact money and calendar dates", async () => {
    const requestId = crypto.randomUUID();
    const input = {
      ledgerId: ledgerA, clientRequestId: requestId, name: "Parish cash box", type: "cash" as const,
      openingDate: "2026-10-01", openingBalanceMinor: 1_000_050n,
    };
    const first = await createAccount(A, input);
    const replay = await createAccount(A, input);
    expect(first.replayed).toBe(false);
    expect(replay).toMatchObject({ replayed: true, record: { id: first.record.id } });

    const [account] = (await listAccounts(A, ledgerA)).filter((a) => a.id === first.record.id);
    expect(account).toMatchObject({ openingBalanceMinor: 1_000_050n, openingDate: "2026-10-01", version: 1, archivedAt: null });
    expect(typeof account!.openingBalanceMinor).toBe("bigint");
  });

  it("rejects a stale edit with a conflict, then accepts the current version", async () => {
    const { record } = await createAccount(A, {
      ledgerId: ledgerA, clientRequestId: crypto.randomUUID(), name: "Bank", type: "bank",
      openingDate: "2026-10-01", openingBalanceMinor: 0n,
    });
    const renamed = await updateAccount(A, { id: record.id, version: 1, name: "Parish bank", type: "bank" });
    expect(renamed.version).toBe(2);
    const stale = await expectError(updateAccount(A, { id: record.id, version: 1, name: "Old", type: "bank" }));
    expect(stale).toMatchObject({ kind: "conflict", status: 409 });
  });

  it("archiving an account with money asks for confirmation (balance in detail)", async () => {
    const { record } = await createAccount(A, {
      ledgerId: ledgerA, clientRequestId: crypto.randomUUID(), name: "Petty cash", type: "cash",
      openingDate: "2026-10-01", openingBalanceMinor: 250_000n,
    });
    const needsConfirm = await expectError(archiveAccount(A, { id: record.id, version: 1, acknowledgeBalance: false }));
    expect(needsConfirm).toMatchObject({ kind: "validation", field: "acknowledge_balance", detail: "250000" });
    const archived = await archiveAccount(A, { id: record.id, version: 1, acknowledgeBalance: true });
    expect(archived.archivedAt).not.toBeNull();
  });

  it("duplicate active names map to a field error on 'name'", async () => {
    const duplicate = await expectError(createAccount(A, {
      ledgerId: ledgerA, clientRequestId: crypto.randomUUID(), name: "PARISH CASH BOX", type: "cash",
      openingDate: "2026-10-01", openingBalanceMinor: 0n,
    }));
    expect(duplicate).toMatchObject({ status: 409, field: "name" });
  });

  it("another user can neither list nor change these accounts", async () => {
    expect(await listAccounts(B, ledgerA)).toEqual([]);
    const accountId = (await listAccounts(A, ledgerA))[0]!.id;
    expect(await expectError(updateAccount(B, { id: accountId, version: 1, name: "Mine", type: "cash" })))
      .toMatchObject({ status: 404 });
    expect(await expectError(createAccount(B, {
      ledgerId: ledgerA, clientRequestId: crypto.randomUUID(), name: "Sneaky", type: "cash",
      openingDate: "2026-10-01", openingBalanceMinor: 0n,
    }))).toMatchObject({ status: 404 });
  });
});

describe("categories", () => {
  it("creates, counts usage, renames and archives", async () => {
    const { record } = await createCategory(A, { ledgerId: ledgerA, clientRequestId: crypto.randomUUID(), name: "Donations", kind: "income" });
    const cash = (await listAccounts(A, ledgerA)).find((a) => a.name === "Parish cash box")!;
    // Two entries use the category (created through the audited API as the owner of the ledger).
    for (const amount of [1000, 2000]) {
      await owner.query("begin");
      await owner.query("set local role clergy_app");
      await owner.query("select set_config('app.user_id', $1, true), set_config('app.session_version', '1', true)", [A.id]);
      await owner.query(
        "select api.create_transaction($1, $2, 'income', $3, $4, $5, (now() at time zone 'Asia/Colombo')::date - 1)",
        [ledgerA, crypto.randomUUID(), cash.id, record.id, amount]);
      await owner.query("commit");
    }

    const listed = (await listCategories(A, ledgerA)).find((c) => c.id === record.id)!;
    expect(listed.usageCount).toBe(2);
    const renamed = await renameCategory(A, { id: record.id, version: 1, name: "Gifts and donations" });
    expect(renamed).toMatchObject({ name: "Gifts and donations", version: 2 });
    const archived = await archiveCategory(A, { id: record.id, version: 2 });
    expect(archived.archivedAt).not.toBeNull();
    expect(await listCategories(B, ledgerA)).toEqual([]);
  });
});
