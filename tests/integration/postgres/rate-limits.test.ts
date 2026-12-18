/**
 * Part 10: per-user rate limits (api.consume_rate_limit) on real PostgreSQL
 * 18.7 through the app login: counts per user and bucket, refuses with CLR01
 * (429) and a wait time, resets after the window, validates its inputs.
 */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startEmbeddedPostgres } from "../../../scripts/db/embedded.mjs";
import { type CurrentUser, identityOf } from "@/lib/auth/identity";
import { closePool } from "@/lib/db/client";
import { classifyDbError } from "@/lib/db/errors";
import { callApi, withDb } from "@/lib/db/transaction";

let stop: () => Promise<void>;
let owner: pg.Client;
const A: CurrentUser = { id: crypto.randomUUID(), email: "a@example.test", displayName: "A", sessionVersion: 1 };
const B: CurrentUser = { id: crypto.randomUUID(), email: "b@example.test", displayName: "B", sessionVersion: 1 };

const consume = (user: CurrentUser, bucket: string, limit: number, seconds: number) =>
  withDb(identityOf(user), (db) => callApi(db, "consume_rate_limit", bucket, limit, seconds));

async function failure(promise: Promise<unknown>) {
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
  const password = crypto.randomUUID();
  await owner.query(`create role clergy_app_login login password '${password}'`);
  await owner.query("grant clergy_app to clergy_app_login with inherit true, set true");
  const url = new URL(started.url);
  url.username = "clergy_app_login";
  url.password = password;
  process.env.DATABASE_URL = url.toString();
  for (const u of [A, B]) await owner.query("select private.provision_user($1, $2, $3)", [u.id, u.email, u.displayName]);
}, 180_000);

afterAll(async () => {
  await closePool();
  await owner?.end();
  await stop?.();
}, 60_000);

describe("per-user rate limits", () => {
  it("allows up to the limit, then refuses with 429 and a wait time; refused calls aren't counted", async () => {
    for (let i = 0; i < 3; i++) await consume(A, "report", 3, 60);
    const refused = await failure(consume(A, "report", 3, 60));
    expect(refused).toMatchObject({ kind: "rate_limited", status: 429, message: "Too many requests. Please wait a moment and try again." });
    expect(refused.retryAfterSeconds).toBeGreaterThan(0);
    expect(refused.retryAfterSeconds).toBeLessThanOrEqual(60);
    const { rows } = await owner.query<{ hits: number }>("select hits from private.rate_limits");
    expect(rows.map((r) => r.hits)).toEqual([3]);
  });

  it("counts per user and per bucket, and stores no identifying key", async () => {
    await consume(B, "report", 3, 60); // B is unaffected by A's limit
    await consume(A, "export", 3, 60); // another bucket for A
    const keys = (await owner.query<{ key: string }>("select key from private.rate_limits")).rows.map((r) => r.key);
    expect(keys).toHaveLength(3);
    for (const key of keys) {
      expect(key).toMatch(/^[0-9a-f]{64}$/);
      expect(key).not.toContain(A.id.replace(/-/g, ""));
    }
  });

  it("starts a new window once the old one has passed", async () => {
    for (let i = 0; i < 2; i++) await consume(A, "summary", 2, 1);
    expect((await failure(consume(A, "summary", 2, 1))).status).toBe(429);
    await new Promise((r) => setTimeout(r, 1100));
    await consume(A, "summary", 2, 1);
  });

  it("rejects bad buckets and limits, and needs a signed-in user", async () => {
    expect(await failure(consume(A, "Bad Bucket!", 3, 60))).toMatchObject({ kind: "validation", field: "bucket" });
    expect(await failure(consume(A, "report", 0, 60))).toMatchObject({ field: "limit" });
    expect(await failure(consume(A, "report", 3, 100000))).toMatchObject({ field: "limit" });
    const stranger: CurrentUser = { id: crypto.randomUUID(), email: "x@example.test", displayName: "X", sessionVersion: 1 };
    expect((await failure(consume(stranger, "report", 3, 60))).status).toBe(401);
  });
});
