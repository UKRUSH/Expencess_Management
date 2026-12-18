/**
 * Encrypted logical backup of the database (spec §14). Part 10.
 *
 *   BACKUP_PASSPHRASE='…' npm run db:backup -- [output-file]
 *
 * - One consistent snapshot: a REPEATABLE READ, READ ONLY transaction as the
 *   owner reads every application table (public.* and private.*, except the
 *   short-lived throttle/rate-limit counters), ordered deterministically.
 * - Values travel as PostgreSQL's own JSON text (json_agg), never parsed into
 *   JavaScript numbers, so money (bigint) is exact.
 * - The file also records the applied migrations, per-table row counts and
 *   SHA-256 checksums, and every account balance at backup time, so a restore
 *   can be PROVEN identical (scripts/db/restore-drill.mjs).
 * - The whole document is gzip-compressed and encrypted with AES-256-GCM using
 *   a key derived from BACKUP_PASSPHRASE (scrypt). Without the passphrase the
 *   file is useless; keep the passphrase in a password manager, apart from
 *   the backups. The file contains password HASHES and all financial records:
 *   store it privately (never in git; backups/ is git-ignored).
 *
 * This complements, not replaces, Neon's own point-in-time restore
 * (docs/runbooks/backup-restore.md).
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";

export const BACKUP_FORMAT = "clergy-ledger-backup";
export const BACKUP_VERSION = 1;
const MAGIC = Buffer.from("CLBK1");
/** Ephemeral counters: not worth restoring (and restoring them could lock people out). */
const SKIP = new Set(["private.auth_throttle", "private.rate_limits", "private.schema_migrations"]);

const sha256 = (text) => createHash("sha256").update(text).digest("hex");

function keyFrom(passphrase, salt) {
  if (!passphrase || passphrase.length < 12) throw new Error("BACKUP_PASSPHRASE must be at least 12 characters.");
  return scryptSync(passphrase, salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
}

export function encrypt(plain, passphrase) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(passphrase, salt), iv);
  const body = Buffer.concat([cipher.update(gzipSync(Buffer.from(plain, "utf8"))), cipher.final()]);
  return Buffer.concat([MAGIC, salt, iv, cipher.getAuthTag(), body]);
}

export function decrypt(file, passphrase) {
  if (!file.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("Not a Clergy Ledger backup file.");
  let offset = MAGIC.length;
  const salt = file.subarray(offset, (offset += 16));
  const iv = file.subarray(offset, (offset += 12));
  const tag = file.subarray(offset, (offset += 16));
  const decipher = createDecipheriv("aes-256-gcm", keyFrom(passphrase, salt), iv);
  decipher.setAuthTag(tag);
  try {
    return gunzipSync(Buffer.concat([decipher.update(file.subarray(offset)), decipher.final()])).toString("utf8");
  } catch {
    throw new Error("Wrong passphrase, or the file is damaged.");
  }
}

/** Application tables in a stable order. */
export async function listTables(client) {
  const { rows } = await client.query(
    `select n.nspname || '.' || c.relname as name
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind = 'r' and n.nspname in ('public', 'private')
      order by n.nspname desc, c.relname`);
  return rows.map((r) => r.name).filter((name) => !SKIP.has(name));
}

/** Deterministic JSON text of one table: rows ordered byte-wise (collation "C"), the same on every server. */
export async function tableJson(client, table) {
  const { rows } = await client.query(`select coalesce(json_agg(t order by t::text collate "C"), '[]')::text as data, count(*)::int as n from ${table} t`);
  return { data: rows[0].data, rows: rows[0].n };
}

/** Every account's balance, as integer strings (independent of RLS: owner connection). */
export async function balanceFingerprint(client) {
  const { rows } = await client.query(
    `select a.ledger_id, a.id as account_id, private.account_balance_minor(a.id)::text as balance_minor
       from public.accounts a order by a.ledger_id, a.id`);
  return rows;
}

/** Builds the backup document (plain JSON text) inside one consistent snapshot. */
export async function createBackupDocument(client) {
  // Timestamps render in UTC so checksums match on any server.
  await client.query("set timezone to 'UTC'");
  await client.query("begin isolation level repeatable read read only");
  try {
    // Databases built by scripts/db/migrate.mjs record their migrations; throwaway test servers may not.
    const { rows: [{ tracked }] } = await client.query("select to_regclass('private.schema_migrations') is not null as tracked");
    const migrations = tracked
      ? (await client.query("select version, name, checksum from private.schema_migrations order by version")).rows
      : [];
    const tables = [];
    for (const name of await listTables(client)) {
      const { data, rows } = await tableJson(client, name);
      tables.push({ name, rows, sha256: sha256(data), data });
    }
    const balances = await balanceFingerprint(client);
    const { rows: [{ now }] } = await client.query("select now()::text as now");
    await client.query("commit");
    // Assemble by hand so table data stays PostgreSQL's exact JSON text.
    const header = JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, snapshotAt: now, migrations, balances });
    const body = tables.map((t) => `{"name":${JSON.stringify(t.name)},"rows":${t.rows},"sha256":"${t.sha256}","data":${t.data}}`).join(",");
    return { text: `${header.slice(0, -1)},"tables":[${body}]}`, tables: tables.map((t) => ({ name: t.name, rows: t.rows, sha256: t.sha256 })), balances, snapshotAt: now };
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  }
}

// -----------------------------------------------------------------------------
// CLI
// -----------------------------------------------------------------------------
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { connectOwner, describeTarget, ownerUrl } = await import("./connect.mjs");
  const passphrase = process.env.BACKUP_PASSPHRASE ?? "";
  keyFrom(passphrase, randomBytes(16)); // fail fast on a missing/short passphrase
  const client = await connectOwner();
  try {
    const { text, tables, snapshotAt } = await createBackupDocument(client);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const out = resolve(process.argv[2] ?? `backups/clergy-ledger-${stamp}.clbk`);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, encrypt(text, passphrase), { mode: 0o600 });
    console.log(`Backup of ${describeTarget(ownerUrl())} at ${snapshotAt}`);
    for (const t of tables) console.log(`  ${t.name.padEnd(32)} ${String(t.rows).padStart(7)} rows  ${t.sha256.slice(0, 12)}`);
    console.log(`\nWrote ${out} (encrypted). Verify it with: npm run db:restore-drill -- "${out}"`);
  } finally {
    await client.end();
  }
}
