import { enforceRateLimit } from "@/lib/api/rate-limit";
import { apiRoute, jsonResponse, UserFacingError } from "@/lib/api/handler";
import { ReportNotFoundError, runReport } from "@/lib/finance/reports";
import { listLedgers } from "@/lib/finance/setup";
import { reportQuery } from "@/lib/validation/reports";

/**
 * GET /api/v1/reports?ledgerId=&kind=monthly|category|account|annual
 *   &range=this-month|last-month|this-year  or  &from=&to=   (default: last month)
 *   &accountId=   (account statement)      &year=   (annual; default this year)
 * Server-computed reports (spec §6, §11). Each response states ledger,
 * currency, period and generation time, and keeps period totals apart from
 * as-of balances. Amounts are integer minor-unit strings. 404 for a ledger or
 * account you can't see; 422 for an invalid period.
 */
export const GET = apiRoute(async ({ request, user }) => {
  await enforceRateLimit(user, "report");
  const input = reportQuery.parse(Object.fromEntries(new URL(request.url).searchParams));
  const ledgers = (await listLedgers(user)).map((l) => ({ id: l.id, name: l.name }));
  try {
    return jsonResponse({ data: await runReport(user, ledgers, input) });
  } catch (error) {
    if (error instanceof ReportNotFoundError) throw new UserFacingError({ kind: "not_found", status: 404, message: "Not found." });
    throw error;
  }
});
