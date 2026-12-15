/**
 * Minimal .env.local editor: set a KEY=value line without printing secrets.
 * Writes with mode 0600 where the platform supports it.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./pglite.mjs";

export const ENV_FILE = join(ROOT, ".env.local");

export function readEnvValue(key) {
  if (!existsSync(ENV_FILE)) return undefined;
  const line = readFileSync(ENV_FILE, "utf8").split(/\r?\n/).find((l) => l.startsWith(`${key}=`));
  return line?.slice(key.length + 1) || undefined;
}

export function setEnvValue(key, value) {
  const lines = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, "utf8").split(/\r?\n/) : [];
  const index = lines.findIndex((l) => l.startsWith(`${key}=`));
  if (index >= 0) lines[index] = `${key}=${value}`;
  else {
    if (lines.length && lines.at(-1) === "") lines.pop();
    lines.push(`${key}=${value}`, "");
  }
  writeFileSync(ENV_FILE, lines.join("\n"), { mode: 0o600 });
}
