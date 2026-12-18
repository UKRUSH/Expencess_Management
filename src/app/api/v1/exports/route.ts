import { z } from "zod";
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { apiRoute, UserFacingError } from "@/lib/api/handler";
import { NO_STORE } from "@/lib/api/respond";
import { formatLocalDate } from "@/lib/dates";
import { type CsvFile, historyCsv, reportCsv } from "@/lib/finance/exports";
import { ExportTooLargeError } from "@/lib/finance/history";
import { reportPdf } from "@/lib/finance/report-pdf";
import { ReportNotFoundError, runReport } from "@/lib/finance/reports";
import { listAccounts, listCategories, listLedgers } from "@/lib/finance/setup";
import { formatMoney } from "@/lib/money";
import { type HistoryFilters, historyApiQuery } from "@/lib/validation/history";
import { reportQuery } from "@/lib/validation/reports";

const exportQuery = z.object({
  format: z.enum(["csv", "pdf"], { message: "format must be csv or pdf." }),
  kind: z.enum(["history", "monthly", "category", "account", "annual"]).default("history"),
});

/** Human-readable description of history filters for the CSV metadata. */
async function describe(filters: HistoryFilters, names: { accounts: Map<string, string>; categories: Map<string, string> }) {
  const parts: string[] = [];
  if (filters.q) parts.push(`Search: "${filters.q}"`);
  if (filters.type) parts.push(`Type: ${{ income: "Income", expense: "Expenses", transfer: "Transfers" }[filters.type]}`);
  if (filters.accountId) parts.push(`Account: ${names.accounts.get(filters.accountId) ?? filters.accountId}`);
  if (filters.categoryId) parts.push(`Category: ${names.categories.get(filters.categoryId) ?? filters.categoryId}`);
  if (filters.status) parts.push(`Status: ${filters.status === "void" ? "Void only" : "Posted only"}`);
  if (filters.from) parts.push(`From: ${formatLocalDate(filters.from)}`);
  if (filters.to) parts.push(`To: ${formatLocalDate(filters.to)}`);
  if (filters.minMinor !== undefined) parts.push(`At least: ${formatMoney(filters.minMinor)}`);
  if (filters.maxMinor !== undefined) parts.push(`At most: ${formatMoney(filters.maxMinor)}`);
  return parts.join("; ");
}

/**
 * GET /api/v1/exports?ledgerId=&format=csv|pdf&kind=history|monthly|category|account|annual&...
 *   history: the same filters as GET /api/v1/transactions (amounts as minor strings)
 *   reports: the same parameters as GET /api/v1/reports
 * format=csv: a downloadable CSV of the ENTIRE filtered dataset (never just a
 * page), with a metadata header, exact numeric amounts and formula-injection-
 * safe text (spec §6, §14). At most 20,000 records (422 above that).
 * format=pdf: a printable A4 PDF of a report (not history), with the same
 * figures as the CSV. Never cached.
 */
export const GET = apiRoute(async ({ request, user }) => {
  await enforceRateLimit(user, "export");
  const raw = Object.fromEntries(new URL(request.url).searchParams);
  const { kind, format } = exportQuery.parse(raw);
  if (format === "pdf" && kind === "history") {
    throw new UserFacingError({ kind: "validation", status: 422, message: "PDF is available for reports. Use format=csv for history." });
  }
  const ledgers = (await listLedgers(user)).map((l) => ({ id: l.id, name: l.name }));
  const notFound = () => new UserFacingError({ kind: "not_found", status: 404, message: "Not found." });

  let file: CsvFile;
  try {
    if (format === "pdf") {
      const { filename, pdf } = await reportPdf(await runReport(user, ledgers, reportQuery.parse({ ...raw, kind })));
      return new Response(pdf as BodyInit, {
        status: 200,
        headers: {
          ...NO_STORE,
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${filename}"`,
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    if (kind === "history") {
      const { ledgerId, filters } = historyApiQuery.parse(raw);
      const ledger = ledgers.find((l) => l.id === ledgerId);
      if (!ledger) throw notFound();
      const [accounts, categories] = await Promise.all([listAccounts(user, ledgerId), listCategories(user, ledgerId)]);
      const description = await describe(filters, {
        accounts: new Map(accounts.map((a) => [a.id, a.name])),
        categories: new Map(categories.map((c) => [c.id, c.name])),
      });
      file = await historyCsv(user, ledger, filters, description);
    } else {
      file = reportCsv(await runReport(user, ledgers, reportQuery.parse({ ...raw, kind })));
    }
  } catch (error) {
    if (error instanceof ReportNotFoundError) throw notFound();
    if (error instanceof ExportTooLargeError) throw new UserFacingError({ kind: "validation", status: 422, message: error.message });
    throw error;
  }

  return new Response(file.csv, {
    status: 200,
    headers: {
      ...NO_STORE,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${file.filename}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
});
