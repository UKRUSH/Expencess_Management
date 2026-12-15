/**
 * Creates (or rotates) the application's database login and writes
 * DATABASE_URL to .env.local. The password is never printed.
 *
 *   npm run db:app-login              create clergy_app_login if missing
 *   npm run db:app-login -- --rotate  set a new password
 *
 * The login is a member of clergy_app (no BYPASSRLS, read-only tables, api.*
 * functions), so the application can never bypass row level security.
 * Production: run with the production DATABASE_OWNER_URL, then copy the
 * resulting DATABASE_URL into the hosting provider's secret settings.
 */
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
import { connectOwner, describeTarget, ownerUrl } from "./connect.mjs";
import { setEnvValue } from "./env-file.mjs";

const LOGIN = "clergy_app_login";

async function main() {
  const rotate = process.argv.includes("--rotate");
  console.log(`Target: ${describeTarget(ownerUrl())}`);
  const client = await connectOwner();
  try {
    const exists = (await client.query("select 1 from pg_roles where rolname = $1", [LOGIN])).rowCount > 0;
    if (exists && !rotate) {
      console.log(`${LOGIN} already exists. Use --rotate to set a new password and rewrite DATABASE_URL.`);
      return;
    }
    // 256-bit random password, URL-safe.
    const password = randomBytes(32).toString("base64url");
    await client.query("begin");
    if (exists) {
      await client.query(`alter role ${LOGIN} with login password '${password}'`);
    } else {
      await client.query(`create role ${LOGIN} with login nobypassrls password '${password}'`);
      // INHERIT: gets clergy_app's privileges; SET: may `set role clergy_app` per transaction.
      await client.query(`grant clergy_app to ${LOGIN} with inherit true, set true`);
    }
    await client.query("commit");

    const url = new URL(ownerUrl());
    url.username = LOGIN;
    url.password = password;
    setEnvValue("DATABASE_URL", url.toString());
    console.log(`${exists ? "Rotated" : "Created"} ${LOGIN}; DATABASE_URL written to .env.local (password not shown).`);
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(`Error: ${error.message}`);
    process.exitCode = 1;
  });
}
