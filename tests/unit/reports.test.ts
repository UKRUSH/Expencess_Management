import { describe, expect, it } from "vitest";
import { reportQuery } from "@/lib/validation/reports";

const LEDGER = "11111111-1111-4111-8111-111111111111";
const ACCOUNT = "22222222-2222-4222-8222-222222222222";

describe("report query (spec §11)", () => {
  it("accepts each kind with a preset, an explicit period or a year", () => {
    expect(reportQuery.parse({ ledgerId: LEDGER, kind: "monthly", range: "last-month" })).toMatchObject({ kind: "monthly", range: "last-month" });
    expect(reportQuery.parse({ ledgerId: LEDGER, kind: "category", from: "2024-02-01", to: "2024-02-29" })).toMatchObject({ from: "2024-02-01", to: "2024-02-29" });
    expect(reportQuery.parse({ ledgerId: LEDGER, kind: "annual", year: "2026" })).toMatchObject({ year: 2026 });
    expect(reportQuery.parse({ ledgerId: LEDGER, kind: "account", accountId: ACCOUNT, range: "" })).toMatchObject({ accountId: ACCOUNT, range: undefined });
  });

  it("refuses half a period, a statement without an account, bad dates and unknown kinds", () => {
    expect(reportQuery.safeParse({ ledgerId: LEDGER, kind: "monthly", from: "2026-11-01" }).success).toBe(false);
    expect(reportQuery.safeParse({ ledgerId: LEDGER, kind: "account" }).success).toBe(false);
    expect(reportQuery.safeParse({ ledgerId: LEDGER, kind: "monthly", from: "2025-02-29", to: "2025-03-01" }).success).toBe(false);
    expect(reportQuery.safeParse({ ledgerId: LEDGER, kind: "profit" }).success).toBe(false);
    expect(reportQuery.safeParse({ ledgerId: LEDGER, kind: "annual", year: "26.5" }).success).toBe(false);
    expect(reportQuery.safeParse({ kind: "monthly" }).success).toBe(false);
  });
});
