import type { DbIdentity } from "@/lib/db/transaction";

/**
 * The verified, signed-in user as services see it. Framework-free on purpose:
 * services depend on this shape, never on the auth library itself.
 * Produced only by getCurrentUser()/requireUser() in lib/auth/session.ts.
 */
export interface CurrentUser {
  id: string;
  email: string;
  displayName: string;
  sessionVersion: number;
}

export function identityOf(user: CurrentUser): DbIdentity {
  return { userId: user.id, sessionVersion: user.sessionVersion };
}
