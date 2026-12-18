import { apiRoute, jsonResponse, parseBody } from "@/lib/api/handler";
import { createTransfer } from "@/lib/finance/transfers";
import { createTransferApi } from "@/lib/validation/transfers";

/**
 * POST /api/v1/transfers: move money between two accounts of one ledger (spec §5, §11).
 * Idempotent on clientRequestId: 201 created, 200 identical replay, 409 when
 * the id was used for a different payload.
 */
export const POST = apiRoute(async ({ request, user }) => {
  const input = await parseBody(request, createTransferApi);
  const result = await createTransfer(user, input);
  return jsonResponse({ data: result.record, replayed: result.replayed }, result.replayed ? 200 : 201);
});
