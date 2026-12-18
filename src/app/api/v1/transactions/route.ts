import { enforceRateLimit } from "@/lib/api/rate-limit";
import { apiRoute, jsonResponse, parseBody, UserFacingError } from "@/lib/api/handler";
import { historyTotals, InvalidCursorError, listHistory } from "@/lib/finance/history";
import { listLedgers } from "@/lib/finance/setup";
import { createTransaction } from "@/lib/finance/transactions";
import { historyApiQuery } from "@/lib/validation/history";
import { createTransactionApi } from "@/lib/validation/transactions";

/**
 * GET /api/v1/transactions?ledgerId=&q=&type=&accountId=&categoryId=&status=&from=&to=&min=&max=&cursor=&limit=
 * Unified history (spec §6): entries and transfers, newest first by (date,
 * created_at, id). Amounts filter as integer minor strings. limit 1-100
 * (default 25). The first page (no cursor) also returns totals over the
 * whole filtered set. 404 for a ledger you can't see; 400 for a bad cursor.
 */
export const GET = apiRoute(async ({ request, user }) => {
  await enforceRateLimit(user, "history");
  const raw = Object.fromEntries(new URL(request.url).searchParams);
  const { ledgerId, cursor, limit, filters } = historyApiQuery.parse(raw);
  if (!(await listLedgers(user)).some((l) => l.id === ledgerId)) {
    throw new UserFacingError({ kind: "not_found", status: 404, message: "Ledger not found." });
  }
  try {
    const page = await listHistory(user, ledgerId, filters, { cursor, limit });
    const totals = cursor ? undefined : await historyTotals(user, ledgerId, filters);
    return jsonResponse({ data: page.items, nextCursor: page.nextCursor, ...(totals ? { totals } : {}) });
  } catch (error) {
    if (error instanceof InvalidCursorError) throw new UserFacingError({ kind: "validation", status: 400, message: "Invalid cursor." });
    throw error;
  }
});

/**
 * POST /api/v1/transactions: record income or an expense (spec §11).
 * Idempotent on clientRequestId: 201 when created, 200 when an identical
 * request is replayed, 409 when the id was used for a different payload.
 */
export const POST = apiRoute(async ({ request, user }) => {
  const input = await parseBody(request, createTransactionApi);
  const { amountMinor, ...rest } = input;
  const result = await createTransaction(user, { ...rest, amountMinor });
  return jsonResponse({ data: result.record, replayed: result.replayed }, result.replayed ? 200 : 201);
});
