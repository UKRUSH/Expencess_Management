import { apiRoute, jsonResponse, parseBody, UserFacingError } from "@/lib/api/handler";
import { voidTransfer } from "@/lib/finance/transfers";
import { uuid } from "@/lib/validation/common";
import { voidTransfer as voidTransferSchema } from "@/lib/validation/transfers";

const voidBody = voidTransferSchema.omit({ id: true });

/** POST /api/v1/transfers/:id/void  { version, reason }: audited void; both balances are restored. */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async ({ request, user, context }) => {
  const id = uuid.safeParse((await context.params).id);
  if (!id.success) throw new UserFacingError({ kind: "not_found", status: 404, message: "Transfer not found." });
  const body = await parseBody(request, voidBody);
  return jsonResponse({ data: await voidTransfer(user, { id: id.data, ...body }) });
});
