/**
 * Maps database errors to the app's error contract (spec §11, decision D33).
 * Pure (no server imports) so it can be unit-tested.
 *
 *   CLA01 401  not signed in / access removed
 *   CLA04 404  not found or no access (indistinguishable on purpose)
 *   CLC01 409  stale version · CLC02 409 request id reused · CLS01 409 state
 *   CLV01 422  validation; the database puts the field in `column`
 *   CLR01 429  too many attempts; `detail` = seconds to wait
 *   23505 409  duplicate · 23514/23503 422 rule violation (field from constraint)
 *   42501 403  not permitted
 * Anything else becomes a generic 500. Raw database text is never shown.
 */

export type AppErrorKind =
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "validation"
  | "rate_limited"
  | "unexpected";

export interface AppError {
  kind: AppErrorKind;
  status: number;
  /** Plain-language message safe to show the user. */
  message: string;
  /** Form field the error belongs to, when known. */
  field?: string;
  /** Several field errors at once (input validation). */
  fieldErrors?: Record<string, string>;
  /** Machine-readable extra from the database (e.g. remaining balance in minor units). */
  detail?: string;
  retryAfterSeconds?: number;
}

interface DatabaseErrorLike {
  code?: unknown;
  column?: unknown;
  constraint?: unknown;
  detail?: unknown;
  message?: unknown;
}

/** Constraint -> [field, message] for the rules users can actually trip. */
const CONSTRAINT_MESSAGES: Record<string, [string, string]> = {
  accounts_active_name_key: ["name", "An active account with this name already exists."],
  categories_active_name_key: ["name", "An active category with this name already exists."],
  app_users_email_key: ["email", "A user with this email already exists."],
  accounts_name_valid: ["name", "Enter a name of up to 80 characters."],
  categories_name_valid: ["name", "Enter a name of up to 80 characters."],
  ledgers_name_valid: ["name", "Enter a name of up to 80 characters."],
  profiles_display_name_valid: ["display_name", "Use up to 80 characters."],
  accounts_type_valid: ["type", "Choose cash, bank or other."],
  categories_kind_valid: ["kind", "Choose income or expense."],
  accounts_opening_balance_range: ["opening_balance_minor", "This amount is outside the allowed range."],
  transactions_amount_range: ["amount_minor", "Enter an amount greater than zero."],
  transfers_amount_range: ["amount_minor", "Enter an amount greater than zero."],
  transactions_title_valid: ["title", "Use up to 120 characters."],
  transactions_notes_length: ["notes", "Use up to 2,000 characters."],
  transfers_notes_length: ["notes", "Use up to 2,000 characters."],
  transactions_reference_valid: ["reference", "Use up to 120 characters."],
  transactions_payment_method_valid: ["payment_method", "Choose a payment method from the list."],
  transfers_distinct_accounts: ["to_account_id", "Choose two different accounts."],
};

const UNEXPECTED: AppError = {
  kind: "unexpected",
  status: 500,
  message: "Something went wrong. Nothing was changed. Please try again.",
};

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

export function classifyDbError(error: unknown): AppError {
  if (typeof error !== "object" || error === null) return UNEXPECTED;
  const e = error as DatabaseErrorLike;
  const code = text(e.code);
  const field = text(e.column);
  // Our own CL* errors carry messages written for users (see migrations 5-8).
  const ownMessage = text(e.message);

  switch (code) {
    case "CLA01":
      return { kind: "unauthenticated", status: 401, message: "Please sign in again." };
    case "CLA04":
      return { kind: "not_found", status: 404, message: ownMessage ?? "Not found." };
    case "CLC01":
      return {
        kind: "conflict",
        status: 409,
        field,
        message: "This record was changed elsewhere. Reload it and try again.",
      };
    case "CLC02":
    case "CLS01":
      return { kind: "conflict", status: 409, field, message: ownMessage ?? "This change is not possible." };
    case "CLV01":
      return {
        kind: "validation",
        status: 422,
        field,
        message: ownMessage ?? "Please check this value.",
        detail: text(e.detail),
      };
    case "CLR01": {
      const seconds = Number(text(e.detail));
      return {
        kind: "rate_limited",
        status: 429,
        message: ownMessage ?? "Too many attempts. Please wait a few minutes and try again.",
        retryAfterSeconds: Number.isFinite(seconds) && seconds > 0 ? seconds : undefined,
      };
    }
    case "23505":
    case "23514":
    case "23503": {
      const mapped = CONSTRAINT_MESSAGES[text(e.constraint) ?? ""];
      return {
        kind: code === "23505" ? "conflict" : "validation",
        status: code === "23505" ? 409 : 422,
        field: mapped?.[0],
        message: mapped?.[1] ?? "This value is not allowed.",
      };
    }
    case "42501":
      return { kind: "forbidden", status: 403, message: "You don't have permission to do that." };
    default:
      return UNEXPECTED;
  }
}
