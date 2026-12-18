/**
 * Part 10: encrypted backup and restore drill on real PostgreSQL 18.7.
 * Backs up one server (migrations + seed + extra records) and restores into
 * a second, fresh server; the restore must be byte-identical per table, with
 * identical balances and working row level security.
 */
import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createBackupDocument, decrypt, encrypt } from "../../../scripts/db/backup.mjs";
import { startEmbeddedPostgres } from "../../../scripts/db/embedded.mjs";
import { loadBackup, verifyRestore } from "../../../scripts/db/restore-drill.mjs";

let source: { url: string; stop: () => Promise<void> };
let target: { url: string; stop: () => Promise<void> };
let a: pg.Client;
let b: pg.Client;

beforeAll(async () => {
  [source, target] = await Promise.all([startEmbeddedPostgres(), startEmbeddedPostgres()]);
  a = new pg.Client({ connectionString: source.url });
  b = new pg.Client({ connectionString: target.url });
  await Promise.all([a.connect(), b.connect()]);
  await a.query(readFileSync("db/seed.sql", "utf8"));
  // Values that are easy to get wrong: the largest amount, unicode, quotes, a negative opening balance.
  const owner = (await a.query<{ id: string }>("select id from public.app_users limit 1")).rows[0]!.id;
  await a.query(
    `insert into public.accounts (ledger_id, name, type, opening_balance_minor, opening_date)
     values ('10000000-0000-4000-8000-000000000002', 'සිංහල "quoted" fund', 'other', -99999999999999, '2026-10-01')`);
  await a.query("select private.set_password($1, 'a backup test passphrase')", [owner]);
}, 240_000);

afterAll(async () => {
  await Promise.all([a?.end(), b?.end()]);
  await Promise.all([source?.stop(), target?.stop()]);
}, 60_000);

describe("encrypted backup and restore drill", () => {
  it("round-trips exactly: checksums, balances and row level security", async () => {
    const { text, tables } = await createBackupDocument(a);
    expect(tables.find((t) => t.name === "public.transactions")!.rows).toBeGreaterThan(10);
    expect(tables.map((t) => t.name)).not.toContain("private.rate_limits");

    const file = encrypt(text, "correct horse battery staple");
    expect(file.toString("latin1")).not.toContain("Sunday"); // encrypted, not just compressed
    const restoredText = decrypt(file, "correct horse battery staple");
    expect(restoredText).toBe(text);

    const doc = await loadBackup(b, restoredText);
    const result = await verifyRestore(b, doc);
    expect(result.problems).toEqual([]);
    expect(result.users).toBeGreaterThan(0);
    // Exact extreme values survived (bigint never passed through a JS number).
    const { rows } = await b.query<{ m: string; name: string }>(
      "select opening_balance_minor::text as m, name from public.accounts where opening_balance_minor < 0");
    expect(rows).toEqual([{ m: "-99999999999999", name: 'සිංහල "quoted" fund' }]);
    // Restored passwords still verify (hashes restored, pgcrypto in place).
    const ok = await b.query<{ ok: boolean }>(
      "select (p.password_hash = extensions.crypt('a backup test passphrase', p.password_hash)) as ok from private.user_passwords p limit 1");
    expect(ok.rows[0]!.ok).toBe(true);
  }, 120_000);

  it("refuses a wrong passphrase or a tampered file", async () => {
    const file = encrypt('{"format":"x"}', "correct horse battery staple");
    expect(() => decrypt(file, "wrong passphrase!!")).toThrow(/Wrong passphrase/);
    const tampered = Buffer.from(file);
    const last = tampered.length - 1;
    tampered.writeUInt8(tampered.readUInt8(last) ^ 1, last);
    expect(() => decrypt(tampered, "correct horse battery staple")).toThrow(/Wrong passphrase|damaged/);
    expect(() => encrypt("x", "short")).toThrow(/at least 12/);
  });

  it("refuses to restore over existing data", async () => {
    const { text } = await createBackupDocument(a);
    await expect(loadBackup(b, text)).rejects.toThrow(/Refusing to restore/);
  });

  it("detects a restore that differs from the backup", async () => {
    const { text } = await createBackupDocument(a);
    const doc = JSON.parse(text);
    await b.query("update public.transactions set amount_minor = amount_minor + 1 where id = (select id from public.transactions limit 1)");
    const result = await verifyRestore(b, doc);
    expect(result.problems.some((p) => p.includes("public.transactions"))).toBe(true);
    expect(result.problems.some((p) => p.startsWith("balance of account"))).toBe(true);
  }, 120_000);
});
