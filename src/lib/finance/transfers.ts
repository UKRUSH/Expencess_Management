import "server-only";
import { type CurrentUser, identityOf } from "@/lib/auth/identity";
import { callApi, type Db, withDb } from "@/lib/db/transaction";
import { describeChanges, TRANSFER_FIELDS } from "@/lib/finance/audit";
import { toMinor } from "@/lib/finance/mappers";
import type { CreateTransferInput, UpdateTransferInput } from "@/lib/validation/transfers";
import type { AccountOption, AuditEntry, Created, RecordStatus, Transfer } from "@/types/domain";

/**
 * Same-ledger transfers (spec §5): debit one account, credit another, never
 * income or expense. Reads under RLS; writes through the audited api.*
 * functions (idempotent create, versioned correction and void). Each written
 * row is re-read in the same database transaction.
 */

interface TransferRow {
  id: string;
  ledger_id: string;
  from_account_id: string;
  from_account_name: string;
  to_account_id: string;
  to_account_name: string;
  amount_minor: string;
  transfer_date: string;
  notes: string | null;
  status: string;
  void_reason: string | null;
  voided_at: Date | null;
  created_at: Date;
  updated_at: Date;
  version: number;
}

export const SELECT_TRANSFER = `
  select x.id, x.ledger_id, x.from_account_id, fa.name as from_account_name,
         x.to_account_id, ta.name as to_account_name, x.amount_minor,
         to_char(x.transfer_date, 'YYYY-MM-DD') as transfer_date, x.notes, x.status,
         x.void_reason, x.voided_at, x.created_at, x.updated_at, x.version
    from public.transfers x
    join public.accounts fa on fa.id = x.from_account_id
    join public.accounts ta on ta.id = x.to_account_id`;

export const toTransfer = (row: TransferRow): Transfer => ({
  id: row.id,
  ledgerId: row.ledger_id,
  fromAccountId: row.from_account_id,
  fromAccountName: row.from_account_name,
  toAccountId: row.to_account_id,
  toAccountName: row.to_account_name,
  amountMinor: toMinor(row.amount_minor),
  transferDate: row.transfer_date,
  notes: row.notes,
  status: row.status as RecordStatus,
  voidReason: row.void_reason,
  voidedAt: row.voided_at?.toISOString() ?? null,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
  version: row.version,
});

export type { TransferRow };

async function readTransfer(db: Db, id: string): Promise<Transfer | null> {
  const rows = await db.query<TransferRow>(`${SELECT_TRANSFER} where x.id = $1`, [id]);
  return rows[0] ? toTransfer(rows[0]) : null;
}

/** Accounts for the transfer form, with current balances; archived only if already used by this transfer. */
export async function getTransferFormData(
  user: CurrentUser,
  ledgerId: string,
  keep: string[] = [],
): Promise<AccountOption[]> {
  return withDb(identityOf(user), async (db) => {
    const accounts = await db.query<{ id: string; name: string; type: string; opening_date: string; archived: boolean }>(
      `select id, name, type, to_char(opening_date, 'YYYY-MM-DD') as opening_date, archived_at is not null as archived
         from public.accounts
        where ledger_id = $1 and (archived_at is null or id = any($2::uuid[]))
        order by lower(name)`,
      [ledgerId, keep],
    );
    const balances = await callApi<{ account_id: string; balance_minor: string }[]>(db, "account_balances", ledgerId);
    const balanceOf = new Map(balances.map((b) => [b.account_id, toMinor(b.balance_minor)]));
    return accounts.map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type as AccountOption["type"],
      openingDate: a.opening_date,
      balanceMinor: balanceOf.get(a.id) ?? 0n,
      archived: a.archived,
    }));
  });
}

export interface TransferDetail {
  transfer: Transfer;
  audit: AuditEntry[];
}

/** One transfer with its audit trail, or null if missing OR not visible (RLS). */
export async function getTransferDetail(user: CurrentUser, id: string): Promise<TransferDetail | null> {
  return withDb(identityOf(user), async (db) => {
    const transfer = await readTransfer(db, id);
    if (!transfer) return null;
    const accounts = await db.query<{ id: string; name: string }>(
      "select id, name from public.accounts where ledger_id = $1",
      [transfer.ledgerId],
    );
    const names = new Map(accounts.map((a) => [a.id, a.name]));
    const rows = await db.query<{
      id: string;
      action: string;
      actor_id: string | null;
      reason: string | null;
      before_data: Record<string, unknown> | null;
      after_data: Record<string, unknown> | null;
      created_at: Date;
    }>(
      `select a.id::text as id, a.action, a.actor_id, a.reason, a.before_data, a.after_data, a.created_at
         from public.audit_logs a
        where a.entity_type = 'transfer' and a.entity_id = $1
        order by a.id`,
      [id],
    );
    return {
      transfer,
      audit: rows.map((row) => ({
        id: row.id,
        action: row.action,
        createdAt: row.created_at.toISOString(),
        actor: row.actor_id === null ? "administrator" : row.actor_id === user.id ? "you" : "another user",
        reason: row.reason,
        changes: row.action === "update" ? describeChanges(row.before_data, row.after_data, names, TRANSFER_FIELDS) : [],
      })),
    };
  });
}

export async function createTransfer(user: CurrentUser, input: CreateTransferInput): Promise<Created<Transfer>> {
  return withDb(identityOf(user), async (db) => {
    const result = await callApi<{ record: { id: string }; replayed: boolean }>(
      db, "create_transfer", input.ledgerId, input.clientRequestId, input.fromAccountId, input.toAccountId,
      input.amountMinor.toString(), input.transferDate, input.notes,
    );
    const record = await readTransfer(db, result.record.id);
    if (!record) throw new Error("Created transfer is not readable");
    return { record, replayed: result.replayed };
  });
}

export async function updateTransfer(user: CurrentUser, input: UpdateTransferInput): Promise<Transfer> {
  return withDb(identityOf(user), async (db) => {
    await callApi(
      db, "update_transfer", input.id, input.version, input.fromAccountId, input.toAccountId,
      input.amountMinor.toString(), input.transferDate, input.notes,
    );
    const record = await readTransfer(db, input.id);
    if (!record) throw new Error("Updated transfer is not readable");
    return record;
  });
}

export async function voidTransfer(user: CurrentUser, input: { id: string; version: number; reason: string }): Promise<Transfer> {
  return withDb(identityOf(user), async (db) => {
    await callApi(db, "void_transfer", input.id, input.version, input.reason);
    const record = await readTransfer(db, input.id);
    if (!record) throw new Error("Voided transfer is not readable");
    return record;
  });
}
