import { describe, expect, it } from "vitest";
import { isSameOrigin, MAX_JSON_BYTES, readJsonBody } from "@/lib/api/guard";
import { errorResponse, jsonResponse, toJson } from "@/lib/api/respond";
import { fieldErrorsOf } from "@/lib/validation/common";
import { archiveAccount, createAccountApi, createAccountForm, createCategory, updateAccount } from "@/lib/validation/setup";

const LEDGER = "11111111-1111-4111-8111-111111111111";
const REQUEST = "44444444-4444-4444-8444-444444444444";

describe("createAccountForm (decimal text from people)", () => {
  const base = { ledgerId: LEDGER, clientRequestId: REQUEST, name: "  Parish   cash box ", type: "cash", openingDate: "2026-10-01" };

  it("normalizes the name and parses the opening balance exactly", () => {
    const parsed = createAccountForm.parse({ ...base, openingBalance: "1,250.50" });
    expect(parsed).toMatchObject({ name: "Parish cash box", openingBalance: 125050n });
  });

  it("allows zero and negative opening balances (spec §5)", () => {
    expect(createAccountForm.parse({ ...base, openingBalance: "0" }).openingBalance).toBe(0n);
    expect(createAccountForm.parse({ ...base, openingBalance: "-500" }).openingBalance).toBe(-50000n);
  });

  it("reports field errors in plain language", () => {
    const result = createAccountForm.safeParse({ ...base, name: "  ", type: "credit", openingBalance: "1e5", openingDate: "2026-02-30" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrorsOf(result.error)).toEqual({
        name: "Enter a name.",
        type: "Choose cash, bank or other.",
        openingBalance: "Enter a number such as 1250 or 1,250.50.",
        openingDate: "Enter a valid date.",
      });
    }
  });

  it("rejects ids that are not UUIDs", () => {
    expect(createAccountForm.safeParse({ ...base, openingBalance: "1", ledgerId: "1 or 1=1" }).success).toBe(false);
  });
});

describe("createAccountApi (integer minor-unit strings, spec §10/§11)", () => {
  const base = { ledgerId: LEDGER, clientRequestId: REQUEST, name: "Bank", type: "bank", openingDate: "2026-10-01" };

  it("accepts integer strings, including negative and zero", () => {
    expect(createAccountApi.parse({ ...base, openingBalanceMinor: "125050" }).openingBalanceMinor).toBe(125050n);
    expect(createAccountApi.parse({ ...base, openingBalanceMinor: "-1" }).openingBalanceMinor).toBe(-1n);
    expect(createAccountApi.parse({ ...base, openingBalanceMinor: "0" }).openingBalanceMinor).toBe(0n);
  });

  it("rejects JS numbers, decimals and out-of-range values", () => {
    for (const bad of [125050, "1250.50", "1e5", "100000000000000", ""]) {
      expect(createAccountApi.safeParse({ ...base, openingBalanceMinor: bad }).success, String(bad)).toBe(false);
    }
  });
});

describe("other setup schemas", () => {
  it("coerces versions from forms and booleans from checkboxes", () => {
    expect(updateAccount.parse({ id: LEDGER, version: "3", name: "Cash", type: "cash" }).version).toBe(3);
    expect(archiveAccount.parse({ id: LEDGER, version: 1, acknowledgeBalance: "true" }).acknowledgeBalance).toBe(true);
    expect(archiveAccount.parse({ id: LEDGER, version: 1 }).acknowledgeBalance).toBe(false);
    expect(updateAccount.safeParse({ id: LEDGER, version: "0", name: "Cash", type: "cash" }).success).toBe(false);
  });

  it("limits category names to 80 characters and two kinds", () => {
    const base = { ledgerId: LEDGER, clientRequestId: REQUEST };
    expect(createCategory.safeParse({ ...base, name: "x".repeat(81), kind: "income" }).success).toBe(false);
    expect(createCategory.safeParse({ ...base, name: "Gifts", kind: "transfer" }).success).toBe(false);
    expect(createCategory.parse({ ...base, name: " Gifts ", kind: "income" }).name).toBe("Gifts");
  });
});

describe("API responses", () => {
  it("serialize bigint as integer strings, never numbers", () => {
    expect(toJson({ amount: 9007199254740993n })).toBe('{"amount":"9007199254740993"}');
  });

  it("are never cacheable", async () => {
    const response = jsonResponse({ data: [] });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-type")).toContain("application/json");
  });

  it("use the stable error shape with field errors and Retry-After", async () => {
    const response = errorResponse({ kind: "validation", status: 422, message: "Please check.", field: "name" });
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: { code: "VALIDATION_FAILED", message: "Please check.", fieldErrors: { name: "Please check." } } });
    const limited = errorResponse({ kind: "rate_limited", status: 429, message: "Wait.", retryAfterSeconds: 60 });
    expect(limited.headers.get("retry-after")).toBe("60");
  });
});

describe("request guards", () => {
  const post = (headers: Record<string, string>, body = "{}") =>
    new Request("https://ledger.example/api/v1/accounts", { method: "POST", headers, body });

  it("accepts same-origin requests and refuses cross-site ones", () => {
    expect(isSameOrigin(post({ origin: "https://ledger.example" }))).toBe(true);
    expect(isSameOrigin(post({ origin: "https://evil.example" }))).toBe(false);
    expect(isSameOrigin(post({ "sec-fetch-site": "same-origin" }))).toBe(true);
    expect(isSameOrigin(post({ "sec-fetch-site": "cross-site" }))).toBe(false);
    expect(isSameOrigin(post({}))).toBe(false);
    expect(isSameOrigin(post({ origin: "https://app.example" }), ["https://app.example"])).toBe(true);
  });

  it("reads JSON bodies with a content type and size limit", async () => {
    expect(await readJsonBody(post({ "content-type": "application/json" }, '{"a":1}'))).toEqual({ ok: true, value: { a: 1 } });
    expect((await readJsonBody(post({ "content-type": "text/plain" }, "{}"))).ok).toBe(false);
    expect((await readJsonBody(post({ "content-type": "application/json" }, "{oops"))).ok).toBe(false);
    const big = `{"a":"${"x".repeat(MAX_JSON_BYTES)}"}`;
    expect(await readJsonBody(post({ "content-type": "application/json" }, big))).toEqual({ ok: false, message: "Request body is too large." });
  });
});
