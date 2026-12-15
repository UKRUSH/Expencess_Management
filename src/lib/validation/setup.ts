/**
 * Input schemas for ledgers, accounts and categories (spec §5). Two input
 * shapes per operation where money is involved:
 *   - form: amounts as decimal text typed by a person ("1,250.50")
 *   - api:  amounts as integer minor-unit strings ("125050"), spec §10/§11
 */
import { z } from "zod";
import { flag, localDate, minorString, moneyText, name, uuid, version } from "@/lib/validation/common";

export const ACCOUNT_TYPES = ["cash", "bank", "other"] as const;
export const CATEGORY_KINDS = ["income", "expense"] as const;

export const accountType = z.enum(ACCOUNT_TYPES, { message: "Choose cash, bank or other." });
export const categoryKind = z.enum(CATEGORY_KINDS, { message: "Choose income or expense." });

const createAccountBase = {
  ledgerId: uuid,
  clientRequestId: uuid,
  name,
  type: accountType,
  openingDate: localDate,
};

/** Opening balances may be negative (an overdrawn account) or zero (spec §5). */
export const createAccountForm = z.object({
  ...createAccountBase,
  openingBalance: moneyText({ allowNegative: true, allowZero: true }),
});

export const createAccountApi = z.object({
  ...createAccountBase,
  openingBalanceMinor: minorString({ allowNegative: true, allowZero: true }),
});

export const updateAccount = z.object({ id: uuid, version, name, type: accountType });
export const archiveAccount = z.object({ id: uuid, version, acknowledgeBalance: flag });
export const recordVersion = z.object({ id: uuid, version });

export const createCategory = z.object({ ledgerId: uuid, clientRequestId: uuid, name, kind: categoryKind });
export const renameCategory = z.object({ id: uuid, version, name });

export const selectLedger = z.object({ ledgerId: uuid });

export type CreateAccountInput = { ledgerId: string; clientRequestId: string; name: string; type: (typeof ACCOUNT_TYPES)[number]; openingDate: string; openingBalanceMinor: bigint };
export type UpdateAccountInput = z.infer<typeof updateAccount>;
export type ArchiveAccountInput = z.infer<typeof archiveAccount>;
export type CreateCategoryInput = z.infer<typeof createCategory>;
export type RenameCategoryInput = z.infer<typeof renameCategory>;
