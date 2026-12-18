import { apiRoute, jsonResponse, parseBody, UserFacingError } from "@/lib/api/handler";
import { getTransferDetail, updateTransfer } from "@/lib/finance/transfers";
import { uuid } from "@/lib/validation/common";
import { updateTransferApi } from "@/lib/validation/transfers";

const NOT_FOUND = new UserFacingError({ kind: "not_found", status: 404, message: "Transfer not found." });

/** GET /api/v1/transfers/:id: the transfer and its audit trail (404 if missing or not allowed). */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(async ({ user, context }) => {
  const id = uuid.safeParse((await context.params).id);
  if (!id.success) throw NOT_FOUND;
  const detail = await getTransferDetail(user, id.data);
  if (!detail) throw NOT_FOUND;
  return jsonResponse({ data: detail.transfer, audit: detail.audit });
});

/** PATCH /api/v1/transfers/:id: audited correction of every field, with the expected version (409 if stale). */
export const PATCH = apiRoute<{ params: Promise<{ id: string }> }>(async ({ request, user, context }) => {
  const id = uuid.safeParse((await context.params).id);
  if (!id.success) throw NOT_FOUND;
  const input = await parseBody(request, updateTransferApi);
  return jsonResponse({ data: await updateTransfer(user, { ...input, id: id.data }) });
});
