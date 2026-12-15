/**
 * Exact money handling (spec §10, §15).
 *
 * - Amounts are integer minor units (cents) held as `bigint`. LKR 1,250.50 = 125050n.
 * - Parsing uses string arithmetic only, never floating-point multiplication.
 * - Amounts cross JSON boundaries as decimal-integer strings ("125050").
 */
import { CURRENCY_CODE } from "@/lib/config/app";

export const MINOR_PER_MAJOR = 100n;

/**
 * Configured upper bound for a single amount: LKR 999,999,999,999.99.
 * Far below PostgreSQL bigint max, so it is safe for aggregation.
 */
export const MAX_AMOUNT_MINOR = 99_999_999_999_999n;

export type MoneyParseErrorCode =
  | "EMPTY"
  | "INVALID_FORMAT"
  | "TOO_MANY_DECIMALS"
  | "NEGATIVE_NOT_ALLOWED"
  | "ZERO_NOT_ALLOWED"
  | "TOO_LARGE";

export type MoneyParseResult =
  | { ok: true; minor: bigint }
  | { ok: false; code: MoneyParseErrorCode; message: string };

export interface ParseMoneyOptions {
  /** Signed values are allowed for opening balances only. Default false. */
  allowNegative?: boolean;
  /** Zero is rejected for transactions and transfers. Default false. */
  allowZero?: boolean;
  /** Maximum absolute value in minor units. Default MAX_AMOUNT_MINOR. */
  maxAbsMinor?: bigint;
}

const MESSAGES: Record<MoneyParseErrorCode, string> = {
  EMPTY: "Enter an amount.",
  INVALID_FORMAT: "Enter a number such as 1250 or 1,250.50.",
  TOO_MANY_DECIMALS: "Use at most two decimal places.",
  NEGATIVE_NOT_ALLOWED: "Enter an amount greater than zero.",
  ZERO_NOT_ALLOWED: "Enter an amount greater than zero.",
  TOO_LARGE: "This amount is larger than the allowed maximum.",
};

function fail(code: MoneyParseErrorCode): MoneyParseResult {
  return { ok: false, code, message: MESSAGES[code] };
}

// Plain digits ("1250") or correctly grouped thousands ("1,250"), optional
// fraction. ASCII digits only: no exponent, hex, Infinity or NaN.
const INTEGER_PART = /^(?:\d+|\d{1,3}(?:,\d{3})+)$/;
const FRACTION_PART = /^\d+$/;

/** Longest integer part we try to parse; anything longer is TOO_LARGE. */
const MAX_INTEGER_DIGITS = 18;

/**
 * Parse user-entered decimal text into minor units.
 * Accepts "1250", "1250.5", "1,250.50", "0.01"; with allowNegative, "-500".
 */
export function parseMoneyInput(
  raw: string,
  options: ParseMoneyOptions = {},
): MoneyParseResult {
  const {
    allowNegative = false,
    allowZero = false,
    maxAbsMinor = MAX_AMOUNT_MINOR,
  } = options;

  let text = raw.trim();
  if (text === "") return fail("EMPTY");

  let negative = false;
  if (text.startsWith("-")) {
    negative = true;
    text = text.slice(1);
  }

  const dot = text.indexOf(".");
  const integerText = dot === -1 ? text : text.slice(0, dot);
  const fractionText = dot === -1 ? "" : text.slice(dot + 1);

  if (!INTEGER_PART.test(integerText)) return fail("INVALID_FORMAT");
  if (dot !== -1) {
    if (!FRACTION_PART.test(fractionText)) return fail("INVALID_FORMAT");
    if (fractionText.length > 2) return fail("TOO_MANY_DECIMALS");
  }

  const digits = integerText.replaceAll(",", "").replace(/^0+(?=\d)/, "");
  if (digits.length > MAX_INTEGER_DIGITS) return fail("TOO_LARGE");

  const magnitude =
    BigInt(digits) * MINOR_PER_MAJOR + BigInt(fractionText.padEnd(2, "0"));

  if (magnitude > maxAbsMinor) return fail("TOO_LARGE");
  if (magnitude === 0n) {
    return allowZero ? { ok: true, minor: 0n } : fail("ZERO_NOT_ALLOWED");
  }
  if (negative && !allowNegative) return fail("NEGATIVE_NOT_ALLOWED");

  return { ok: true, minor: negative ? -magnitude : magnitude };
}

function abs(value: bigint): bigint {
  return value < 0n ? -value : value;
}

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** Plain decimal text for edit forms: 125050n -> "1250.50", -5n -> "-0.05". */
export function minorToDecimalString(minor: bigint): string {
  const magnitude = abs(minor);
  const major = magnitude / MINOR_PER_MAJOR;
  const cents = (magnitude % MINOR_PER_MAJOR).toString().padStart(2, "0");
  return `${minor < 0n ? "-" : ""}${major}.${cents}`;
}

export type SignDisplay = "auto" | "always" | "never";

export interface FormatMoneyOptions {
  /** "auto": minus for negatives only; "always": +/- (zero unsigned); "never": magnitude. */
  signDisplay?: SignDisplay;
  /** Prefix with the currency code. Default true. */
  showCurrency?: boolean;
}

/**
 * Display format from spec §15: `LKR 1,250.50`, negative `-LKR 1,250.50`.
 * Cents are never rounded away.
 */
export function formatMoney(
  minor: bigint,
  { signDisplay = "auto", showCurrency = true }: FormatMoneyOptions = {},
): string {
  const magnitude = abs(minor);
  const major = groupThousands((magnitude / MINOR_PER_MAJOR).toString());
  const cents = (magnitude % MINOR_PER_MAJOR).toString().padStart(2, "0");
  const body = `${showCurrency ? `${CURRENCY_CODE} ` : ""}${major}.${cents}`;

  let sign = "";
  if (signDisplay === "auto" && minor < 0n) sign = "-";
  if (signDisplay === "always" && minor !== 0n) sign = minor < 0n ? "-" : "+";
  return `${sign}${body}`;
}

export type FlowDirection = "income" | "expense";

/**
 * Signed amount for lists: income "+LKR 20,000.00", expense "-LKR 8,500.00".
 * Stored amounts are always positive; direction comes from the type (spec §4).
 */
export function formatFlowAmount(
  amountMinor: bigint,
  direction: FlowDirection,
): string {
  const signed = direction === "income" ? abs(amountMinor) : -abs(amountMinor);
  return formatMoney(signed, { signDisplay: "always" });
}

const JSON_MINOR_PATTERN = /^-?\d{1,19}$/;

/** Serialize minor units for JSON: 125050n -> "125050". */
export function minorToJson(minor: bigint): string {
  return minor.toString();
}

/**
 * Deserialize minor units from JSON. Accepts only an integer string, never a
 * JS number (which may already have lost precision). Returns null if invalid.
 */
export function minorFromJson(value: unknown): bigint | null {
  if (typeof value !== "string" || !JSON_MINOR_PATTERN.test(value)) return null;
  if (value === "-0") return 0n;
  return BigInt(value);
}
