import "server-only";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { cache } from "react";
import { auth } from "@/lib/auth/auth";
import type { CurrentUser } from "@/lib/auth/identity";
import { withDb } from "@/lib/db/transaction";

export { type CurrentUser, identityOf } from "@/lib/auth/identity";

/**
 * Data-access-layer entry point for "who is signed in" (spec §7).
 * Verifies the Auth.js cookie, then confirms in the DATABASE that the user is
 * still active and the cookie's session version is current: RLS returns the
 * row only in that case. Cached per request only (React cache), never across
 * requests, so revocation is immediate.
 */

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  // Request-time only: Auth.js may re-encrypt the session (random IV), which
  // must never be captured in a prerendered shell (Cache Components).
  await io();
  const session = await auth();
  const userId = session?.user?.id;
  const sessionVersion = session?.sessionVersion;
  if (!userId || typeof sessionVersion !== "number") return null;

  const rows = await withDb({ userId, sessionVersion }, (db) =>
    db.query<{ id: string; email: string; display_name: string; session_version: number }>(
      `select u.id, u.email, p.display_name, u.session_version
         from public.app_users u
         join public.profiles p on p.id = u.id
        where u.id = $1`,
      [userId],
    ),
  );
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name || row.email,
    sessionVersion: row.session_version,
  };
});

/** The signed-in user, or a redirect to /login. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}
