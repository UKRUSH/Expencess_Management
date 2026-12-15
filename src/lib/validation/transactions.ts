/**
 * Income/expense entry schemas (spec §4). Form shape: money as decimal text;
 * API shape: money as an integer minor-unit string. The database re-checks
 * every rule (positive amount, dates, same ledger, category type, archive).
 */
import { z } from "zod";
import { localDate, minorString, moneyText, uuid, version } from "@/lib/validation/common";

export const TRANSACTION_TYPES = ["income", "expense"] as const;
export const PAYMENT_METHODS = ["cash", "bank_transfer", "cheque", "other"] as const;

export const transactionType = z.enum(TRANSACTION_TYPES, { message: "Choose income or expense." });

/** Optional free text: trimmed; blank -> null; length-limited (spec §4). */
function optionalText(max: number, label: string) {
  // .nullish() keeps the key optional (Zod 4 doesn't infer that from a union with undefined).
  return z
    .string()
    .nullish()
    .transform((value) => {
      const trimmed = (value ?? "").trim();
      return trimmed === "" ? null : trimmed;
    })
    .refine((value) => value === null || value.length <= max, {
      message: `${label} can be at most ${max.toLocaleString("en-US")} characters.`,
    });
}

const paymentMethod = z
  .union([z.enum(PAYMENT_METHODS), z.literal("")], { message: "Choose a payment method from the list." })
  .nullish()
  .transform((value) => (value ? value : null));

const details = {
  title: optionalText(120, "Title"),
  notes: optionalText(2000, "Notes"),
  paymentMethod,
  reference: optionalText(120, "Reference"),
};

const entry = {
  accountId: uuid,
  categoryId: uuid,
  transactionDate: localDate,
  ...details,
};

export const createTransactionForm = z.object({
  ledgerId: uuid,
  clientRequestId: uuid,
  type: transactionType,
  amount: moneyText(),
  ...entry,
});

export const createTransactionApi = z.object({
  ledgerId: uuid,
  clientRequestId: uuid,
  type: transactionType,
  amountMinor: minorString(),
  ...entry,
});

export const updateTransactionForm = z.object({ id: uuid, version, amount: moneyText(), ...entry });
export const updateTransactionApi = z.object({ version, amountMinor: minorString(), ...entry });

export const voidTransaction = z.object({
  id: uuid,
  version,
  reason: z
    .string({ message: "Enter a reason." })
    .transform((v) => v.trim())
    .pipe(z.string().min(1, { message: "Enter a reason for voiding this entry." }).max(500, { message: "Use at most 500 characters." })),
});

export interface TransactionFields {
  accountId: string;
  categoryId: string;
  amountMinor: bigint;
  transactionDate: string;
  title: string | null;
  notes: string | null;
  paymentMethod: (typeof PAYMENT_METHODS)[number] | null;
  reference: string | null;
}

export interface CreateTransactionInput extends TransactionFields {
  ledgerId: string;
  clientRequestId: string;
  type: (typeof TRANSACTION_TYPES)[number];
}

export interface UpdateTransactionInput extends TransactionFields {
  id: string;
  version: number;
}
