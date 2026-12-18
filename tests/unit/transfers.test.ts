import { describe, expect, it } from "vitest";
import { describeChanges, TRANSFER_FIELDS } from "@/lib/finance/audit";
import { fieldErrorsOf } from "@/lib/validation/common";
import {
  correctOpeningApi,
  correctOpeningForm,
  createTransferApi,
  createTransferForm,
  updateTransferApi,
  voidTransfer,
} from "@/lib/validation/transfers";

const IDS = {
  ledgerId: "11111111-1111-4111-8111-111111111111",
  clientRequestId: "44444444-4444-4444-8444-444444444444",
  fromAccountId: "22222222-2222-4222-8222-222222222222",
  toAccountId: "33333333-3333-4333-8333-333333333333",
};

describe("transfer schemas (spec §5)", () => {
  const base = { ...IDS, amount: "3,000.50", transferDate: "2026-12-15" };

  it("parses the amount exactly and treats blank notes as none", () => {
    expect(createTransferForm.parse({ ...base, notes: "   " })).toMatchObject({ amount: 300050n, notes: null });
    expect(createTransferForm.parse({ ...base, notes: " Deposit " }).notes).toBe("Deposit");
  });

  it("requires two different accounts, reported on the To field", () => {
    const result = createTransferForm.safeParse({ ...base, toAccountId: IDS.fromAccountId });
    expect(result.success).toBe(false);
    if (!result.success) expect(fieldErrorsOf(result.error)).toEqual({ toAccountId: "Choose two different accounts." });
  });

  it("rejects zero, negative and malformed amounts, bad dates and over-long notes", () => {
    for (const amount of ["0", "-1", "1.234", "abc"]) expect(createTransferForm.safeParse({ ...base, amount }).success).toBe(false);
    expect(createTransferForm.safeParse({ ...base, transferDate: "2026-02-30" }).success).toBe(false);
    expect(createTransferForm.safeParse({ ...base, notes: "x".repeat(2001) }).success).toBe(false);
    expect(createTransferForm.safeParse({ ...base, notes: "x".repeat(2000) }).success).toBe(true);
  });

  it("API bodies take integer minor units as strings and check the same rules", () => {
    const api = { ...IDS, amountMinor: "300050", transferDate: "2026-12-15" };
    expect(createTransferApi.parse(api)).toMatchObject({ amountMinor: 300050n, notes: null });
    expect(createTransferApi.safeParse({ ...api, amountMinor: "12.5" }).success).toBe(false);
    expect(createTransferApi.safeParse({ ...api, toAccountId: IDS.fromAccountId }).success).toBe(false);
    expect(updateTransferApi.safeParse({ ...api, version: 0 }).success).toBe(false);
    expect(updateTransferApi.parse({ ...api, version: 3 })).toMatchObject({ version: 3, amountMinor: 300050n });
  });

  it("voiding needs a trimmed, non-empty reason of at most 500 characters", () => {
    const v = { id: IDS.fromAccountId, version: "2" };
    expect(voidTransfer.parse({ ...v, reason: "  Entered twice " })).toMatchObject({ version: 2, reason: "Entered twice" });
    expect(voidTransfer.safeParse({ ...v, reason: "   " }).success).toBe(false);
    expect(voidTransfer.safeParse({ ...v, reason: "x".repeat(501) }).success).toBe(false);
  });
});

describe("opening correction schemas (spec §5)", () => {
  const base = { id: IDS.fromAccountId, version: "1", openingDate: "2026-11-01", reason: "Statement" };

  it("allows zero and negative opening balances, but needs a reason", () => {
    expect(correctOpeningForm.parse({ ...base, openingBalance: "-1,500" }).openingBalance).toBe(-150000n);
    expect(correctOpeningForm.parse({ ...base, openingBalance: "0" }).openingBalance).toBe(0n);
    const result = correctOpeningForm.safeParse({ ...base, openingBalance: "10", reason: " " });
    expect(result.success).toBe(false);
    if (!result.success) expect(Object.keys(fieldErrorsOf(result.error))).toEqual(["reason"]);
  });

  it("API form uses signed minor units", () => {
    expect(correctOpeningApi.parse({ version: 1, openingBalanceMinor: "-2500", openingDate: "2026-11-01", reason: "x" }))
      .toMatchObject({ openingBalanceMinor: -2500n });
  });
});

describe("transfer audit descriptions", () => {
  it("names accounts and formats amounts for each changed field", () => {
    const names = new Map([["a", "Cash"], ["b", "Bank"], ["c", "Building fund"]]);
    const before = { from_account_id: "a", to_account_id: "b", amount_minor: 100000, transfer_date: "2026-12-01", notes: null };
    const after = { ...before, to_account_id: "c", amount_minor: "120000" };
    const changes = describeChanges(before, after, names, TRANSFER_FIELDS);
    expect(changes.map((c) => c.field)).toEqual(["Amount", "To"]);
    expect(changes.find((c) => c.field === "To")).toMatchObject({ before: "Bank", after: "Building fund" });
  });
});
