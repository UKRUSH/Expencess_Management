/**
 * JSON responses for /api/v1 (spec §11). Pure helpers, unit-tested.
 *   - Cache-Control: private, no-store on every response (spec §11, §14)
 *   - bigint -> integer string ("125050"); never a JS number (spec §10)
 *   - errors: { error: { code, message, fieldErrors? } }, no raw database text
 */
import type { AppError, AppErrorKind } from "@/lib/db/errors";

export const NO_STORE = { "Cache-Control": "private, no-store" } as const;

const CODES: Record<AppErrorKind, string> = {
  unauthenticated: "UNAUTHENTICATED",
  forbidden: "FORBIDDEN",
  not_found: "NOT_FOUND",
  conflict: "CONFLICT",
  validation: "VALIDATION_FAILED",
  rate_limited: "RATE_LIMITED",
  unexpected: "INTERNAL_ERROR",
};

/** JSON.stringify that writes bigint as an integer string. */
export function toJson(value: unknown): string {
  return JSON.stringify(value, (_key, v) => (typeof v === "bigint" ? v.toString() : v));
}

export function jsonResponse(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(toJson(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...NO_STORE, ...headers },
  });
}

export function errorResponse(error: AppError): Response {
  const fieldErrors = error.fieldErrors ?? (error.field ? { [error.field]: error.message } : undefined);
  const headers: Record<string, string> = {};
  if (error.retryAfterSeconds) headers["Retry-After"] = String(error.retryAfterSeconds);
  return jsonResponse(
    {
      error: {
        code: CODES[error.kind],
        message: error.message,
        ...(fieldErrors ? { fieldErrors } : {}),
        ...(error.detail !== undefined ? { detail: error.detail } : {}),
      },
    },
    error.status,
    headers,
  );
}

export const badRequest = (message: string): AppError => ({ kind: "validation", status: 400, message });
