"use client";

import { Archive, Coins, Landmark, Pencil, Plus, RotateCcw, Wallet, type LucideIcon } from "lucide-react";
import { useActionState, useEffect, useState } from "react";
import {
  archiveAccountAction,
  createAccountAction,
  type SetupActionState,
  unarchiveAccountAction,
  updateAccountAction,
} from "@/app/(protected)/setup-actions";
import { AmountInput } from "@/components/forms/amount-input";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { Money } from "@/components/finance/money";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { formatLocalDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import type { Account, AccountType } from "@/types/domain";

const TYPES: Record<AccountType, { label: string; icon: LucideIcon }> = {
  cash: { label: "Cash", icon: Wallet },
  bank: { label: "Bank", icon: Landmark },
  other: { label: "Other", icon: Coins },
};

const IDLE: SetupActionState = { status: "idle" };

type Mode = { kind: "create"; requestId: string } | { kind: "edit"; account: Account } | { kind: "archive"; account: Account };

export function AccountsManager({
  ledgerId,
  accounts,
  today,
  readOnly,
}: {
  ledgerId: string;
  accounts: Account[];
  today: string;
  readOnly: boolean;
}) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Restore lives here, not in the row: a restored account moves to the active
  // list in the same refresh, which unmounts the archived row and its button.
  const [restoreState, restoreAction] = useActionState(unarchiveAccountAction, IDLE);
  const active = accounts.filter((a) => a.archivedAt === null);
  const archived = accounts.filter((a) => a.archivedAt !== null);

  useEffect(() => {
    if (restoreState.status === "success" || restoreState.status === "error") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- mirror the latest server result
      setNotice(restoreState.message ?? null);
    }
  }, [restoreState]);

  const done = (message?: string) => {
    setMode(null);
    if (message) setNotice(message);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="status" aria-live="polite" className="text-sm font-medium text-primary-text">
          {notice}
        </div>
        {readOnly ? null : (
          <Button onClick={() => { setNotice(null); setMode({ kind: "create", requestId: crypto.randomUUID() }); }}>
            <Plus aria-hidden="true" />
            Add account
          </Button>
        )}
      </div>

      {active.length === 0 ? (
        <Card className="p-6 text-center text-muted-foreground">
          No accounts yet. Add the cash box or bank account this ledger uses.
        </Card>
      ) : (
        <Card>
          <ul className="divide-y divide-border">
            {active.map((account) => (
              <AccountRow
                key={account.id}
                account={account}
                readOnly={readOnly}
                onEdit={() => { setNotice(null); setMode({ kind: "edit", account }); }}
                onArchive={() => { setNotice(null); setMode({ kind: "archive", account }); }}
              />
            ))}
          </ul>
        </Card>
      )}

      {archived.length > 0 ? (
        <details className="group">
          <summary className="flex h-11 cursor-pointer items-center text-sm font-semibold text-primary-text">
            Archived accounts ({archived.length})
          </summary>
          <p className="mb-3 text-sm text-muted-foreground">
            Archived accounts can&apos;t take new entries but still count in history and totals.
          </p>
          <Card>
            <ul className="divide-y divide-border">
              {archived.map((account) => (
                <AccountRow key={account.id} account={account} readOnly={readOnly} restoreAction={restoreAction} />
              ))}
            </ul>
          </Card>
        </details>
      ) : null}

      <Dialog
        open={mode?.kind === "create"}
        onClose={() => setMode(null)}
        title="Add account"
        description="A cash box, bank account or other place this ledger's money is kept."
      >
        {mode?.kind === "create" ? (
          <CreateAccountForm key={mode.requestId} ledgerId={ledgerId} requestId={mode.requestId} today={today} onDone={done} />
        ) : null}
      </Dialog>

      <Dialog open={mode?.kind === "edit"} onClose={() => setMode(null)} title="Edit account">
        {mode?.kind === "edit" ? <EditAccountForm key={mode.account.id} account={mode.account} onDone={done} /> : null}
      </Dialog>

      <Dialog
        open={mode?.kind === "archive"}
        onClose={() => setMode(null)}
        title={mode?.kind === "archive" ? `Archive ${mode.account.name}?` : "Archive account"}
        description="It stays in history and reports, but can't be used for new entries. You can restore it later."
      >
        {mode?.kind === "archive" ? <ArchiveAccountForm key={mode.account.id} account={mode.account} onDone={done} /> : null}
      </Dialog>
    </div>
  );
}

function AccountRow({
  account,
  readOnly,
  onEdit,
  onArchive,
  restoreAction,
}: {
  account: Account;
  readOnly: boolean;
  onEdit?: () => void;
  onArchive?: () => void;
  restoreAction?: (formData: FormData) => void;
}) {
  const { label, icon: Icon } = TYPES[account.type];
  return (
    <li className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:gap-4 sm:px-5">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-primary-text">
          <Icon className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="truncate font-semibold">{account.name}</p>
          <p className="text-sm text-muted-foreground">
            {label} · opened {formatLocalDate(account.openingDate)} with{" "}
            <Money minor={account.openingBalanceMinor} className="text-foreground" />
          </p>
        </div>
      </div>
      {readOnly ? null : account.archivedAt === null ? (
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={onEdit} aria-label={`Edit ${account.name}`}>
            <Pencil aria-hidden="true" className="size-4" />
            Edit
          </Button>
          <Button variant="ghost" size="sm" onClick={onArchive} aria-label={`Archive ${account.name}`}>
            <Archive aria-hidden="true" className="size-4" />
            Archive
          </Button>
        </div>
      ) : (
        <form action={restoreAction}>
          <input type="hidden" name="id" value={account.id} />
          <input type="hidden" name="version" value={account.version} />
          <SubmitButton variant="outline" size="sm" pendingLabel="Restoring…" aria-label={`Restore ${account.name}`}>
            <RotateCcw aria-hidden="true" className="size-4" />
            Restore
          </SubmitButton>
        </form>
      )}
    </li>
  );
}

function CreateAccountForm({
  ledgerId,
  requestId,
  today,
  onDone,
}: {
  ledgerId: string;
  requestId: string;
  today: string;
  onDone: (message?: string) => void;
}) {
  const [state, action] = useActionState(createAccountAction, IDLE);
  const errors = state.fieldErrors ?? {};
  useEffect(() => {
    if (state.status === "success") onDone(state.message);
  }, [state, onDone]);

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <FormMessage error={state.status === "error" && !state.fieldErrors ? state.message : null} />
      <input type="hidden" name="ledgerId" value={ledgerId} />
      <input type="hidden" name="clientRequestId" value={requestId} />
      <div className="flex flex-col gap-2">
        <Label htmlFor="account-name">Name</Label>
        <Input id="account-name" name="name" required maxLength={80} placeholder="e.g. Parish cash box"
          aria-invalid={errors.name ? true : undefined} aria-describedby={errors.name ? "account-name-error" : undefined} />
        <FieldError id="account-name-error" message={errors.name} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="account-type">Type</Label>
        <Select id="account-type" name="type" defaultValue="cash">
          <option value="cash">Cash</option>
          <option value="bank">Bank</option>
          <option value="other">Other</option>
        </Select>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="account-opening">Opening balance</Label>
        <AmountInput id="account-opening" name="openingBalance" defaultValue="0" errorId="account-opening-error"
          parseOptions={{ allowNegative: true, allowZero: true }} serverError={errors.openingBalance} />
        <p className="text-sm text-muted-foreground">The amount in it on the opening date. Use a minus sign if it was overdrawn.</p>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="account-date">Opening date</Label>
        <Input id="account-date" name="openingDate" type="date" required defaultValue={today} max={today}
          aria-invalid={errors.openingDate ? true : undefined} aria-describedby={errors.openingDate ? "account-date-error" : undefined} />
        <FieldError id="account-date-error" message={errors.openingDate} />
      </div>
      <SubmitButton pendingLabel="Saving…">Add account</SubmitButton>
    </form>
  );
}

function EditAccountForm({ account, onDone }: { account: Account; onDone: (message?: string) => void }) {
  const [state, action] = useActionState(updateAccountAction, IDLE);
  const errors = state.fieldErrors ?? {};
  useEffect(() => {
    if (state.status === "success") onDone(state.message);
  }, [state, onDone]);

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <FormMessage error={state.status === "error" && !state.fieldErrors ? state.message : null} />
      <input type="hidden" name="id" value={account.id} />
      <input type="hidden" name="version" value={account.version} />
      <div className="flex flex-col gap-2">
        <Label htmlFor="edit-account-name">Name</Label>
        <Input id="edit-account-name" name="name" required maxLength={80} defaultValue={account.name}
          aria-invalid={errors.name ? true : undefined} aria-describedby={errors.name ? "edit-account-name-error" : undefined} />
        <FieldError id="edit-account-name-error" message={errors.name} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="edit-account-type">Type</Label>
        <Select id="edit-account-type" name="type" defaultValue={account.type}>
          <option value="cash">Cash</option>
          <option value="bank">Bank</option>
          <option value="other">Other</option>
        </Select>
      </div>
      <p className="text-sm text-muted-foreground">
        Opening balance {formatMoney(account.openingBalanceMinor)} on {formatLocalDate(account.openingDate)}.
        Corrections to it are recorded with a reason (coming with balances).
      </p>
      <SubmitButton pendingLabel="Saving…">Save</SubmitButton>
    </form>
  );
}

function ArchiveAccountForm({ account, onDone }: { account: Account; onDone: (message?: string) => void }) {
  const [state, action] = useActionState(archiveAccountAction, IDLE);
  useEffect(() => {
    if (state.status === "success") onDone(state.message);
  }, [state, onDone]);
  const confirming = state.status === "confirm";

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="id" value={account.id} />
      <input type="hidden" name="version" value={account.version} />
      {confirming ? (
        <>
          <input type="hidden" name="acknowledgeBalance" value="true" />
          <FormMessage
            error={`${account.name} still holds ${state.balanceMinor ? formatMoney(BigInt(state.balanceMinor)) : "money"}. Archiving does not move or write off that amount; it keeps counting in your totals. Archive anyway?`}
          />
        </>
      ) : (
        <FormMessage error={state.status === "error" ? state.message : null} />
      )}
      <SubmitButton variant={confirming ? "destructive" : "default"} pendingLabel="Archiving…">
        {confirming ? "Archive anyway" : "Archive account"}
      </SubmitButton>
    </form>
  );
}
