"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { EntryActionState } from "@/app/(protected)/transactions/actions";
import { toAppError } from "@/lib/api/handler";
import { getCurrentUser } from "@/lib/auth/session";
import { createTransfer, updateTransfer, voidTransfer } from "@/lib/finance/transfers";
import { createTransferForm, updateTransferForm, voidTransfer as voidTransferSchema } from "@/lib/validation/transfers";

/**
 * Transfer Server Actions (spec §5). Same rules as entries: re-verified
 * session, shared schemas, audited database functions, success only after commit.
 */

const FORM_FIELDS: Record<string, string> = {
  amount_minor: "amount",
  transfer_date: "transferDate",
  from_account_id: "fromAccountId",
  to_account_id: "toAccountId",
  void_reason: "reason",
  client_request_id: "form",
  version: "form",
};

function failure(error: unknown): EntryActionState {
  const appError = toAppError(error);
  const at = Date.now();
  if (appError.kind === "conflict" && appError.field === "client_request_id") {
    return { status: "conflict", message: "This transfer may already have been saved. Check History before saving it again.", at };
  }
  if (appError.kind === "conflict") return { status: "conflict", message: appError.message, at };
  const field = appError.field ? FORM_FIELDS[appError.field] ?? appError.field : undefined;
  const fieldErrors = appError.fieldErrors ?? (field && field !== "form" ? { [field]: appError.message } : undefined);
  return { status: "error", message: appError.message, fieldErrors, at };
}

const SIGNED_OUT: EntryActionState = { status: "error", message: "Your session has ended. Please sign in again." };

function revalidate(id?: string) {
  for (const path of ["/transactions", "/accounts", "/dashboard"]) revalidatePath(path);
  if (id) revalidatePath(`/transfers/${id}`);
}

export async function createTransferAction(_prev: EntryActionState, formData: FormData): Promise<EntryActionState> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  let id: string;
  try {
    const input = createTransferForm.parse(Object.fromEntries(formData));
    const { record } = await createTransfer(user, { ...input, amountMinor: input.amount });
    id = record.id;
  } catch (error) {
    return failure(error);
  }
  revalidate();
  redirect(`/transfers/${id}?notice=saved`);
}

export async function updateTransferAction(_prev: EntryActionState, formData: FormData): Promise<EntryActionState> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  let id: string;
  try {
    const input = updateTransferForm.parse(Object.fromEntries(formData));
    id = input.id;
    await updateTransfer(user, { ...input, amountMinor: input.amount });
  } catch (error) {
    return failure(error);
  }
  revalidate(id);
  redirect(`/transfers/${id}?notice=updated`);
}

export async function voidTransferAction(_prev: EntryActionState, formData: FormData): Promise<EntryActionState> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const input = voidTransferSchema.parse(Object.fromEntries(formData));
    await voidTransfer(user, input);
    revalidate(input.id);
  } catch (error) {
    return failure(error);
  }
  return { status: "success", message: "Transfer voided. Both account balances are restored.", at: Date.now() };
}
