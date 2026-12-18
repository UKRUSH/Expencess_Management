import "server-only";
import { type CurrentUser, identityOf } from "@/lib/auth/identity";
import { callApi, withDb } from "@/lib/db/transaction";
import { type AccountRow, toAccount, toMinor } from "@/lib/finance/mappers";
import type { Account, LedgerBalances } from "@/types/domain";

/**
 * Balance engine access (spec §5). The database computes balances from
 * posted records (api.ledger_balances); the app never stores a balance.
 */

/** Every account's balance and the ledger total as of a date (default today, Asia/Colombo). */
export async function getLedgerBalances(user: CurrentUser, ledgerId: string, asOf?: string): Promise<LedgerBalances> {
  const result = await withDb(identityOf(user), (db) =>
    callApi<{ as_of: string; total_minor: string; accounts: { account_id: string; opened: boolean; balance_minor: string }[] }>(
      db, "ledger_balances", ledgerId, asOf ?? null,
    ),
  );
  return {
    asOf: result.as_of,
    totalMinor: toMinor(result.total_minor),
    accounts: result.accounts.map((a) => ({ accountId: a.account_id, opened: a.opened, balanceMinor: toMinor(a.balance_minor) })),
  };
}

/**
 * Audited correction of an account's opening balance and/or date (spec §5).
 * The database refuses a date after the account's first posted entry.
 */
export async function correctAccountOpening(
  user: CurrentUser,
  input: { id: string; version: number; openingBalanceMinor: bigint; openingDate: string; reason: string },
): Promise<Account> {
  const row = await withDb(identityOf(user), (db) =>
    callApi<AccountRow>(
      db, "correct_account_opening", input.id, input.version, input.openingBalanceMinor.toString(), input.openingDate, input.reason,
    ),
  );
  return toAccount(row);
}
