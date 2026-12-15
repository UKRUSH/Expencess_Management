/**
 * Part 4: credentials, invites, password reset, throttling and session
 * versions (spec §7, §14). Everything runs through the application role.
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createMigratedDatabase } from "../../../scripts/db/pglite.mjs";
import { actAs, actAsOwner, call, count, expectApiError, failure } from "./actors";

interface Identity {
  user_id: string;
  email: string;
  session_version: number;
  display_name: string;
}

const EMAIL = "father@example.test";
const PASSWORD = "correct horse battery staple";
const CLIENT = "203.0.113.7";

let db: PGlite;
let userId: string;

beforeAll(async () => {
  db = await createMigratedDatabase();
  // Invite the user and accept the invite (committed fixture).
  const invite = (await db.query<{ r: { user_id: string; invite_token: string } }>(
    "select private.invite_user($1, 'Father') as r", [EMAIL])).rows[0]!.r;
  userId = invite.user_id;
  await db.exec("begin");
  await actAs(db, null);
  await call(db, "complete_password_token", invite.invite_token, "invite", PASSWORD);
  await db.exec("commit");
});

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  await db.exec("begin");
  await actAs(db, null);
  return async () => {
    await db.exec("rollback");
  };
});

const authenticate = (email: string, password: string, client = CLIENT) =>
  call<Identity | null>(db, "authenticate", email, password, client);

async function currentVersion(): Promise<number> {
  await actAsOwner(db);
  const v = (await db.query<{ v: number }>("select session_version as v from public.app_users where id = $1", [userId])).rows[0]!.v;
  await actAs(db, null);
  return v;
}

describe("invites and first password", () => {
  it("the invited user can sign in with the password they chose", async () => {
    const identity = await authenticate(EMAIL, PASSWORD);
    expect(identity).toMatchObject({ user_id: userId, email: EMAIL, display_name: "Father" });
    expect(identity!.session_version).toBeGreaterThanOrEqual(2);
  });

  it("email matching is case- and space-insensitive", async () => {
    expect(await authenticate("  Father@Example.TEST ", PASSWORD)).not.toBeNull();
  });

  it("an invite token works once", async () => {
    await actAsOwner(db);
    const token = (await db.query<{ t: string }>("select private.reissue_invite($1) as t", [userId])).rows[0]!.t;
    await actAs(db, null);
    expect(await call(db, "check_auth_token", token, "invite")).toMatchObject({ email: EMAIL });
    await call(db, "complete_password_token", token, "invite", "another good passphrase");
    expect(await call(db, "check_auth_token", token, "invite")).toBeNull();
    await expectApiError(db, { code: "CLV01", column: "token" }, "complete_password_token",
      token, "invite", "yet another passphrase");
  });

  it("tokens are bound to their purpose", async () => {
    await actAsOwner(db);
    const token = (await db.query<{ t: string }>("select private.reissue_invite($1) as t", [userId])).rows[0]!.t;
    await actAs(db, null);
    expect(await call(db, "check_auth_token", token, "reset")).toBeNull();
  });

  it("password policy: 12+ characters, at most 72 bytes, not the email", async () => {
    await actAsOwner(db);
    const token = (await db.query<{ t: string }>("select private.reissue_invite($1) as t", [userId])).rows[0]!.t;
    await actAs(db, null);
    for (const bad of ["short", "x".repeat(73), EMAIL.toUpperCase()]) {
      await expectApiError(db, { code: "CLV01", column: "password" }, "complete_password_token", token, "invite", bad);
    }
  });
});

describe("authenticate", () => {
  it("wrong password and unknown email both return null", async () => {
    expect(await authenticate(EMAIL, "wrong password here")).toBeNull();
    expect(await authenticate("nobody@example.test", PASSWORD)).toBeNull();
  });

  it("a disabled user cannot sign in", async () => {
    await actAsOwner(db);
    await db.query("select private.set_user_disabled($1, true)", [userId]);
    await actAs(db, null);
    expect(await authenticate(EMAIL, PASSWORD)).toBeNull();
  });

  it("locks an email after 5 failures, for any email alike (no enumeration)", async () => {
    for (const email of [EMAIL, "ghost@example.test"]) {
      for (let i = 0; i < 5; i++) expect(await authenticate(email, `wrong-${i}-password`, `client-${email}`)).toBeNull();
      const error = await expectApiError(db, { code: "CLR01" }, "authenticate", email, PASSWORD, `client-${email}`);
      expect(Number(error.detail)).toBeGreaterThan(0);
    }
  });

  it("locks a client after 20 failures across emails", async () => {
    for (let i = 0; i < 20; i++) await authenticate(`user${i}@example.test`, "wrong password!!", "198.51.100.9");
    await expectApiError(db, { code: "CLR01" }, "authenticate", EMAIL, PASSWORD, "198.51.100.9");
    expect(await authenticate(EMAIL, PASSWORD, "198.51.100.10")).not.toBeNull();
  });

  it("a successful sign-in clears the email's failure count", async () => {
    for (let i = 0; i < 4; i++) await authenticate(EMAIL, "wrong password!!", "c1");
    expect(await authenticate(EMAIL, PASSWORD, "c1")).not.toBeNull();
    for (let i = 0; i < 4; i++) await authenticate(EMAIL, "wrong password!!", "c1");
    expect(await authenticate(EMAIL, PASSWORD, "c1")).not.toBeNull();
  });

  it("the throttle table holds only hashes, never emails or IPs", async () => {
    await authenticate(EMAIL, "wrong password!!", CLIENT);
    await actAsOwner(db);
    const keys = (await db.query<{ key: string }>("select key from private.auth_throttle")).rows;
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.every((k) => /^[0-9a-f]{64}$/.test(k.key))).toBe(true);
  });
});

describe("password reset", () => {
  it("issues a token only for real, active users (caller stays neutral)", async () => {
    expect(await call<string | null>(db, "request_password_reset", "nobody@example.test", CLIENT)).toBeNull();
    const token = await call<string | null>(db, "request_password_reset", EMAIL, CLIENT);
    expect(token).toMatch(/^[0-9a-f]{64}$/);
  });

  it("stores only the token hash", async () => {
    const token = (await call<string>(db, "request_password_reset", EMAIL, CLIENT))!;
    await actAsOwner(db);
    expect(await count(db, "select count(*)::int as n from private.auth_tokens where token_hash = $1", [token])).toBe(0);
    expect(await count(db, "select count(*)::int as n from private.auth_tokens where token_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')", [token])).toBe(1);
  });

  it("resetting ends every existing session and the old password stops working", async () => {
    const before = await currentVersion();
    const token = (await call<string>(db, "request_password_reset", EMAIL, CLIENT))!;
    const identity = await call<Identity>(db, "complete_password_token", token, "reset", "brand new passphrase");
    expect(identity.session_version).toBe(before + 1);
    expect(await authenticate(EMAIL, PASSWORD)).toBeNull();
    expect(await authenticate(EMAIL, "brand new passphrase")).not.toBeNull();

    // A session still carrying the old version sees nothing.
    await actAs(db, userId, before);
    expect(await count(db, "select count(*)::int as n from public.app_users")).toBe(0);
    await actAs(db, userId, before + 1);
    expect(await count(db, "select count(*)::int as n from public.app_users")).toBe(1);
  });

  it("a newer reset link retires the older one", async () => {
    const first = (await call<string>(db, "request_password_reset", EMAIL, CLIENT))!;
    const second = (await call<string>(db, "request_password_reset", EMAIL, CLIENT))!;
    expect(await call(db, "check_auth_token", first, "reset")).toBeNull();
    expect(await call(db, "check_auth_token", second, "reset")).not.toBeNull();
  });

  it("expired tokens are rejected", async () => {
    const token = (await call<string>(db, "request_password_reset", EMAIL, CLIENT))!;
    await actAsOwner(db);
    await db.query("update private.auth_tokens set created_at = now() - interval '2 hours', expires_at = now() - interval '1 minute' where used_at is null");
    await actAs(db, null);
    expect(await call(db, "check_auth_token", token, "reset")).toBeNull();
    await expectApiError(db, { code: "CLV01", column: "token" }, "complete_password_token", token, "reset", "brand new passphrase");
  });

  it("limits reset emails to 3 per hour per address (silently)", async () => {
    for (let i = 0; i < 3; i++) expect(await call(db, "request_password_reset", EMAIL, `c${i}`)).not.toBeNull();
    expect(await call(db, "request_password_reset", EMAIL, "c9")).toBeNull();
  });

  it("garbage tokens are rejected", async () => {
    expect(await call(db, "check_auth_token", "not-a-token", "reset")).toBeNull();
    await expectApiError(db, { code: "CLV01", column: "token" }, "complete_password_token", "", "reset", "brand new passphrase");
  });
});

describe("signed-in account changes", () => {
  it("change password needs the current one, then invalidates other sessions", async () => {
    const version = await currentVersion();
    await actAs(db, userId, version);
    expect(await call(db, "change_password", "wrong current pass", "new passphrase here")).toEqual({ ok: false, field: "current_password" });
    await expectApiError(db, { code: "CLV01", column: "password" }, "change_password", PASSWORD, PASSWORD);
    const result = await call<{ ok: boolean; session_version: number }>(db, "change_password", PASSWORD, "new passphrase here");
    expect(result).toEqual({ ok: true, session_version: version + 1 });
    expect(await count(db, "select count(*)::int as n from public.profiles")).toBe(0); // old version now rejected
    await actAs(db, userId, version + 1);
    expect(await count(db, "select count(*)::int as n from public.profiles")).toBe(1);
  });

  it("wrong current password is throttled per user", async () => {
    const version = await currentVersion();
    await actAs(db, userId, version);
    for (let i = 0; i < 5; i++) await call(db, "change_password", `wrong current ${i}`, "new passphrase here");
    await expectApiError(db, { code: "CLR01" }, "change_password", PASSWORD, "new passphrase here");
  });

  it("change password requires a signed-in user", async () => {
    await expectApiError(db, { code: "CLA01" }, "change_password", PASSWORD, "new passphrase here");
  });

  it("sign out everywhere ends the current session too", async () => {
    const version = await currentVersion();
    await actAs(db, userId, version);
    expect(await call(db, "sign_out_everywhere")).toEqual({ session_version: version + 1 });
    expect(await count(db, "select count(*)::int as n from public.app_users")).toBe(0);
  });
});

describe("secrets stay in the database", () => {
  it("the application role cannot read hashes, tokens or throttle state", async () => {
    await actAs(db, userId, await currentVersion());
    for (const table of ["private.user_passwords", "private.auth_tokens", "private.auth_throttle"]) {
      const error = await failure(db, `select * from ${table}`);
      expect(error.code, table).toBe("42501");
    }
  });

  it("the application role cannot call internal auth helpers or provisioning", async () => {
    await actAs(db, null);
    for (const sql of [
      "select private.set_password(gen_random_uuid(), 'whatever passphrase')",
      "select private.invite_user('x@example.test', 'X')",
      "select private.issue_token(gen_random_uuid(), 'reset', interval '1 day')",
    ]) {
      expect((await failure(db, sql)).code, sql).toBe("42501");
    }
  });

  it("audit entries for password events never contain hashes or tokens", async () => {
    const token = (await call<string>(db, "request_password_reset", EMAIL, CLIENT))!;
    await call(db, "complete_password_token", token, "reset", "brand new passphrase");
    await actAsOwner(db);
    const rows = (await db.query<{ data: string }>(
      "select coalesce(after_data::text, '') || coalesce(before_data::text, '') as data from public.audit_logs where entity_id = $1", [userId])).rows;
    expect(rows.length).toBeGreaterThan(0);
    for (const { data } of rows) {
      expect(data).not.toMatch(/\$2[abxy]\$/);
      expect(data).not.toContain(token);
    }
  });
});
