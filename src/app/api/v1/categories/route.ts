import { apiRoute, jsonResponse, parseBody, UserFacingError } from "@/lib/api/handler";
import { createCategory, listCategories, listLedgers } from "@/lib/finance/setup";
import { uuid } from "@/lib/validation/common";
import { categoryKind, createCategory as createCategorySchema } from "@/lib/validation/setup";

/** GET /api/v1/categories?ledgerId=&kind=: categories with usage counts. */
export const GET = apiRoute(async ({ request, user }) => {
  const params = new URL(request.url).searchParams;
  const ledgerId = uuid.parse(params.get("ledgerId"));
  const kind = params.get("kind") ? categoryKind.parse(params.get("kind")) : null;
  const ledgers = await listLedgers(user);
  if (!ledgers.some((l) => l.id === ledgerId)) {
    throw new UserFacingError({ kind: "not_found", status: 404, message: "Ledger not found." });
  }
  const categories = await listCategories(user, ledgerId);
  return jsonResponse({ data: kind ? categories.filter((c) => c.kind === kind) : categories });
});

/** POST /api/v1/categories: create (idempotent on clientRequestId). */
export const POST = apiRoute(async ({ request, user }) => {
  const input = await parseBody(request, createCategorySchema);
  const result = await createCategory(user, input);
  return jsonResponse({ data: result.record, replayed: result.replayed }, result.replayed ? 200 : 201);
});
