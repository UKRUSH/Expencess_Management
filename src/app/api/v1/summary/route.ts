import { z } from "zod";
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { apiRoute, jsonResponse } from "@/lib/api/handler";
import { todayLocalDate } from "@/lib/dates";
import { getLedgerBalances } from "@/lib/finance/balances";
import { listHistory } from "@/lib/finance/history";
import { resolvePeriod } from "@/lib/finance/period";
import { getLedgerSummary } from "@/lib/finance/summary";
import { localDate, uuid } from "@/lib/validation/common";

const query = z.object({
  ledgerId: uuid,
  range: z.enum(["this-month", "last-month", "this-year"]).optional(),
  from: localDate.optional(),
  to: localDate.optional(),
});

/**
 * GET /api/v1/summary?ledgerId=&range=this-month|last-month|this-year  or  &from=&to=
 * Dashboard data (spec §3.2), all computed on the server: today's ledger and
 * account balances, the period summary (opening/closing balance, opening
 * movements, income, expense, net, trend, categories) and the five newest
 * records. 404 for a ledger you can't see; 422 for an invalid period.
 */
export const GET = apiRoute(async ({ request, user }) => {
  await enforceRateLimit(user, "summary");
  const params = new URL(request.url).searchParams;
  const input = query.parse({
    ledgerId: params.get("ledgerId"),
    range: params.get("range") ?? undefined,
    from: params.get("from") ?? undefined,
    to: params.get("to") ?? undefined,
  });
  const today = todayLocalDate();
  // An explicit from/to goes to the database as given, so invalid periods get a 422 with the field.
  const period = input.from && input.to ? { from: input.from, to: input.to } : resolvePeriod({ range: input.range }, today);
  const [summary, balances, recent] = await Promise.all([
    getLedgerSummary(user, input.ledgerId, period.from, period.to),
    getLedgerBalances(user, input.ledgerId),
    listHistory(user, input.ledgerId, {}, { limit: 5 }),
  ]);
  return jsonResponse({ data: { summary, balances, recent: recent.items } });
});
