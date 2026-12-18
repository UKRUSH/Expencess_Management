/**
 * Readable change lines for an entry's audit trail (spec §3.3 details,
 * §14 audit). Pure: before/after are the jsonb snapshots stored by api.*.
 */
import { formatLocalDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { toMinor } from "@/lib/finance/mappers";

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: "Cash",
  bank_transfer: "Bank transfer",
  cheque: "Cheque",
  other: "Other",
};

type Snapshot = Record<string, unknown> | null | undefined;

const EMPTY = "(none)";

export interface FieldRule {
  key: string;
  label: string;
  format: (value: unknown, accounts: ReadonlyMap<string, string>) => string;
}

const text = (value: unknown) => (value === null || value === undefined || value === "" ? EMPTY : String(value));

/** Income/expense fields people care about. */
export const TRANSACTION_FIELDS: FieldRule[] = [
  {
    key: "amount_minor",
    label: "Amount",
    format: (v) => (v === null || v === undefined ? EMPTY : formatMoney(toMinor(v as string | number))),
  },
  { key: "transaction_date", label: "Date", format: (v) => (typeof v === "string" ? formatLocalDate(v.slice(0, 10)) : EMPTY) },
  { key: "account_id", label: "Account", format: (v, accounts) => (typeof v === "string" ? accounts.get(v) ?? "Another account" : EMPTY) },
  { key: "category_name_snapshot", label: "Category", format: text },
  { key: "title", label: "Title", format: text },
  { key: "payment_method", label: "Payment method", format: (v) => (typeof v === "string" ? PAYMENT_METHOD_LABELS[v] ?? v : EMPTY) },
  { key: "reference", label: "Reference", format: text },
  { key: "notes", label: "Notes", format: text },
];

const accountName = (v: unknown, accounts: ReadonlyMap<string, string>) =>
  typeof v === "string" ? accounts.get(v) ?? "Another account" : EMPTY;

/** Transfer fields people care about. */
export const TRANSFER_FIELDS: FieldRule[] = [
  { key: "amount_minor", label: "Amount", format: (v) => (v === null || v === undefined ? EMPTY : formatMoney(toMinor(v as string | number))) },
  { key: "transfer_date", label: "Date", format: (v) => (typeof v === "string" ? formatLocalDate(v.slice(0, 10)) : EMPTY) },
  { key: "from_account_id", label: "From", format: accountName },
  { key: "to_account_id", label: "To", format: accountName },
  { key: "notes", label: "Notes", format: text },
];

/** Field-by-field differences between two snapshots (only fields people care about). */
export function describeChanges(
  before: Snapshot,
  after: Snapshot,
  accountNames: ReadonlyMap<string, string>,
  rules: FieldRule[] = TRANSACTION_FIELDS,
): { field: string; before: string; after: string }[] {
  if (!before || !after) return [];
  const changes: { field: string; before: string; after: string }[] = [];
  for (const rule of rules) {
    const a = before[rule.key] ?? null;
    const b = after[rule.key] ?? null;
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      changes.push({ field: rule.label, before: rule.format(a, accountNames), after: rule.format(b, accountNames) });
    }
  }
  return changes;
}

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  create: "Recorded",
  update: "Edited",
  void: "Voided",
  correct_opening: "Opening balance corrected",
};
