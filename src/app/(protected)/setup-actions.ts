"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { toAppError } from "@/lib/api/handler";
import { type CurrentUser, getCurrentUser } from "@/lib/auth/session";
import { correctAccountOpening } from "@/lib/finance/balances";
import { ACTIVE_LEDGER_COOKIE } from "@/lib/finance/ledger-context";
import {
  archiveAccount,
  archiveCategory,
  createAccount,
  createCategory,
  listLedgers,
  renameCategory,
  unarchiveAccount,
  unarchiveCategory,
  updateAccount,
} from "@/lib/finance/setup";
import {
  archiveAccount as archiveAccountSchema,
  createAccountForm,
  createCategory as createCategorySchema,
  recordVersion,
  renameCategory as renameCategorySchema,
  selectLedger,
  updateAccount as updateAccountSchema,
} from "@/lib/validation/setup";
import { correctOpeningForm } from "@/lib/validation/transfers";

/**
 * Server Actions for ledgers, accounts and categories (spec §5). Each one
 * re-verifies the session, validates with the shared schemas and calls the
 * same services as /api/v1; the database authorizes again.
 */

export interface SetupActionState {
  status: "idle" | "success" | "error" | "confirm";
  message?: string;
  fieldErrors?: Record<string, string>;
  /** Remaining balance (minor units) when archiving needs confirmation. */
  balanceMinor?: string;
  /** Changes on every result so the client can react to repeated outcomes. */
  at?: number;
}

const fields = (formData: FormData) => Object.fromEntries(formData) as Record<string, unknown>;

async function run(
  successMessage: string,
  paths: string[],
  fn: (user: CurrentUser) => Promise<void>,
): Promise<SetupActionState> {
  const user = await getCurrentUser();
  if (!user) return { status: "error", message: "Your session has ended. Please sign in again.", at: Date.now() };
  try {
    await fn(user);
  } catch (error) {
    const appError = toAppError(error);
    if (appError.field === "acknowledge_balance") {
      return { status: "confirm", message: appError.message, balanceMinor: appError.detail, at: Date.now() };
    }
    return {
      status: "error",
      message: appError.message,
      fieldErrors: appError.fieldErrors ?? (appError.field ? { [formField(appError.field)]: appError.message } : undefined),
      at: Date.now(),
    };
  }
  for (const path of paths) revalidatePath(path);
  return { status: "success", message: successMessage, at: Date.now() };
}

/** Database field names reported by api.* / constraints -> form field names. */
const FORM_FIELDS: Record<string, string> = {
  opening_date: "openingDate",
  opening_balance_minor: "openingBalance",
  client_request_id: "form",
};
const formField = (field: string) => FORM_FIELDS[field] ?? field;

// -----------------------------------------------------------------------------
// Ledger selection (per device; revalidated on every request)
// -----------------------------------------------------------------------------
export async function setActiveLedgerAction(ledgerId: string): Promise<SetupActionState> {
  return run("Ledger changed.", [], async (user) => {
    const { ledgerId: id } = selectLedger.parse({ ledgerId });
    const ledgers = await listLedgers(user);
    if (!ledgers.some((l) => l.id === id)) {
      throw new Error("Ledger not visible"); // reported as a generic error; nothing is changed
    }
    (await cookies()).set(ACTIVE_LEDGER_COOKIE, id, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
    revalidatePath("/", "layout");
  });
}

// -----------------------------------------------------------------------------
// Accounts
// -----------------------------------------------------------------------------
export async function createAccountAction(_prev: SetupActionState, formData: FormData): Promise<SetupActionState> {
  return run("Account added.", ["/accounts"], async (user) => {
    const input = createAccountForm.parse(fields(formData));
    await createAccount(user, {
      ledgerId: input.ledgerId,
      clientRequestId: input.clientRequestId,
      name: input.name,
      type: input.type,
      openingDate: input.openingDate,
      openingBalanceMinor: input.openingBalance,
    });
  });
}

export async function updateAccountAction(_prev: SetupActionState, formData: FormData): Promise<SetupActionState> {
  return run("Account saved.", ["/accounts"], async (user) => {
    await updateAccount(user, updateAccountSchema.parse(fields(formData)));
  });
}

export async function archiveAccountAction(_prev: SetupActionState, formData: FormData): Promise<SetupActionState> {
  return run("Account archived.", ["/accounts"], async (user) => {
    await archiveAccount(user, archiveAccountSchema.parse(fields(formData)));
  });
}

export async function unarchiveAccountAction(_prev: SetupActionState, formData: FormData): Promise<SetupActionState> {
  return run("Account restored.", ["/accounts"], async (user) => {
    await unarchiveAccount(user, recordVersion.parse(fields(formData)));
  });
}

/**
 * Audited opening balance/date correction (spec §5). The reason is stored in
 * the audit log; balances everywhere change because they are always derived.
 */
export async function correctOpeningAction(_prev: SetupActionState, formData: FormData): Promise<SetupActionState> {
  return run("Opening balance corrected. Balances are updated.", ["/accounts", "/dashboard", "/transactions"], async (user) => {
    const input = correctOpeningForm.parse(fields(formData));
    await correctAccountOpening(user, {
      id: input.id,
      version: input.version,
      openingBalanceMinor: input.openingBalance,
      openingDate: input.openingDate,
      reason: input.reason,
    });
  });
}

// -----------------------------------------------------------------------------
// Categories
// -----------------------------------------------------------------------------
export async function createCategoryAction(_prev: SetupActionState, formData: FormData): Promise<SetupActionState> {
  return run("Category added.", ["/categories"], async (user) => {
    await createCategory(user, createCategorySchema.parse(fields(formData)));
  });
}

export async function renameCategoryAction(_prev: SetupActionState, formData: FormData): Promise<SetupActionState> {
  return run("Category renamed.", ["/categories"], async (user) => {
    await renameCategory(user, renameCategorySchema.parse(fields(formData)));
  });
}

export async function archiveCategoryAction(_prev: SetupActionState, formData: FormData): Promise<SetupActionState> {
  return run("Category archived.", ["/categories"], async (user) => {
    await archiveCategory(user, recordVersion.parse(fields(formData)));
  });
}

export async function unarchiveCategoryAction(_prev: SetupActionState, formData: FormData): Promise<SetupActionState> {
  return run("Category restored.", ["/categories"], async (user) => {
    await unarchiveCategory(user, recordVersion.parse(fields(formData)));
  });
}
