import { apiRoute, jsonResponse, parseBody, UserFacingError } from "@/lib/api/handler";
import { createAccount, listAccounts, listLedgers } from "@/lib/finance/setup";
import { uuid } from "@/lib/validation/common";
import { createAccountApi } from "@/lib/validation/setup";

/** GET /api/v1/accounts?ledgerId=: accounts of one authorized ledger (incl. archived). */
export const GET = apiRoute(async ({ request, user }) => {
  const ledgerId = uuid.parse(new URL(request.url).searchParams.get("ledgerId"));
  const ledgers = await listLedgers(user);
  if (!ledgers.some((l) => l.id === ledgerId)) {
    throw new UserFacingError({ kind: "not_found", status: 404, message: "Ledger not found." });
  }
  return jsonResponse({ data: await listAccounts(user, ledgerId) });
});

/** POST /api/v1/accounts: create (idempotent on clientRequestId; 201 new, 200 replay). */
export const POST = apiRoute(async ({ request, user }) => {
  const input = await parseBody(request, createAccountApi);
  const result = await createAccount(user, input);
  return jsonResponse({ data: result.record, replayed: result.replayed }, result.replayed ? 200 : 201);
});
