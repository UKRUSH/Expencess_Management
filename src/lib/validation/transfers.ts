/**
 * Transfer and opening-correction schemas (spec §5). The database re-checks
 * every rule (same ledger, distinct active accounts, dates, positive amount).
 */
import { z } from "zod";
import { localDate, minorString, moneyText, uuid, version } from "@/lib/validation/common";

const notes = z
  .string()
  .nullish()
  .transform((value) => {
    const trimmed = (value ?? "").trim();
    return trimmed === "" ? null : trimmed;
  })
  .refine((value) => value === null || value.length <= 2000, { message: "Notes can be at most 2,000 characters." });

const distinct = (value: { fromAccountId: string; toAccountId: string }) => value.fromAccountId !== value.toAccountId;
const DISTINCT = { message: "Choose two different accounts.", path: ["toAccountId"] };

const legs = { fromAccountId: uuid, toAccountId: uuid, transferDate: localDate, notes };

export const createTransferForm = z
  .object({ ledgerId: uuid, clientRequestId: uuid, amount: moneyText(), ...legs })
  .refine(distinct, DISTINCT);

export const createTransferApi = z
  .object({ ledgerId: uuid, clientRequestId: uuid, amountMinor: minorString(), ...legs })
  .refine(distinct, DISTINCT);

export const updateTransferForm = z.object({ id: uuid, version, amount: moneyText(), ...legs }).refine(distinct, DISTINCT);
export const updateTransferApi = z.object({ version, amountMinor: minorString(), ...legs }).refine(distinct, DISTINCT);

const reason = z
  .string({ message: "Enter a reason." })
  .transform((v) => v.trim())
  .pipe(z.string().min(1, { message: "Enter a reason." }).max(500, { message: "Use at most 500 characters." }));

export const voidTransfer = z.object({ id: uuid, version, reason });

/** Audited correction of an account's opening balance/date (spec §5). */
export const correctOpeningForm = z.object({
  id: uuid,
  version,
  openingBalance: moneyText({ allowNegative: true, allowZero: true }),
  openingDate: localDate,
  reason,
});

export const correctOpeningApi = z.object({
  version,
  openingBalanceMinor: minorString({ allowNegative: true, allowZero: true }),
  openingDate: localDate,
  reason,
});

export interface TransferFields {
  fromAccountId: string;
  toAccountId: string;
  amountMinor: bigint;
  transferDate: string;
  notes: string | null;
}

export interface CreateTransferInput extends TransferFields {
  ledgerId: string;
  clientRequestId: string;
}

export interface UpdateTransferInput extends TransferFields {
  id: string;
  version: number;
}
