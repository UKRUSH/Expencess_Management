import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { pathToFileURL } from "node:url";
import { E2E_PORT } from "../../playwright.config";
import { OWNER_EMAIL, OWNER_PASSWORD } from "./helpers";

/**
 * Starts a throwaway real PostgreSQL 18.7 (migrations + synthetic seed), the
 * app's least-privilege login role, and `next start` on the production build.
 * Connection details reach the tests through process.env. Returns teardown.
 */
export default async function globalSetup() {
  // Dynamic import: Playwright loads this file as CommonJS; the script is an ES module.
  const { startEmbeddedPostgres } = (await import(pathToFileURL("scripts/db/embedded.mjs").href)) as typeof import("../../scripts/db/embedded.mjs");
  const database = await startEmbeddedPostgres();
  const owner = new pg.Client({ connectionString: database.url });
  await owner.connect();
  await owner.query(readFileSync("db/seed.sql", "utf8"));
  await owner.query("select private.set_password(id, $1) from public.app_users where email = $2", [OWNER_PASSWORD, OWNER_EMAIL]);
  const appPassword = randomBytes(18).toString("hex");
  await owner.query(`create role clergy_app_login login password '${appPassword}'`);
  await owner.query("grant clergy_app to clergy_app_login with inherit true, set true");
  await owner.end();

  const appUrl = new URL(database.url);
  appUrl.username = "clergy_app_login";
  appUrl.password = appPassword;
  const baseURL = `http://localhost:${E2E_PORT}`;

  const server: ChildProcess = spawn("npx", ["next", "start", "-p", String(E2E_PORT)], {
    shell: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      NODE_ENV: "production",
      DATABASE_URL: appUrl.toString(),
      AUTH_SECRET: randomBytes(32).toString("base64"),
      AUTH_TRUST_HOST: "true",
      NEXT_PUBLIC_APP_URL: baseURL,
      DB_POOL_MAX: "4",
    },
  });
  let log = "";
  server.stdout?.on("data", (chunk) => (log += chunk));
  server.stderr?.on("data", (chunk) => (log += chunk));

  for (let i = 0; ; i++) {
    try {
      if ((await fetch(`${baseURL}/login`)).ok) break;
    } catch {
      // not up yet
    }
    if (i > 120) throw new Error(`next start did not come up. Did you run "npm run build"?\n${log}`);
    await new Promise((r) => setTimeout(r, 500));
  }

  process.env.E2E_DB_URL = database.url;
  process.env.E2E_BASE_URL = baseURL;

  return async () => {
    if (server.pid) {
      if (process.platform === "win32") spawn("taskkill", ["/F", "/T", "/PID", String(server.pid)], { shell: true });
      else server.kill("SIGTERM");
    }
    await new Promise((r) => setTimeout(r, 1500));
    await database.stop();
    if (/⨯|Error:/.test(log)) console.warn("Server log contained errors:\n" + log.split("\n").filter((l) => /⨯|Error:/.test(l)).join("\n"));
  };
}
