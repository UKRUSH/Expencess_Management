import { z } from "zod";
import { apiRoute, jsonResponse } from "@/lib/api/handler";
import { getLedgerBalances } from "@/lib/finance/balances";
import { localDate, uuid } from "@/lib/validation/common";

const query = z.object({ ledgerId: uuid, asOf: localDate.optional() });

/**
 * GET /api/v1/balances?ledgerId=&asOf=YYYY-MM-DD: every account's balance and
 * the ledger total at the end of a day (default today, Asia/Colombo). Derived
 * from posted records on every call; 404 for a ledger you can't see, 422 for
 * a future date.
 */
export const GET = apiRoute(async ({ request, user }) => {
  const params = new URL(request.url).searchParams;
  const { ledgerId, asOf } = query.parse({ ledgerId: params.get("ledgerId"), asOf: params.get("asOf") ?? undefined });
  return jsonResponse({ data: await getLedgerBalances(user, ledgerId, asOf) });
});
