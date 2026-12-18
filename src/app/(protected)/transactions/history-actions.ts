"use server";

import { getCurrentUser } from "@/lib/auth/session";
import { InvalidCursorError, listHistory } from "@/lib/finance/history";
import { parseHistoryQuery, PAGE_SIZE } from "@/lib/validation/history";
import type { HistoryPage } from "@/types/domain";

export type LoadMoreResult = { ok: true; page: HistoryPage } | { ok: false; message: string };

/**
 * "Load more" for History (spec §6). Re-verifies the session and re-parses
 * the filters; RLS limits rows to ledgers the user can read, so another
 * ledger's id simply returns nothing.
 */
export async function loadMoreHistoryAction(ledgerId: string, query: string, cursor: string): Promise<LoadMoreResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "Your session has ended. Please sign in again." };
  const { filters } = parseHistoryQuery(Object.fromEntries(new URLSearchParams(query)));
  try {
    return { ok: true, page: await listHistory(user, ledgerId, filters, { cursor, limit: PAGE_SIZE }) };
  } catch (error) {
    if (error instanceof InvalidCursorError) return { ok: false, message: "The list changed. Reload the page to continue." };
    return { ok: false, message: "Couldn't load more right now. Please try again." };
  }
}
