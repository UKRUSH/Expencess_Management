import { describe, expect, it } from "vitest";
import { describeChanges } from "@/lib/finance/audit";
import { fieldErrorsOf } from "@/lib/validation/common";
import { createTransactionApi, createTransactionForm, updateTransactionForm, voidTransaction } from "@/lib/validation/transactions";

const IDS = {
  ledgerId: "11111111-1111-4111-8111-111111111111",
  clientRequestId: "44444444-4444-4444-8444-444444444444",
  accountId: "22222222-2222-4222-8222-222222222222",
  categoryId: "33333333-3333-4333-8333-333333333333",
};

describe("entry form schema (spec §4)", () => {
  const base = { ...IDS, type: "expense", amount: "8,500", transactionDate: "2026-12-15" };

  it("parses the amount exactly and treats optional details as empty", () => {
    const parsed = createTransactionForm.parse({ ...base, title: "  ", notes: "", paymentMethod: "", reference: undefined });
    expect(parsed).toMatchObject({ amount: 850000n, title: null, notes: null, paymentMethod: null, reference: null });
  });

  it("trims details and accepts the known payment methods", () => {
    const parsed = createTransactionForm.parse({ ...base, title: "  Electricity bill ", paymentMethod: "bank_transfer", reference: " CEB-DEC " });
    expect(parsed).toMatchObject({ title: "Electricity bill", paymentMethod: "bank_transfer", reference: "CEB-DEC" });
  });

  it("rejects zero, negative and malformed amounts, bad dates, unknown types and methods", () => {
    const result = createTransactionForm.safeParse({ ...base, amount: "0", transactionDate: "15/12/2026", type: "transfer", paymentMethod: "crypto" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(Object.keys(fieldErrorsOf(result.error)).sort()).toEqual(["amount", "paymentMethod", "transactionDate", "type"]);
    }
    expect(createTransactionForm.safeParse({ ...base, amount: "-5" }).success).toBe(false);
    expect(createTransactionForm.safeParse({ ...base, amount: "1.234" }).success).toBe(false);
  });

  it("enforces the proposed length limits (title 120, notes 2,000, reference 120)", () => {
    expect(createTransactionForm.safeParse({ ...base, title: "x".repeat(121) }).success).toBe(false);
    expect(createTransactionForm.safeParse({ ...base, notes: "x".repeat(2001) }).success).toBe(false);
    expect(createTransactionForm.safeParse({ ...base, reference: "x".repeat(121) }).success).toBe(false);
    expect(createTransactionForm.safeParse({ ...base, title: "x".repeat(120), notes: "x".repeat(2000) }).success).toBe(true);
  });

  it("API takes integer minor strings only", () => {
    const api = { ...IDS, type: "income", transactionDate: "2026-12-15" };
    expect(createTransactionApi.parse({ ...api, amountMinor: "2000000" }).amountMinor).toBe(2000000n);
    expect(createTransactionApi.safeParse({ ...api, amountMinor: 20000 }).success).toBe(false);
    expect(createTransactionApi.safeParse({ ...api, amountMinor: "0" }).success).toBe(false);
  });

  it("edits need id and version; voids need a reason", () => {
    expect(updateTransactionForm.safeParse({ ...IDS, id: IDS.accountId, version: "2", amount: "1", transactionDate: "2026-12-15" }).success).toBe(true);
    expect(updateTransactionForm.safeParse({ ...IDS, amount: "1", transactionDate: "2026-12-15" }).success).toBe(false);
    expect(voidTransaction.safeParse({ id: IDS.accountId, version: 1, reason: "   " }).success).toBe(false);
    expect(voidTransaction.parse({ id: IDS.accountId, version: 1, reason: " Duplicate " }).reason).toBe("Duplicate");
  });
});

describe("audit change descriptions", () => {
  const accounts = new Map([["a1", "Parish cash fund"], ["a2", "Parish bank account"]]);

  it("lists only changed, meaningful fields in plain words", () => {
    const changes = describeChanges(
      { amount_minor: 850000, transaction_date: "2026-12-05", account_id: "a1", title: null, version: 1, updated_at: "x" },
      { amount_minor: 900000, transaction_date: "2026-12-06", account_id: "a2", title: "Electricity", version: 2, updated_at: "y" },
      accounts,
    );
    expect(changes).toEqual([
      { field: "Amount", before: "LKR 8,500.00", after: "LKR 9,000.00" },
      { field: "Date", before: "5 Dec 2026", after: "6 Dec 2026" },
      { field: "Account", before: "Parish cash fund", after: "Parish bank account" },
      { field: "Title", before: "(none)", after: "Electricity" },
    ]);
  });

  it("handles missing snapshots and unknown accounts", () => {
    expect(describeChanges(null, { amount_minor: 1 }, accounts)).toEqual([]);
    expect(describeChanges({ account_id: "a1" }, { account_id: "zz" }, accounts)).toEqual([
      { field: "Account", before: "Parish cash fund", after: "Another account" },
    ]);
  });
});
