import { apiRoute, jsonResponse, parseBody, UserFacingError } from "@/lib/api/handler";
import { getTransactionDetail, updateTransaction } from "@/lib/finance/transactions";
import { uuid } from "@/lib/validation/common";
import { updateTransactionApi } from "@/lib/validation/transactions";

const NOT_FOUND = new UserFacingError({ kind: "not_found", status: 404, message: "Entry not found." });

/** GET /api/v1/transactions/:id: the entry and its audit trail (404 if missing or not allowed). */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(async ({ user, context }) => {
  const id = uuid.safeParse((await context.params).id);
  if (!id.success) throw NOT_FOUND;
  const detail = await getTransactionDetail(user, id.data);
  if (!detail) throw NOT_FOUND;
  return jsonResponse({ data: detail.transaction, audit: detail.audit });
});

/** PATCH /api/v1/transactions/:id: full replacement of the editable fields, with the expected version (409 if stale). */
export const PATCH = apiRoute<{ params: Promise<{ id: string }> }>(async ({ request, user, context }) => {
  const id = uuid.safeParse((await context.params).id);
  if (!id.success) throw NOT_FOUND;
  const input = await parseBody(request, updateTransactionApi);
  const record = await updateTransaction(user, { ...input, id: id.data });
  return jsonResponse({ data: record });
});
