/**
 * Shared input schemas (spec §15). Used by Server Actions (forms) and the
 * /api/v1 handlers alike; the database re-checks everything regardless.
 */
import { z } from "zod";
import { isValidLocalDate } from "@/lib/dates";
import { MAX_AMOUNT_MINOR, minorFromJson, parseMoneyInput, type ParseMoneyOptions } from "@/lib/money";

export const uuid = z.uuid({ message: "Invalid id." });

/** Optimistic-concurrency version from a form (string) or JSON (number). */
export const version = z.coerce.number({ message: "Missing version." }).int().min(1);

/** Canonical display name: trimmed, single spaces, 1-80 characters. */
export const name = z
  .string({ message: "Enter a name." })
  .transform((value) => value.trim().replace(/\s+/g, " "))
  .pipe(
    z
      .string()
      .min(1, { message: "Enter a name." })
      .max(80, { message: "Use at most 80 characters." }),
  );

export const localDate = z
  .string({ message: "Enter a date." })
  .trim()
  .refine((value) => isValidLocalDate(value), { message: "Enter a valid date." });

/** Decimal text typed by a person ("1,250.50") -> bigint minor units. */
export function moneyText(options: ParseMoneyOptions = {}) {
  return z.string({ message: "Enter an amount." }).transform((value, ctx) => {
    const result = parseMoneyInput(value, options);
    if (!result.ok) {
      ctx.addIssue({ code: "custom", message: result.message });
      return z.NEVER;
    }
    return result.minor;
  });
}

/** Integer minor units as a JSON string ("125050") -> bigint (API boundary, spec §10). */
export function minorString({ allowNegative = false, allowZero = false } = {}) {
  return z.string({ message: "Send amounts as integer strings, e.g. \"125050\"." }).transform((value, ctx) => {
    const minor = minorFromJson(value);
    const magnitude = minor !== null && minor < 0n ? -minor : minor;
    if (minor === null || magnitude === null || magnitude > MAX_AMOUNT_MINOR) {
      ctx.addIssue({ code: "custom", message: "Invalid amount." });
      return z.NEVER;
    }
    if ((!allowNegative && minor < 0n) || (!allowZero && minor === 0n)) {
      ctx.addIssue({ code: "custom", message: "Enter an amount greater than zero." });
      return z.NEVER;
    }
    return minor;
  });
}

/** Checkbox/boolean from a form ("on"/"true") or JSON (true). */
export const flag = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((value) => value === true || value === "true" || value === "on");

/** Zod issues -> { field: first message } using the top-level key. */
export function fieldErrorsOf(error: z.ZodError): Record<string, string> {
  const result: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    result[key] ??= issue.message;
  }
  return result;
}
