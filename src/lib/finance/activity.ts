import "server-only";
import type { CurrentUser } from "@/lib/auth/identity";
import { listHistory } from "@/lib/finance/history";
import type { Activity } from "@/types/domain";

/**
 * Newest income, expenses and transfers together (spec §6: unified history,
 * transfers distinguished), newest first by date, creation time, then id.
 * A thin wrapper over the paginated history query.
 */
export async function listRecentActivity(user: CurrentUser, ledgerId: string, limit = 20): Promise<Activity[]> {
  return (await listHistory(user, ledgerId, {}, { limit })).items;
}
