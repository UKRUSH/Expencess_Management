import "server-only";
import { z } from "zod";
import { badRequest, errorResponse, jsonResponse } from "@/lib/api/respond";
import { isSameOrigin, readJsonBody } from "@/lib/api/guard";
import { type CurrentUser, getCurrentUser } from "@/lib/auth/session";
import { type AppError, classifyDbError } from "@/lib/db/errors";
import { appUrl } from "@/lib/mail";
import { fieldErrorsOf } from "@/lib/validation/common";

/**
 * Wraps an /api/v1 handler (spec §11):
 *   1. verified session (DB-checked) or 401
 *   2. same-origin check for every non-GET method (CSRF), or 403
 *   3. errors -> stable JSON error shape; unexpected ones logged without data
 */
export function apiRoute<Ctx>(
  handler: (args: { request: Request; user: CurrentUser; context: Ctx }) => Promise<Response>,
) {
  return async (request: Request, context: Ctx): Promise<Response> => {
    try {
      if (request.method !== "GET" && request.method !== "HEAD") {
        let allowed: string[] = [];
        try {
          allowed = [new URL(appUrl()).origin];
        } catch {
          allowed = [];
        }
        if (!isSameOrigin(request, allowed)) {
          return errorResponse({ kind: "forbidden", status: 403, message: "Cross-site request refused." });
        }
      }
      const user = await getCurrentUser();
      if (!user) return errorResponse({ kind: "unauthenticated", status: 401, message: "Please sign in." });
      return await handler({ request, user, context });
    } catch (error) {
      const appError = toAppError(error);
      if (appError.kind === "unexpected") {
        console.error(`API ${request.method} ${new URL(request.url).pathname} failed:`, (error as Error)?.name);
      }
      return errorResponse(appError);
    }
  };
}

/** Thrown inside handlers/actions to return a specific user-facing error. */
export class UserFacingError extends Error {
  constructor(readonly appError: AppError) {
    super(appError.message);
  }
}

export function toAppError(error: unknown): AppError {
  if (error instanceof UserFacingError) return error.appError;
  if (error instanceof z.ZodError) {
    const fieldErrors = fieldErrorsOf(error);
    return { kind: "validation", status: 422, message: "Please check the highlighted fields.", fieldErrors };
  }
  return classifyDbError(error);
}

/** Parse a JSON body with a schema, or throw a 400/422 UserFacingError. */
export async function parseBody<T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T>> {
  const body = await readJsonBody(request);
  if (!body.ok) throw new UserFacingError(badRequest(body.message));
  return schema.parse(body.value);
}

export { jsonResponse };
