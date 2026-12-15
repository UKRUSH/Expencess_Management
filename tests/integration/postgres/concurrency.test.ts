/**
 * Part 3 (closing the open item): TRUE concurrency on a real multi-connection
 * PostgreSQL 18.7 server (same version as Neon), via embedded-postgres.
 *
 * Each race is made deterministic: connection A does its work and keeps its
 * transaction open; we start B and WAIT until pg_stat_activity shows B blocked
 * on a lock; only then does A commit or roll back.
 */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startEmbeddedPostgres } from "../../../scripts/db/embedded.mjs";

let url: string;
let stop: () => Promise<void>;
let owner: pg.Client;

const USER = crypto.randomUUID();
const LEDGER = crypto.randomUUID();
const CASH = crypto.randomUUID();
const BANK = crypto.randomUUID();
const INCOME = crypto.randomUUID();
const EMAIL = "race@example.test";
const PASSWORD = "race condition passphrase";

interface Created {
  record: { id: string; version: number };
  replayed: boolean;
}

async function client(): Promise<pg.Client & { pid: number }> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const pid = (await c.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0]!.pid;
  return Object.assign(c, { pid });
}

/** Begin a transaction acting as the application for USER (exactly like src/lib/db). */
async function beginAsApp(c: pg.Client, userId: string | null = USER, sessionVersion = 1) {
  await c.query("begin");
  await c.query("set local role clergy_app");
  await c.query("select set_config('app.user_id', $1, true), set_config('app.session_version', $2, true)",
    [userId ?? "", userId ? String(sessionVersion) : ""]);
}

async function api<T>(c: pg.Client, name: string, ...args: unknown[]): Promise<T> {
  const placeholders = args.map((_, i) => `$${i + 1}`).join(", ");
  return (await c.query<{ r: T }>(`select api.${name}(${placeholders}) as r`, args)).rows[0]!.r;
}

/** Resolves once `pid` is waiting on a lock (proves the race really overlaps). */
async function waitUntilBlocked(pid: number) {
  for (let i = 0; i < 200; i++) {
    const row = (await owner.query<{ wait: string | null }>(
      "select wait_event_type as wait from pg_stat_activity where pid = $1", [pid])).rows[0];
    if (row?.wait === "Lock") return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`connection ${pid} never blocked on a lock`);
}

const yesterday = () =>
  owner.query<{ d: string }>("select to_char((now() at time zone 'Asia/Colombo')::date - 1, 'YYYY-MM-DD') as d")
    .then((r) => r.rows[0]!.d);

async function count(sql: string, params: unknown[] = []) {
  return (await owner.query<{ n: number }>(sql, params)).rows[0]!.n;
}

beforeAll(async () => {
  ({ url, stop } = await startEmbeddedPostgres());
  owner = new pg.Client({ connectionString: url });
  await owner.connect();
  await owner.query("select private.provision_user($1, $2, 'Race Owner')", [USER, EMAIL]);
  await owner.query("insert into public.ledgers (id, name, kind) values ($1, 'Race Parish', 'parish')", [LEDGER]);
  await owner.query("select private.grant_ledger_role($1, $2, 'owner')", [LEDGER, USER]);
  await owner.query(
    `insert into public.accounts (id, ledger_id, name, type, opening_balance_minor, opening_date) values
       ($1, $3, 'Cash', 'cash', 100000, current_date - 60), ($2, $3, 'Bank', 'bank', 0, current_date - 60)`,
    [CASH, BANK, LEDGER]);
  await owner.query("insert into public.categories (id, ledger_id, name, kind) values ($1, $2, 'Donations', 'income')", [INCOME, LEDGER]);
}, 180_000);

afterAll(async () => {
  await owner?.end();
  await stop?.();
}, 60_000);

describe("idempotent creates under true concurrency (spec §10.2, §16)", () => {
  it("a racing identical request waits, then replays the original: one row, one audit", async () => {
    const [a, b] = [await client(), await client()];
    const requestId = crypto.randomUUID();
    const date = await yesterday();
    await beginAsApp(a);
    await beginAsApp(b);

    const first = await api<Created>(a, "create_transaction", LEDGER, requestId, "income", CASH, INCOME, 500000, date);
    const second = api<Created>(b, "create_transaction", LEDGER, requestId, "income", CASH, INCOME, 500000, date);
    await waitUntilBlocked(b.pid);
    await a.query("commit");
    const replay = await second;
    await b.query("commit");

    expect(first.replayed).toBe(false);
    expect(replay).toMatchObject({ replayed: true, record: { id: first.record.id } });
    expect(await count("select count(*)::int as n from public.transactions where client_request_id = $1", [requestId])).toBe(1);
    expect(await count("select count(*)::int as n from public.audit_logs where entity_id = $1", [first.record.id])).toBe(1);
    await a.end();
    await b.end();
  });

  it("if the first request rolls back, the waiting one creates the entry itself", async () => {
    const [a, b] = [await client(), await client()];
    const requestId = crypto.randomUUID();
    const date = await yesterday();
    await beginAsApp(a);
    await beginAsApp(b);

    await api<Created>(a, "create_transaction", LEDGER, requestId, "income", CASH, INCOME, 1000, date);
    const second = api<Created>(b, "create_transaction", LEDGER, requestId, "income", CASH, INCOME, 1000, date);
    await waitUntilBlocked(b.pid);
    await a.query("rollback");
    const created = await second;
    await b.query("commit");

    expect(created.replayed).toBe(false);
    expect(await count("select count(*)::int as n from public.transactions where client_request_id = $1", [requestId])).toBe(1);
    await a.end();
    await b.end();
  });

  it("a burst of 8 simultaneous identical requests creates exactly one entry", async () => {
    const requestId = crypto.randomUUID();
    const date = await yesterday();
    const clients = await Promise.all(Array.from({ length: 8 }, () => client()));
    const results = await Promise.all(
      clients.map(async (c) => {
        await beginAsApp(c);
        const result = await api<Created>(c, "create_transaction", LEDGER, requestId, "income", CASH, INCOME, 2500, date);
        await c.query("commit");
        return result;
      }),
    );
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect(new Set(results.map((r) => r.record.id)).size).toBe(1);
    expect(await count("select count(*)::int as n from public.transactions where client_request_id = $1", [requestId])).toBe(1);
    await Promise.all(clients.map((c) => c.end()));
  });

  it("a racing request with the same id but a different payload is rejected (CLC02)", async () => {
    const [a, b] = [await client(), await client()];
    const requestId = crypto.randomUUID();
    const date = await yesterday();
    await beginAsApp(a);
    await beginAsApp(b);

    await api(a, "create_transaction", LEDGER, requestId, "income", CASH, INCOME, 700, date);
    const conflicting = api(b, "create_transaction", LEDGER, requestId, "income", CASH, INCOME, 999, date)
      .then(() => null, (error: { code?: string }) => error.code);
    await waitUntilBlocked(b.pid);
    await a.query("commit");
    expect(await conflicting).toBe("CLC02");
    await b.query("rollback");
    expect(await count("select count(*)::int as n from public.transactions where client_request_id = $1", [requestId])).toBe(1);
    await a.end();
    await b.end();
  });
});

describe("optimistic concurrency and row locks", () => {
  it("two edits with the same expected version: the first wins, the second gets CLC01", async () => {
    const setup = await client();
    await beginAsApp(setup);
    const { record } = await api<Created>(setup, "create_transaction", LEDGER, crypto.randomUUID(), "income", CASH, INCOME, 100, await yesterday());
    await setup.query("commit");
    await setup.end();

    const [a, b] = [await client(), await client()];
    const date = await yesterday();
    await beginAsApp(a);
    await beginAsApp(b);
    await api(a, "update_transaction", record.id, 1, CASH, INCOME, 200, date);
    const stale = api(b, "update_transaction", record.id, 1, CASH, INCOME, 300, date)
      .then(() => null, (error: { code?: string }) => error.code);
    await waitUntilBlocked(b.pid);
    await a.query("commit");
    expect(await stale).toBe("CLC01");
    await b.query("rollback");

    const row = (await owner.query<{ amount_minor: string; version: number }>(
      "select amount_minor, version from public.transactions where id = $1", [record.id])).rows[0];
    expect(row).toEqual({ amount_minor: "200", version: 2 });
    await a.end();
    await b.end();
  });

  it("an entry can never be posted to an account that is being archived at the same moment", async () => {
    const version = (await owner.query<{ version: number }>("select version from public.accounts where id = $1", [BANK])).rows[0]!.version;
    const [a, b] = [await client(), await client()];
    await beginAsApp(a);
    await beginAsApp(b);

    await api(a, "archive_account", BANK, version, true);
    const posting = api(b, "create_transaction", LEDGER, crypto.randomUUID(), "income", BANK, INCOME, 100, await yesterday())
      .then(() => null, (error: { code?: string; column?: string }) => `${error.code}:${error.column}`);
    await waitUntilBlocked(b.pid);
    await a.query("commit");
    expect(await posting).toBe("CLV01:account_id");
    await b.query("rollback");
    await a.end();
    await b.end();
  });
});

describe("throttling under concurrency (spec §7 rate limiting)", () => {
  it("parallel wrong passwords are all counted (no lost updates) and lock the account", async () => {
    await owner.query("select private.set_password($1, $2)", [USER, PASSWORD]);
    const clients = await Promise.all(Array.from({ length: 6 }, () => client()));
    const results = await Promise.all(
      clients.map(async (c) => {
        await beginAsApp(c, null);
        const r = await api<unknown>(c, "authenticate", EMAIL, "wrong passphrase!!", "198.51.100.1");
        await c.query("commit");
        return r;
      }),
    );
    expect(results.every((r) => r === null)).toBe(true);

    const throttle = (await owner.query<{ failures: number; locked: boolean }>(
      `select failures, locked_until > now() as locked from private.auth_throttle
        where key = private.sha256_hex('login:email:' || $1)`, [EMAIL])).rows[0];
    expect(throttle).toEqual({ failures: 6, locked: true });

    const c = await client();
    await beginAsApp(c, null);
    const blocked = await api(c, "authenticate", EMAIL, PASSWORD, "198.51.100.2")
      .then(() => null, (error: { code?: string }) => error.code);
    expect(blocked).toBe("CLR01");
    await c.query("rollback");
    await c.end();
    await Promise.all(clients.map((x) => x.end()));
  });
});
