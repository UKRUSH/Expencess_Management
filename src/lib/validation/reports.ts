/**
 * Report and export queries (spec §6, §11). The period is either explicit
 * (from + to) or a preset; the database re-checks it (start today or
 * earlier, end after start, at most ten years).
 */
import { z } from "zod";
import { DATE_RANGE_PRESETS } from "@/lib/dates";
import { localDate, uuid } from "@/lib/validation/common";

export const REPORT_KINDS = ["monthly", "category", "account", "annual"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export const REPORT_LABELS: Record<ReportKind, string> = {
  monthly: "Monthly summary",
  category: "Categories",
  account: "Account statement",
  annual: "Annual",
};

const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === "" || value === null ? undefined : value), schema.optional());

export const reportQuery = z
  .object({
    ledgerId: uuid,
    kind: z.enum(REPORT_KINDS, { message: "Unknown report." }),
    range: optional(z.enum(DATE_RANGE_PRESETS, { message: "Unknown period." })),
    from: optional(localDate),
    to: optional(localDate),
    accountId: optional(uuid),
    year: optional(z.coerce.number().int().min(1900).max(9999)),
  })
  .superRefine((value, ctx) => {
    if ((value.from === undefined) !== (value.to === undefined)) {
      ctx.addIssue({ code: "custom", path: [value.from === undefined ? "from" : "to"], message: "Send both from and to, or neither." });
    }
    if (value.kind === "account" && !value.accountId) {
      ctx.addIssue({ code: "custom", path: ["accountId"], message: "Choose an account." });
    }
  });

export type ReportQuery = z.infer<typeof reportQuery>;

export const EXPORT_KINDS = ["history", ...REPORT_KINDS] as const;
