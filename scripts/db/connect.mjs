/**
 * Owner connection to Neon for migrations and verification scripts.
 * Reads DATABASE_OWNER_URL from the environment or .env.local (git-ignored).
 * The owner role bypasses RLS: never use it from the application.
 */
import { existsSync, readFileSync } from "node:fs";
import net from "node:net";
import { join } from "node:path";
import pg from "pg";
import { ROOT } from "./pglite.mjs";

// Node tries each resolved address for only 250 ms by default. From
// high-latency networks (e.g. Sri Lanka -> us-east-2) every attempt times out.
net.setDefaultAutoSelectFamilyAttemptTimeout(5000);

function readEnvFile() {
  const file = join(ROOT, ".env.local");
  if (!existsSync(file)) return {};
  const values = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (match && match[1]) values[match[1]] = match[2]?.replace(/^["']|["']$/g, "") ?? "";
  }
  return values;
}

export function ownerUrl() {
  const url = process.env.DATABASE_OWNER_URL ?? readEnvFile().DATABASE_OWNER_URL;
  if (!url) {
    throw new Error("DATABASE_OWNER_URL is not set (environment or .env.local).");
  }
  return url;
}

/** Host only, safe to print (never the credentials). */
export function describeTarget(url) {
  const { hostname, pathname } = new URL(url);
  return `${hostname}${pathname}`;
}

export async function connectOwner() {
  const url = new URL(ownerUrl());
  // TLS with full certificate verification; drop libpq-only params pg warns about.
  url.searchParams.delete("sslmode");
  url.searchParams.delete("channel_binding");
  const client = new pg.Client({
    connectionString: url.toString(),
    ssl: { rejectUnauthorized: true },
    enableChannelBinding: true,
    application_name: "clergy-ledger-scripts",
  });
  await client.connect();
  return client;
}
