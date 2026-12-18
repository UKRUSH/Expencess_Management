import "server-only";
import { type CurrentUser, identityOf } from "@/lib/auth/identity";
import { callApi, withDb } from "@/lib/db/transaction";

/**
 * Per-user limits for expensive endpoints (spec §14), enforced in the
 * database so they hold across every server instance. [requests, seconds].
 * Generous for a person using the app; tight enough to stop a runaway script.
 */
export const RATE_LIMITS = {
  export: [10, 60],
  report: [30, 60],
  summary: [60, 60],
  history: [120, 60],
} as const satisfies Record<string, readonly [number, number]>;

export type RateLimitBucket = keyof typeof RATE_LIMITS;

/** Counts one request; throws the database's CLR01 (HTTP 429 with Retry-After) when over the limit. */
export async function enforceRateLimit(user: CurrentUser, bucket: RateLimitBucket): Promise<void> {
  const [limit, seconds] = RATE_LIMITS[bucket];
  await withDb(identityOf(user), (db) => callApi(db, "consume_rate_limit", bucket, limit, seconds));
}
