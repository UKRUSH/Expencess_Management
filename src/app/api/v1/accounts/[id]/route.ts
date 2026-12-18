import { z } from "zod";
import { apiRoute, jsonResponse, parseBody } from "@/lib/api/handler";
import { correctAccountOpening } from "@/lib/finance/balances";
import { archiveAccount, unarchiveAccount, updateAccount } from "@/lib/finance/setup";
import { flag, name, uuid, version } from "@/lib/validation/common";
import { accountType } from "@/lib/validation/setup";
import { correctOpeningApi } from "@/lib/validation/transfers";

const patchAccount = z.discriminatedUnion("action", [
  z.object({ action: z.literal("update"), version, name, type: accountType }),
  z.object({ action: z.literal("archive"), version, acknowledgeBalance: flag }),
  z.object({ action: z.literal("unarchive"), version }),
  correctOpeningApi.extend({ action: z.literal("correct_opening") }),
]);

/**
 * PATCH /api/v1/accounts/:id  { action: "update" | "archive" | "unarchive" | "correct_opening", version, ... }
 * The ledger is derived from the account itself and authorized in the database.
 * "correct_opening" { openingBalanceMinor, openingDate, reason } is audited (spec §5).
 */
export const PATCH = apiRoute<{ params: Promise<{ id: string }> }>(async ({ request, user, context }) => {
  const id = uuid.parse((await context.params).id);
  const body = await parseBody(request, patchAccount);
  let account;
  switch (body.action) {
    case "update":
      account = await updateAccount(user, { id, version: body.version, name: body.name, type: body.type });
      break;
    case "archive":
      account = await archiveAccount(user, { id, version: body.version, acknowledgeBalance: body.acknowledgeBalance });
      break;
    case "unarchive":
      account = await unarchiveAccount(user, { id, version: body.version });
      break;
    case "correct_opening":
      account = await correctAccountOpening(user, {
        id,
        version: body.version,
        openingBalanceMinor: body.openingBalanceMinor,
        openingDate: body.openingDate,
        reason: body.reason,
      });
      break;
  }
  return jsonResponse({ data: account });
});
