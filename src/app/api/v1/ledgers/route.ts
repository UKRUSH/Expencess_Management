import { apiRoute, jsonResponse } from "@/lib/api/handler";
import { listLedgers } from "@/lib/finance/setup";

/** GET /api/v1/ledgers: the ledgers this user may see (spec §11). */
export const GET = apiRoute(async ({ user }) => {
  return jsonResponse({ data: await listLedgers(user) });
});
