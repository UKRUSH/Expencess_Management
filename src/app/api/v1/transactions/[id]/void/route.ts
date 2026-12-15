import { z } from "zod";
import { apiRoute, jsonResponse, parseBody, UserFacingError } from "@/lib/api/handler";
import { voidTransaction } from "@/lib/finance/transactions";
import { uuid, version } from "@/lib/validation/common";

const voidBody = z.object({
  version,
  reason: z.string().transform((v) => v.trim()).pipe(z.string().min(1, { message: "Enter a reason." }).max(500)),
});

/** POST /api/v1/transactions/:id/void  { version, reason }: audited void; the entry is kept. */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async ({ request, user, context }) => {
  const id = uuid.safeParse((await context.params).id);
  if (!id.success) throw new UserFacingError({ kind: "not_found", status: 404, message: "Entry not found." });
  const body = await parseBody(request, voidBody);
  return jsonResponse({ data: await voidTransaction(user, { id: id.data, ...body }) });
});
