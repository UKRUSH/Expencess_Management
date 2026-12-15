import { apiRoute, jsonResponse, parseBody } from "@/lib/api/handler";
import { createTransaction } from "@/lib/finance/transactions";
import { createTransactionApi } from "@/lib/validation/transactions";

/**
 * POST /api/v1/transactions: record income or an expense (spec §11).
 * Idempotent on clientRequestId: 201 when created, 200 when an identical
 * request is replayed, 409 when the id was used for a different payload.
 * (GET with search and pagination arrives in Part 8.)
 */
export const POST = apiRoute(async ({ request, user }) => {
  const input = await parseBody(request, createTransactionApi);
  const { amountMinor, ...rest } = input;
  const result = await createTransaction(user, { ...rest, amountMinor });
  return jsonResponse({ data: result.record, replayed: result.replayed }, result.replayed ? 200 : 201);
});
