import { z } from "zod";
import { apiRoute, jsonResponse, parseBody } from "@/lib/api/handler";
import { archiveAccount, unarchiveAccount, updateAccount } from "@/lib/finance/setup";
import { flag, name, uuid, version } from "@/lib/validation/common";
import { accountType } from "@/lib/validation/setup";

const patchAccount = z.discriminatedUnion("action", [
  z.object({ action: z.literal("update"), version, name, type: accountType }),
  z.object({ action: z.literal("archive"), version, acknowledgeBalance: flag }),
  z.object({ action: z.literal("unarchive"), version }),
]);

/**
 * PATCH /api/v1/accounts/:id  { action: "update" | "archive" | "unarchive", version, ... }
 * The ledger is derived from the account itself and authorized in the database.
 * Opening balance/date corrections arrive in Part 7.
 */
export const PATCH = apiRoute<{ params: Promise<{ id: string }> }>(async ({ request, user, context }) => {
  const id = uuid.parse((await context.params).id);
  const body = await parseBody(request, patchAccount);
  const account =
    body.action === "update"
      ? await updateAccount(user, { id, version: body.version, name: body.name, type: body.type })
      : body.action === "archive"
        ? await archiveAccount(user, { id, version: body.version, acknowledgeBalance: body.acknowledgeBalance })
        : await unarchiveAccount(user, { id, version: body.version });
  return jsonResponse({ data: account });
});
