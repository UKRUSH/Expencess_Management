import { describe, expect, it } from "vitest";
import { decodeCursor, encodeCursor, historyApiQuery, historyQuery, parseHistoryQuery } from "@/lib/validation/history";

const ACCOUNT = "22222222-2222-4222-8222-222222222222";
const CATEGORY = "33333333-3333-4333-8333-333333333333";
const LEDGER = "11111111-1111-4111-8111-111111111111";

describe("history page filters (spec §6)", () => {
  it("normalizes: empty values dropped, search trimmed, amounts exact", () => {
    expect(historyQuery.parse({ q: "  Sunday   offering ", type: "", min: "1,000", max: "2500.50", from: "2026-11-01" })).toEqual({
      q: "Sunday offering", minMinor: 100000n, maxMinor: 250050n, from: "2026-11-01",
    });
    expect(historyQuery.parse({})).toEqual({});
  });

  it("rejects bad dates, reversed ranges, unknown types and over-long searches", () => {
    expect(historyQuery.safeParse({ from: "2026-11-31" }).success).toBe(false);
    expect(historyQuery.safeParse({ from: "2026-11-30", to: "2026-11-01" }).success).toBe(false);
    expect(historyQuery.safeParse({ min: "500", max: "100" }).success).toBe(false);
    expect(historyQuery.safeParse({ type: "refund" }).success).toBe(false);
    expect(historyQuery.safeParse({ q: "x".repeat(101) }).success).toBe(false);
    expect(historyQuery.safeParse({ type: "transfer", categoryId: CATEGORY }).success).toBe(false);
  });

  it("a bad link keeps the valid filters and reports the ignored ones", () => {
    const result = parseHistoryQuery({ type: "income", from: "yesterday", accountId: ACCOUNT, min: "abc", extra: "x" });
    expect(result.filters).toEqual({ type: "income", accountId: ACCOUNT });
    expect(result.ignored.sort()).toEqual(["from", "min"]);
    expect(result.values).toEqual({ type: "income", accountId: ACCOUNT });
  });

  it("a reversed range drops the end date, not everything", () => {
    expect(parseHistoryQuery({ from: "2026-11-30", to: "2026-11-01" })).toMatchObject({ filters: { from: "2026-11-30" }, ignored: ["to"] });
  });
});

describe("history API query", () => {
  it("takes amounts as integer minor strings, a capped limit and the ledger", () => {
    expect(historyApiQuery.parse({ ledgerId: LEDGER, min: "100000", limit: "50" })).toEqual({
      ledgerId: LEDGER, cursor: undefined, limit: 50, filters: { minMinor: 100000n },
    });
    expect(historyApiQuery.parse({ ledgerId: LEDGER }).limit).toBe(25);
    expect(historyApiQuery.safeParse({ ledgerId: LEDGER, limit: "101" }).success).toBe(false);
    expect(historyApiQuery.safeParse({ ledgerId: LEDGER, min: "10.5" }).success).toBe(false);
    expect(historyApiQuery.safeParse({}).success).toBe(false);
  });
});

describe("history cursor", () => {
  const cursor = { date: "2026-11-18", createdAt: "2026-11-18T04:05:06.123456Z", id: ACCOUNT };

  it("round-trips and is opaque", () => {
    const encoded = encodeCursor(cursor);
    expect(encoded).not.toContain("2026");
    expect(decodeCursor(encoded)).toEqual(cursor);
  });

  it("rejects anything malformed", () => {
    const enc = (s: string) => Buffer.from(s).toString("base64url");
    for (const bad of [
      "", "abc", enc("2026-11-18|2026-11-18T04:05:06Z|" + ACCOUNT), enc("2026-02-30|2026-11-18T04:05:06.123456Z|" + ACCOUNT),
      enc("2026-11-18|2026-11-18T04:05:06.123456Z|not-a-uuid"), enc(`2026-11-18|2026-11-18T04:05:06.123456Z|${ACCOUNT}|x`),
    ]) {
      expect(decodeCursor(bad), bad).toBeNull();
    }
  });
});
