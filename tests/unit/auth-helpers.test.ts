import { describe, expect, it } from "vitest";
import { clientKeyFromHeaders } from "@/lib/auth/client-key";
import { passwordProblem } from "@/lib/auth/password-policy";
import { safeRedirectPath } from "@/lib/auth/redirects";
import { classifyDbError } from "@/lib/db/errors";

describe("safeRedirectPath (open-redirect protection)", () => {
  it.each([
    ["/transactions", "/transactions"],
    ["/transactions?type=income", "/transactions?type=income"],
    ["/reports#annual", "/reports#annual"],
    ["/accounts/../settings", "/settings"],
  ])("allows %s", (input, expected) => {
    expect(safeRedirectPath(input)).toBe(expected);
  });

  it.each([
    "https://evil.example/phish",
    "//evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "javascript:alert(1)",
    "dashboard",
    "/login",
    "/login?next=/x",
    "/reset-password?token=abc",
    "/api/auth/signout",
    "/x\r\nSet-Cookie: a=b",
    "",
    null,
    42,
    `/${"a".repeat(600)}`,
  ])("rejects %j", (input) => {
    expect(safeRedirectPath(input)).toBe("/dashboard");
  });

  it("uses the given fallback", () => {
    expect(safeRedirectPath("//evil", "/more")).toBe("/more");
  });
});

describe("clientKeyFromHeaders", () => {
  const h = (entries: Record<string, string>) => new Headers(entries);

  it("uses the first x-forwarded-for address", () => {
    expect(clientKeyFromHeaders(h({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
  });

  it("falls back to x-real-ip, then 'unknown'", () => {
    expect(clientKeyFromHeaders(h({ "x-real-ip": "2001:db8::1" }))).toBe("2001:db8::1");
    expect(clientKeyFromHeaders(h({}))).toBe("unknown");
  });

  it("strips anything that isn't part of an IP address", () => {
    expect(clientKeyFromHeaders(h({ "x-forwarded-for": "1.2.3.4<script>" }))).toBe("1.2.3.4c");
    expect(clientKeyFromHeaders(h({ "x-forwarded-for": "x".repeat(500) }))).toBe("unknown");
  });
});

describe("passwordProblem (mirrors the database policy)", () => {
  it("accepts a long passphrase", () => {
    expect(passwordProblem("correct horse battery staple")).toBeNull();
  });

  it("rejects short, over-long (bytes) and email passwords", () => {
    expect(passwordProblem("short")).toMatch(/at least 12/);
    expect(passwordProblem("ශ".repeat(25))).toMatch(/too long/); // 25 chars, 75 bytes
    expect(passwordProblem("Father@Example.test", " father@example.test ")).toMatch(/email/);
  });
});

describe("classifyDbError", () => {
  it.each([
    [{ code: "CLA01" }, "unauthenticated", 401],
    [{ code: "CLA04", message: "Entry not found." }, "not_found", 404],
    [{ code: "CLC01", column: "version" }, "conflict", 409],
    [{ code: "CLC02" }, "conflict", 409],
    [{ code: "CLS01" }, "conflict", 409],
    [{ code: "CLV01", column: "transaction_date" }, "validation", 422],
    [{ code: "CLR01", detail: "600" }, "rate_limited", 429],
    [{ code: "23505", constraint: "accounts_active_name_key" }, "conflict", 409],
    [{ code: "23514", constraint: "transactions_amount_range" }, "validation", 422],
    [{ code: "42501" }, "forbidden", 403],
  ])("%j -> %s %i", (error, kind, status) => {
    const result = classifyDbError(error);
    expect(result.kind).toBe(kind);
    expect(result.status).toBe(status);
  });

  it("keeps the field and the database's user-facing message for validation", () => {
    expect(classifyDbError({ code: "CLV01", column: "transaction_date", message: "The date cannot be in the future." }))
      .toMatchObject({ field: "transaction_date", message: "The date cannot be in the future." });
  });

  it("maps constraint names to fields and plain messages", () => {
    expect(classifyDbError({ code: "23505", constraint: "accounts_active_name_key" }))
      .toMatchObject({ field: "name", message: "An active account with this name already exists." });
  });

  it("reports the wait time for rate limits", () => {
    expect(classifyDbError({ code: "CLR01", detail: "600" }).retryAfterSeconds).toBe(600);
  });

  it("never leaks raw database text for unexpected errors", () => {
    const result = classifyDbError({ code: "XX000", message: "relation secret_table blew up at 10.0.0.5" });
    expect(result).toMatchObject({ kind: "unexpected", status: 500 });
    expect(result.message).not.toContain("secret_table");
    expect(classifyDbError(new Error("connection refused")).status).toBe(500);
    expect(classifyDbError(null).status).toBe(500);
  });
});

describe("transactionPrologue (one round trip, validated identity)", async () => {
  const { transactionPrologue } = await import("@/lib/db/transaction");

  it("opens the transaction as clergy_app with the identity", () => {
    expect(transactionPrologue({ userId: "00000000-0000-4000-8000-00000000000A", sessionVersion: 3 })).toBe(
      "begin; set local role clergy_app; select set_config('app.user_id', '00000000-0000-4000-8000-00000000000a', true), set_config('app.session_version', '3', true)",
    );
    expect(transactionPrologue(null)).toContain("set_config('app.user_id', '', true)");
  });

  it("refuses anything that is not a canonical UUID and a positive integer (no SQL injection)", () => {
    for (const userId of ["x'); drop table public.ledgers; --", "", "00000000-0000-4000-8000-00000000000g"]) {
      expect(() => transactionPrologue({ userId, sessionVersion: 1 })).toThrow();
    }
    for (const sessionVersion of [0, -1, 1.5, Number.NaN]) {
      expect(() => transactionPrologue({ userId: "00000000-0000-4000-8000-00000000000a", sessionVersion })).toThrow();
    }
  });
});
