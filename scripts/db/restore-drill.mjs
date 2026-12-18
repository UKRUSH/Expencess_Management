/**
 * Restore drill (spec §14: "conduct restore drills in an isolated
 * environment"). Part 10.
 *
 *   BACKUP_PASSPHRASE='…' npm run db:restore-drill -- backups/clergy-ledger-….clbk
 *
 * Restores an encrypted backup into a THROWAWAY local PostgreSQL 18.7 (same
 * version as Neon), never into a real database, and proves the restore:
 *   1. the backup's migrations match this code's migrations;
 *   2. every table's row count and SHA-256 checksum equal the backup's;
 *   3. every account balance equals the balance recorded at backup time;
 *   4. row level security still works: each user sees exactly their ledgers.
 * Exits non-zero on any mismatch. The throwaway database is deleted after.
 *
 * Restoring for real (after an incident) is a separate, deliberate step; see
 * docs/runbooks/backup-restore.md.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { balanceFingerprint, BACKUP_FORMAT, BACKUP_VERSION, decrypt, tableJson } from "./backup.mjs";
import { startEmbeddedPostgres } from "./embedded.mjs";
import { migrationFiles } from "./pglite.mjs";

const sha256 = (text) => createHash("sha256").update(text).digest("hex");

/** Tables in an order that satisfies every foreign key (parents first). */
async function insertOrder(client, names) {
  const { rows } = await client.query(
    `select cn.nspname || '.' || cc.relname as child, pn.nspname || '.' || pc.relname as parent
       from pg_constraint k
       join pg_class cc on cc.oid = k.conrelid join pg_namespace cn on cn.oid = cc.relnamespace
       join pg_class pc on pc.oid = k.confrelid join pg_namespace pn on pn.oid = pc.relnamespace
      where k.contype = 'f'`);
  const wanted = new Set(names);
  const parents = new Map(names.map((n) => [n, new Set()]));
  for (const { child, parent } of rows) {
    if (wanted.has(child) && wanted.has(parent) && child !== parent) parents.get(child).add(parent);
  }
  const order = [];
  const done = new Set();
  while (order.length < names.length) {
    const ready = names.filter((n) => !done.has(n) && [...parents.get(n)].every((p) => done.has(p)));
    if (ready.length === 0) throw new Error("Circular foreign keys between: " + names.filter((n) => !done.has(n)).join(", "));
    for (const n of ready) {
      order.push(n);
      done.add(n);
    }
  }
  return order;
}

/**
 * Loads a decrypted backup into an EMPTY, migrated database (refuses one that
 * already holds data). Tables load in foreign-key order with every constraint
 * and trigger active, so this works for a non-superuser owner (e.g. Neon) and
 * re-checks the data on the way in.
 */
export async function loadBackup(client, documentText) {
  const doc = JSON.parse(documentText); // header and metadata only; table data goes to PostgreSQL as text
  if (doc.format !== BACKUP_FORMAT || doc.version !== BACKUP_VERSION) throw new Error("Unsupported backup format.");
  await client.query("set timezone to 'UTC'");
  for (const table of doc.tables) {
    const { rows: [{ n }] } = await client.query(`select count(*)::int as n from ${table.name}`);
    if (n > 0) throw new Error(`Refusing to restore: ${table.name} already has ${n} rows. Restore only into a new, empty database.`);
  }
  const order = await insertOrder(client, doc.tables.map((t) => t.name));
  await client.query("begin");
  try {
    for (const name of order) {
      await client.query(
        `insert into ${name} overriding system value
         select * from jsonb_populate_recordset(null::${name},
           (select t->'data' from jsonb_array_elements($1::jsonb->'tables') t where t->>'name' = $2))`,
        [documentText, name]);
    }
    await client.query(`select setval(pg_get_serial_sequence('public.audit_logs', 'id'), greatest(coalesce(max(id), 0), 1), max(id) is not null) from public.audit_logs`);
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  }
  return doc;
}

/** Proves the restored database equals the backup. Returns a list of findings (empty = identical). */
export async function verifyRestore(client, doc) {
  const problems = [];
  const local = migrationFiles().map((f) => f.split("_")[0]);
  const recorded = doc.migrations.map((m) => String(m.version));
  if (recorded.length > 0 && recorded.join(",") !== local.join(",")) {
    problems.push(`migrations differ: backup has ${recorded.length}, this code has ${local.length}`);
  }
  for (const table of doc.tables) {
    const { data, rows } = await tableJson(client, table.name);
    if (rows !== table.rows) problems.push(`${table.name}: ${rows} rows, backup had ${table.rows}`);
    else if (sha256(data) !== table.sha256) problems.push(`${table.name}: checksum differs`);
  }
  const balances = await balanceFingerprint(client);
  const expected = new Map(doc.balances.map((b) => [b.account_id, b.balance_minor]));
  if (balances.length !== expected.size) problems.push(`accounts: ${balances.length}, backup had ${expected.size}`);
  for (const b of balances) {
    if (expected.get(b.account_id) !== b.balance_minor) problems.push(`balance of account ${b.account_id}: ${b.balance_minor}, backup had ${expected.get(b.account_id)}`);
  }
  // Row level security still isolates users after the restore.
  const users = (await client.query(
    `select u.id, u.session_version, count(m.ledger_id)::int as ledgers
       from public.app_users u left join public.ledger_members m on m.user_id = u.id
      where u.disabled_at is null group by u.id, u.session_version`)).rows;
  for (const user of users) {
    await client.query("begin");
    await client.query("set local role clergy_app");
    await client.query("select set_config('app.user_id', $1, true), set_config('app.session_version', $2, true)", [user.id, String(user.session_version)]);
    const { rows: [{ n }] } = await client.query("select count(*)::int as n from public.ledgers");
    await client.query("rollback");
    if (n !== user.ledgers) problems.push(`user ${user.id} sees ${n} ledgers, should see ${user.ledgers}`);
  }
  return { problems, tables: doc.tables.length, rows: doc.tables.reduce((s, t) => s + t.rows, 0), users: users.length, accounts: balances.length };
}

// -----------------------------------------------------------------------------
// CLI
// -----------------------------------------------------------------------------
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const file = process.argv[2];
  if (!file) {
    console.error("Usage: BACKUP_PASSPHRASE=… npm run db:restore-drill -- <backup-file>");
    process.exit(2);
  }
  const text = decrypt(readFileSync(file), process.env.BACKUP_PASSPHRASE ?? "");
  const started = Date.now();
  const database = await startEmbeddedPostgres();
  const client = new pg.Client({ connectionString: database.url });
  await client.connect();
  let exitCode = 0;
  try {
    const doc = await loadBackup(client, text);
    const result = await verifyRestore(client, doc);
    console.log(`Restored snapshot of ${doc.snapshotAt} into a throwaway PostgreSQL 18.7`);
    console.log(`  ${result.tables} tables, ${result.rows} rows, ${result.accounts} accounts, ${result.users} users checked`);
    if (result.problems.length) {
      exitCode = 1;
      console.error("RESTORE DRILL FAILED:");
      for (const p of result.problems) console.error("  - " + p);
    } else {
      console.log(`  PASS: every table checksum, every account balance and row level security match (${((Date.now() - started) / 1000).toFixed(1)} s)`);
    }
  } finally {
    await client.end();
    await database.stop();
  }
  process.exit(exitCode);
}
