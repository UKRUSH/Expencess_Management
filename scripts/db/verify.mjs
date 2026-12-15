/**
 * Verifies the deployed security model on the real database (Neon):
 *   npm run db:verify
 *
 * Runs everything inside ONE transaction that is always ROLLED BACK, so it
 * leaves no data behind (identity sequences may advance; that is harmless).
 * It provisions two throwaway users and ledgers, then acts through the real
 * application role `clergy_app` with RLS active.
 */
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { connectOwner, describeTarget, ownerUrl } from "./connect.mjs";

const results = [];

async function check(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (error) {
    results.push({ name, ok: false, detail: error.message });
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/** Run `sql` expecting failure with `code`; keeps the transaction usable. */
async function expectError(client, code, sql, params = []) {
  await client.query("savepoint expected");
  try {
    await client.query(sql, params);
  } catch (error) {
    await client.query("rollback to savepoint expected");
    assert(error.code === code, `expected ${code}, got ${error.code}: ${error.message}`);
    return error;
  }
  throw new Error(`expected ${code}, but the statement succeeded`);
}

async function main() {
  console.log(`Target: ${describeTarget(ownerUrl())}`);
  const client = await connectOwner();
  const owner = (await client.query("select current_user as u")).rows[0].u;

  // Exactly what src/lib/db/transaction.ts does per request.
  const asApp = async (userId, sessionVersion = 1) => {
    await client.query("set local role clergy_app");
    await client.query("select set_config('app.user_id', $1, true), set_config('app.session_version', $2, true)",
      [userId ?? "", userId ? String(sessionVersion) : ""]);
  };
  const asOwner = async () => {
    await client.query("reset role");
    await client.query("select set_config('app.user_id', '', true), set_config('app.session_version', '', true)");
  };
  const count = async (sql, params = []) => (await client.query(sql, params)).rows[0].n;

  const userA = randomUUID();
  const userB = randomUUID();

  await client.query("begin");
  try {
    await check("server is PostgreSQL 18", async () => {
      const v = (await client.query("show server_version_num")).rows[0].server_version_num;
      assert(Number(v) >= 180000 && Number(v) < 190000, `server_version_num ${v}`);
    });

    await check("clergy_app exists without BYPASSRLS, superuser or login", async () => {
      const r = (await client.query(
        "select rolbypassrls, rolsuper, rolcanlogin from pg_roles where rolname = 'clergy_app'",
      )).rows[0];
      assert(r && !r.rolbypassrls && !r.rolsuper && !r.rolcanlogin, JSON.stringify(r));
    });

    await check("every public table has RLS enabled and is owned by the migration owner", async () => {
      const bad = await count(`
        select count(*)::int as n from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        join pg_roles r on r.oid = c.relowner
        where n.nspname = 'public' and c.relkind = 'r'
          and (not c.relrowsecurity or r.rolname = 'clergy_app')`);
      assert(bad === 0, `${bad} table(s) without RLS or owned by clergy_app`);
    });

    // Temporary ability to switch into the app role (rolled back at the end).
    await client.query(`grant clergy_app to ${owner} with set true, inherit false`);

    // Provision throwaway users and ledgers as the owner.
    await client.query("select private.provision_user($1, $2, 'Verify A')", [userA, `verify-a-${userA.slice(0, 8)}@example.test`]);
    await client.query("select private.provision_user($1, $2, 'Verify B')", [userB, `verify-b-${userB.slice(0, 8)}@example.test`]);
    const ledgerA = (await client.query("select private.create_ledger('Verify A', 'parish') as id")).rows[0].id;
    const ledgerB = (await client.query("select private.create_ledger('Verify B', 'personal') as id")).rows[0].id;
    await client.query("select private.grant_ledger_role($1, $2, 'owner')", [ledgerA, userA]);
    await client.query("select private.grant_ledger_role($1, $2, 'owner')", [ledgerB, userB]);
    const yesterday = (await client.query(
      "select to_char((now() at time zone 'Asia/Colombo')::date - 1, 'YYYY-MM-DD') as d",
    )).rows[0].d;
    const opening = (await client.query(
      "select to_char((now() at time zone 'Asia/Colombo')::date - 30, 'YYYY-MM-DD') as d",
    )).rows[0].d;

    let cashA, donationsA, txA, requestId;
    await check("owner A creates an account, a category and an entry through api.*", async () => {
      await asApp(userA);
      cashA = (await client.query("select api.create_account($1, $2, 'Cash', 'cash', 1000000, $3) as r",
        [ledgerA, randomUUID(), opening])).rows[0].r.record.id;
      donationsA = (await client.query("select api.create_category($1, $2, 'Donations', 'income') as r",
        [ledgerA, randomUUID()])).rows[0].r.record.id;
      requestId = randomUUID();
      const r = (await client.query(
        "select api.create_transaction($1, $2, 'income', $3, $4, 2000000, $5, 'Verify donation') as r",
        [ledgerA, requestId, cashA, donationsA, yesterday])).rows[0].r;
      assert(r.replayed === false && r.record.status === "posted", JSON.stringify(r));
      txA = r.record.id;
    });

    await check("an identical retry is replayed, not duplicated", async () => {
      const r = (await client.query(
        "select api.create_transaction($1, $2, 'income', $3, $4, 2000000, $5, 'Verify donation') as r",
        [ledgerA, requestId, cashA, donationsA, yesterday])).rows[0].r;
      assert(r.replayed === true && r.record.id === txA, JSON.stringify(r));
      assert((await count("select count(*)::int as n from public.transactions where ledger_id = $1", [ledgerA])) === 1, "duplicate row");
    });

    await check("stale edits are rejected; voids are audited", async () => {
      await client.query("select api.update_transaction($1, 1, $2, $3, 2100000, $4, 'Verify donation') as r",
        [txA, cashA, donationsA, yesterday]);
      await expectError(client, "CLC01",
        "select api.update_transaction($1, 1, $2, $3, 2200000, $4)", [txA, cashA, donationsA, yesterday]);
      await client.query("select api.void_transaction($1, 2, 'Verification run')", [txA]);
      const actions = (await client.query(
        "select array_agg(action order by id) as a from public.audit_logs where entity_id = $1", [txA])).rows[0].a;
      assert(JSON.stringify(actions) === JSON.stringify(["create", "update", "void"]), JSON.stringify(actions));
    });

    await check("future dates are rejected (Asia/Colombo 'today' on a UTC server)", async () => {
      const tomorrow = (await client.query(
        "select to_char((now() at time zone 'Asia/Colombo')::date + 1, 'YYYY-MM-DD') as d")).rows[0].d;
      await expectError(client, "CLV01",
        "select api.create_transaction($1, $2, 'income', $3, $4, 100, $5)",
        [ledgerA, randomUUID(), cashA, donationsA, tomorrow]);
    });

    await check("the app role cannot write tables directly or call provisioning", async () => {
      await expectError(client, "42501", "update public.transactions set amount_minor = 1");
      await expectError(client, "42501", "insert into public.ledger_members (ledger_id, user_id) values ($1, $2)", [ledgerB, userA]);
      await expectError(client, "42501", "select * from public.idempotency_requests");
      await expectError(client, "42501", "select private.grant_ledger_role($1, $2, 'owner')", [ledgerB, userA]);
    });

    await check("owner B sees nothing of ledger A and cannot touch it", async () => {
      await asApp(userB);
      assert((await count("select count(*)::int as n from public.ledgers where id = $1", [ledgerA])) === 0, "ledger visible");
      assert((await count("select count(*)::int as n from public.transactions where ledger_id = $1", [ledgerA])) === 0, "entries visible");
      assert((await count("select count(*)::int as n from public.audit_logs where ledger_id = $1", [ledgerA])) === 0, "audit visible");
      await expectError(client, "CLA04", "select api.create_category($1, $2, 'Hijack', 'income')", [ledgerA, randomUUID()]);
    });

    await check("no signed-in user sees nothing and cannot write", async () => {
      await asApp(null);
      assert((await count("select count(*)::int as n from public.ledgers")) === 0, "ledgers visible");
      await expectError(client, "CLA01", "select api.create_category($1, $2, 'X', 'income')", [ledgerA, randomUUID()]);
    });

    await check("invite -> set password -> sign in (bcrypt in the database)", async () => {
      await asOwner();
      const email = `verify-c-${randomUUID().slice(0, 8)}@example.test`;
      const invite = (await client.query("select private.invite_user($1, 'Verify C') as r", [email])).rows[0].r;
      await asApp(null);
      const set = (await client.query("select api.complete_password_token($1, 'invite', 'verify passphrase 123') as r",
        [invite.invite_token])).rows[0].r;
      assert(set.session_version === 2, JSON.stringify(set));
      const ok = (await client.query("select api.authenticate($1, 'verify passphrase 123', 'verify') as r", [email])).rows[0].r;
      assert(ok && ok.user_id === invite.user_id, "valid credentials rejected");
      const bad = (await client.query("select api.authenticate($1, 'wrong passphrase!!', 'verify') as r", [email])).rows[0].r;
      assert(bad === null, "wrong password accepted");
      await expectError(client, "42501", "select * from private.user_passwords");
    });

    await check("a stale session version sees nothing", async () => {
      await asApp(userA, 2);
      assert((await count("select count(*)::int as n from public.ledgers")) === 0, "stale session reads data");
    });

    await check("a disabled user loses access immediately", async () => {
      await asOwner();
      await client.query("select private.set_user_disabled($1, true)", [userA]);
      const version = (await client.query("select session_version as v from public.app_users where id = $1", [userA])).rows[0].v;
      await asApp(userA, version);
      assert((await count("select count(*)::int as n from public.ledgers")) === 0, "ledgers visible");
    });

    await check("the app login (if created) cannot bypass RLS", async () => {
      await asOwner();
      const login = (await client.query(
        `select r.rolbypassrls, r.rolsuper,
                exists (select 1 from pg_auth_members m join pg_roles g on g.oid = m.roleid
                        where m.member = r.oid and g.rolname = 'clergy_app') as member
           from pg_roles r where r.rolname = 'clergy_app_login'`)).rows[0];
      if (!login) return; // not created yet: npm run db:app-login
      assert(!login.rolbypassrls && !login.rolsuper && login.member, JSON.stringify(login));
    });
  } finally {
    await client.query("rollback");
    await client.end();
  }

  for (const r of results) {
    console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.ok ? "" : `\n        ${r.detail}`}`);
  }
  const failed = results.filter((r) => !r.ok).length;
  console.log(failed === 0 ? `All ${results.length} checks passed (rolled back, nothing kept).` : `${failed} check(s) FAILED.`);
  if (failed > 0) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(`Error: ${error.message}`);
    process.exitCode = 1;
  });
}
