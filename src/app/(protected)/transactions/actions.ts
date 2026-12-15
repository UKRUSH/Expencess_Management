"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { toAppError } from "@/lib/api/handler";
import { getCurrentUser } from "@/lib/auth/session";
import { createTransaction, updateTransaction, voidTransaction } from "@/lib/finance/transactions";
import { formatMoney } from "@/lib/money";
import {
  createTransactionForm,
  updateTransactionForm,
  voidTransaction as voidTransactionSchema,
} from "@/lib/validation/transactions";

/**
 * Income/expense Server Actions (spec §4). Each re-verifies the session and
 * validates with the shared schemas; the database authorizes and audits.
 * Success is reported only after the database commit.
 */

export interface EntryActionState {
  status: "idle" | "success" | "error" | "conflict";
  message?: string;
  fieldErrors?: Record<string, string>;
  /** "Save & add another": the entry just saved. */
  saved?: { id: string; summary: string };
  at?: number;
}

/** Database field names (api.* COLUMN / constraints) -> form field names. */
const FORM_FIELDS: Record<string, string> = {
  amount_minor: "amount",
  transaction_date: "transactionDate",
  account_id: "accountId",
  category_id: "categoryId",
  payment_method: "paymentMethod",
  void_reason: "reason",
  client_request_id: "form",
  version: "form",
};

function failure(error: unknown): EntryActionState {
  const appError = toAppError(error);
  const at = Date.now();
  if (appError.kind === "conflict" && appError.field === "client_request_id") {
    return {
      status: "conflict",
      message: "This entry may already have been saved. Check History before saving it again.",
      at,
    };
  }
  if (appError.kind === "conflict") {
    return { status: "conflict", message: appError.message, at };
  }
  const field = appError.field ? FORM_FIELDS[appError.field] ?? appError.field : undefined;
  const fieldErrors = appError.fieldErrors ?? (field && field !== "form" ? { [field]: appError.message } : undefined);
  return { status: "error", message: appError.message, fieldErrors, at };
}

const SIGNED_OUT: EntryActionState = { status: "error", message: "Your session has ended. Please sign in again." };

export async function createTransactionAction(_prev: EntryActionState, formData: FormData): Promise<EntryActionState> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;

  let savedId: string;
  let summary: string;
  try {
    const input = createTransactionForm.parse(Object.fromEntries(formData));
    const { record } = await createTransaction(user, { ...input, amountMinor: input.amount });
    savedId = record.id;
    summary = `${record.title ?? record.categoryName} · ${formatMoney(record.amountMinor)}`;
  } catch (error) {
    return failure(error);
  }

  revalidatePath("/transactions");
  revalidatePath("/dashboard");
  if (formData.get("intent") === "another") {
    return { status: "success", message: "Saved.", saved: { id: savedId, summary }, at: Date.now() };
  }
  redirect(`/transactions/${savedId}?notice=saved`);
}

export async function updateTransactionAction(_prev: EntryActionState, formData: FormData): Promise<EntryActionState> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;

  let id: string;
  try {
    const input = updateTransactionForm.parse(Object.fromEntries(formData));
    id = input.id;
    await updateTransaction(user, { ...input, amountMinor: input.amount });
  } catch (error) {
    return failure(error);
  }

  revalidatePath("/transactions");
  revalidatePath(`/transactions/${id}`);
  revalidatePath("/dashboard");
  redirect(`/transactions/${id}?notice=updated`);
}

export async function voidTransactionAction(_prev: EntryActionState, formData: FormData): Promise<EntryActionState> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;

  try {
    const input = voidTransactionSchema.parse(Object.fromEntries(formData));
    await voidTransaction(user, input);
    revalidatePath("/transactions");
    revalidatePath(`/transactions/${input.id}`);
    revalidatePath("/dashboard");
  } catch (error) {
    return failure(error);
  }
  return { status: "success", message: "Entry voided. It no longer counts in balances or reports.", at: Date.now() };
}
