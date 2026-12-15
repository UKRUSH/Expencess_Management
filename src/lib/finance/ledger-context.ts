import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { type CurrentUser, requireUser } from "@/lib/auth/session";
import { chooseActiveLedger, listLedgers } from "@/lib/finance/setup";
import type { Ledger } from "@/types/domain";

/**
 * Which ledger the screens show (spec §3.2, §5). The last choice is remembered
 * per device in a cookie that holds only a ledger id. It is NEVER trusted:
 * the id is checked against the ledgers the database lets this user see
 * (RLS) on every request, falling back to the first open ledger.
 */
export const ACTIVE_LEDGER_COOKIE = "clergy-ledger.ledger";

export interface LedgerContext {
  user: CurrentUser;
  ledgers: Ledger[];
  active: Ledger | null;
}

export const getLedgerContext = cache(async (): Promise<LedgerContext> => {
  const user = await requireUser();
  const ledgers = await listLedgers(user);
  const remembered = (await cookies()).get(ACTIVE_LEDGER_COOKIE)?.value;
  return { user, ledgers, active: chooseActiveLedger(ledgers, remembered) };
});
