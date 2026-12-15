import { z } from "zod";
import { apiRoute, jsonResponse, parseBody } from "@/lib/api/handler";
import { archiveCategory, renameCategory, unarchiveCategory } from "@/lib/finance/setup";
import { name, uuid, version } from "@/lib/validation/common";

const patchCategory = z.discriminatedUnion("action", [
  z.object({ action: z.literal("rename"), version, name }),
  z.object({ action: z.literal("archive"), version }),
  z.object({ action: z.literal("unarchive"), version }),
]);

/** PATCH /api/v1/categories/:id  { action: "rename" | "archive" | "unarchive", version, name? } */
export const PATCH = apiRoute<{ params: Promise<{ id: string }> }>(async ({ request, user, context }) => {
  const id = uuid.parse((await context.params).id);
  const body = await parseBody(request, patchCategory);
  const category =
    body.action === "rename"
      ? await renameCategory(user, { id, version: body.version, name: body.name })
      : body.action === "archive"
        ? await archiveCategory(user, { id, version: body.version })
        : await unarchiveCategory(user, { id, version: body.version });
  return jsonResponse({ data: category });
});
