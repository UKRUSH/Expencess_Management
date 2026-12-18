"use client";

import { Archive, ArrowLeftRight, ChevronDown, Coins, Landmark, Pencil, Plus, RotateCcw, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import {
  archiveAccountAction,
  correctOpeningAction,
  createAccountAction,
  type SetupActionState,
  unarchiveAccountAction,
  updateAccountAction,
} from "@/app/(protected)/setup-actions";
import { AmountInput } from "@/components/forms/amount-input";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { Money } from "@/components/finance/money";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatLocalDate } from "@/lib/dates";
import { useField } from "@/lib/hooks/use-field";
import { formatMoney, minorToDecimalString } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { Account, AccountBalance, AccountType } from "@/types/domain";

const TYPES: Record<AccountType, { label: string; icon: LucideIcon }> = {
  cash: { label: "Cash", icon: Wallet },
  bank: { label: "Bank", icon: Landmark },
  other: { label: "Other", icon: Coins },
};

const IDLE: SetupActionState = { status: "idle" };

type Mode =
  | { kind: "create"; requestId: string }
  | { kind: "edit"; account: Account }
  | { kind: "opening"; account: Account }
  | { kind: "archive"; account: Account };

export function AccountsManager({
  ledgerId,
  accounts,
  balances,
  asOf,
  isToday,
  today,
  readOnly,
}: {
  ledgerId: string;
  accounts: Account[];
  /** Derived balances as of `asOf` (spec §5: never stored). */
  balances: AccountBalance[];
  asOf: string;
  isToday: boolean;
  today: string;
  readOnly: boolean;
}) {
  const balanceOf = new Map(balances.map((b) => [b.accountId, b]));
  const [mode, setMode] = useState<Mode | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Restore lives here, not in the row: a restored account moves to the active
  // list in the same refresh, which unmounts the archived row and its button.
  const [restoreState, restoreAction] = useActionState(unarchiveAccountAction, IDLE);
  const active = accounts.filter((a) => a.archivedAt === null);
  const archived = accounts.filter((a) => a.archivedAt !== null);
  const canTransfer = !readOnly && active.length >= 2;
  // Share of the money held (positive balances), so shares never exceed 100%.
  const heldMinor = balances.reduce((sum, b) => (b.balanceMinor > 0n ? sum + b.balanceMinor : sum), 0n);
  const rowProps = (account: Account) => ({ account, balance: balanceOf.get(account.id), asOf, isToday, readOnly, heldMinor });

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
        <div className="flex flex-col">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            Your accounts
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold">{active.length}</span>
          </h2>
          <div role="status" aria-live="polite" className="text-sm font-medium text-primary-text">
            {notice}
          </div>
        </div>
        {readOnly ? null : (
          <Button onClick={() => { setNotice(null); setMode({ kind: "create", requestId: crypto.randomUUID() }); }}>
            <Plus aria-hidden="true" />
            Add account
          </Button>
        )}
      </div>

      {active.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border px-6 py-10 text-center">
          <span className="dash-chip dash-chip-neutral size-12" aria-hidden="true"><Wallet className="size-6" /></span>
          <p className="font-semibold">No accounts yet</p>
          <p className="max-w-sm text-sm text-muted-foreground">Add the cash box or bank account this ledger uses, with the amount it held when you start.</p>
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3" aria-label="Active accounts">
          {active.map((account, i) => (
            <AccountCard
              key={account.id}
              index={i}
              {...rowProps(account)}
              canTransfer={canTransfer}
              onEdit={() => { setNotice(null); setMode({ kind: "edit", account }); }}
              onArchive={() => { setNotice(null); setMode({ kind: "archive", account }); }}
            />
          ))}
        </ul>
      )}

      {archived.length > 0 ? (
        <details className="group/archived rounded-2xl border border-border bg-card">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 py-2 text-sm font-semibold sm:px-5 [&::-webkit-details-marker]:hidden">
            <Archive className="size-4 text-muted-foreground" aria-hidden="true" />
            Archived accounts
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{archived.length}</span>
            <ChevronDown className="ml-auto size-4 transition-transform group-open/archived:rotate-180" aria-hidden="true" />
          </summary>
          <div className="flex flex-col gap-3 border-t border-border p-4 sm:p-5">
            <p className="text-sm text-muted-foreground">
              Archived accounts can&apos;t take new entries but still count in history and totals.
            </p>
            <ul className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3" aria-label="Archived accounts">
              {archived.map((account, i) => (
                <AccountCard key={account.id} index={i} {...rowProps(account)} restoreAction={restoreAction} />
              ))}
            </ul>
          </div>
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
        {mode?.kind === "edit" ? (
          <EditAccountForm
            key={mode.account.id}
            account={mode.account}
            onDone={done}
            onCorrectOpening={() => setMode({ kind: "opening", account: mode.account })}
          />
        ) : null}
      </Dialog>

      <Dialog
        open={mode?.kind === "opening"}
        onClose={() => setMode(null)}
        title={mode?.kind === "opening" ? `Correct opening of ${mode.account.name}` : "Correct opening balance"}
        description="Use this only to fix a mistake. Every balance is recalculated, and the change and its reason are kept in the audit history."
      >
        {mode?.kind === "opening" ? (
          <CorrectOpeningForm key={mode.account.id} account={mode.account} today={today} onDone={done} />
        ) : null}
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

function AccountCard({
  account,
  balance,
  asOf,
  isToday,
  readOnly,
  heldMinor,
  index,
  canTransfer = false,
  onEdit,
  onArchive,
  restoreAction,
}: {
  account: Account;
  balance: AccountBalance | undefined;
  asOf: string;
  isToday: boolean;
  readOnly: boolean;
  heldMinor: bigint;
  index: number;
  canTransfer?: boolean;
  onEdit?: () => void;
  onArchive?: () => void;
  restoreAction?: (formData: FormData) => void;
}) {
  const { label, icon: Icon } = TYPES[account.type];
  const archived = account.archivedAt !== null;
  const minor = balance?.balanceMinor ?? 0n;
  const notOpen = balance !== undefined && !balance.opened;
  const share = !notOpen && heldMinor > 0n && minor > 0n ? Number((minor * 1000n) / heldMinor) / 10 : null;
  return (
    <li className="dash-rise" style={{ "--rise": index } as React.CSSProperties}>
      <Card className={cn("dash-lift flex h-full flex-col", archived && "bg-muted/40")}>
        <CardContent className="flex flex-1 flex-col gap-4 pt-5 sm:pt-6">
          <div className="flex items-start gap-3">
            <span className={cn("dash-chip size-10", archived ? "bg-muted text-muted-foreground" : "dash-chip-neutral")} aria-hidden="true">
              <Icon className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{account.name}</p>
              <p className="text-xs text-muted-foreground">{label} · opened {formatLocalDate(account.openingDate)}</p>
            </div>
            {archived ? <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold">Archived</span> : null}
          </div>

          <div className="flex flex-col gap-1">
            <p className="text-xs font-medium text-muted-foreground">{isToday ? "Balance now" : `Balance at the end of ${formatLocalDate(asOf)}`}</p>
            {notOpen ? (
              <p className="text-sm text-muted-foreground">Not open yet on {formatLocalDate(asOf)}</p>
            ) : (
              <p className="flex flex-wrap items-baseline gap-2">
                <Money minor={minor} className={cn("text-2xl font-bold", minor < 0n && "text-expense")} />
                {minor < 0n ? <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-expense">Overdrawn</span> : null}
              </p>
            )}
            {share !== null ? (
              <div className="mt-1 flex items-center gap-2" title={`${share}% of the money held in this ledger`}>
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <span className="block h-full rounded-full bg-primary-solid" style={{ width: `${Math.min(100, share)}%` }} />
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">{share}% of the money held</span>
              </div>
            ) : null}
            <p className="text-xs text-muted-foreground">
              Opened with <Money minor={account.openingBalanceMinor} className="font-semibold text-foreground" />
            </p>
          </div>

          {readOnly ? null : (
            <div className="mt-auto flex flex-wrap gap-2 border-t border-border pt-3">
              {!archived ? (
                <>
                  {canTransfer ? (
                    <Link href={`/transfers/new?from=${account.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}
                      aria-label={`Transfer from ${account.name}`}>
                      <ArrowLeftRight aria-hidden="true" className="size-4" />
                      Transfer
                    </Link>
                  ) : null}
                  <Button variant="outline" size="sm" onClick={onEdit} aria-label={`Edit ${account.name}`}>
                    <Pencil aria-hidden="true" className="size-4" />
                    Edit
                  </Button>
                  <Button variant="ghost" size="sm" onClick={onArchive} aria-label={`Archive ${account.name}`}>
                    <Archive aria-hidden="true" className="size-4" />
                    Archive
                  </Button>
                </>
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
            </div>
          )}
        </CardContent>
      </Card>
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
  const name = useField("");
  const type = useField("cash");
  const openingDate = useField(today);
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
        <Input id="account-name" name="name" required maxLength={80} placeholder="e.g. Parish cash box" {...name}
          aria-invalid={errors.name ? true : undefined} aria-describedby={errors.name ? "account-name-error" : undefined} />
        <FieldError id="account-name-error" message={errors.name} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="account-type">Type</Label>
        <Select id="account-type" name="type" {...type}>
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
        <Input id="account-date" name="openingDate" type="date" required {...openingDate} max={today}
          aria-invalid={errors.openingDate ? true : undefined} aria-describedby={errors.openingDate ? "account-date-error" : undefined} />
        <FieldError id="account-date-error" message={errors.openingDate} />
      </div>
      <SubmitButton pendingLabel="Saving…">Add account</SubmitButton>
    </form>
  );
}

function EditAccountForm({
  account,
  onDone,
  onCorrectOpening,
}: {
  account: Account;
  onDone: (message?: string) => void;
  onCorrectOpening: () => void;
}) {
  const [state, action] = useActionState(updateAccountAction, IDLE);
  const errors = state.fieldErrors ?? {};
  const name = useField(account.name);
  const type = useField(account.type);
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
        <Input id="edit-account-name" name="name" required maxLength={80} {...name}
          aria-invalid={errors.name ? true : undefined} aria-describedby={errors.name ? "edit-account-name-error" : undefined} />
        <FieldError id="edit-account-name-error" message={errors.name} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="edit-account-type">Type</Label>
        <Select id="edit-account-type" name="type" {...type}>
          <option value="cash">Cash</option>
          <option value="bank">Bank</option>
          <option value="other">Other</option>
        </Select>
      </div>
      <div className="flex flex-col gap-2 rounded-xl border border-border p-3 text-sm">
        <p className="text-muted-foreground">
          Opening balance {formatMoney(account.openingBalanceMinor)} on {formatLocalDate(account.openingDate)}.
        </p>
        <Button type="button" variant="ghost" size="sm" className="self-start" onClick={onCorrectOpening}>
          Correct opening balance…
        </Button>
      </div>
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

function CorrectOpeningForm({ account, today, onDone }: { account: Account; today: string; onDone: (message?: string) => void }) {
  const [state, action] = useActionState(correctOpeningAction, IDLE);
  const errors = state.fieldErrors ?? {};
  const openingDate = useField(account.openingDate);
  const reason = useField("");
  useEffect(() => {
    if (state.status === "success") onDone(state.message);
  }, [state, onDone]);

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <FormMessage error={state.status === "error" && !state.fieldErrors ? state.message : null} />
      <input type="hidden" name="id" value={account.id} />
      <input type="hidden" name="version" value={account.version} />
      <div className="flex flex-col gap-2">
        <Label htmlFor="opening-balance">Opening balance</Label>
        <AmountInput id="opening-balance" name="openingBalance" defaultValue={minorToDecimalString(account.openingBalanceMinor)}
          errorId="opening-balance-error" parseOptions={{ allowNegative: true, allowZero: true }} serverError={errors.openingBalance} />
        <p className="text-sm text-muted-foreground">Use a minus sign if it was overdrawn on the opening date.</p>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="opening-date">Opening date</Label>
        <Input id="opening-date" name="openingDate" type="date" required {...openingDate} max={today}
          aria-invalid={errors.openingDate ? true : undefined}
          aria-describedby={errors.openingDate ? "opening-date-error" : "opening-date-hint"} />
        <p id="opening-date-hint" className="text-sm text-muted-foreground">It can&apos;t be after the first entry on this account.</p>
        <FieldError id="opening-date-error" message={errors.openingDate} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="opening-reason">Reason</Label>
        <Textarea id="opening-reason" name="reason" required maxLength={500} placeholder="e.g. Bank statement showed a different starting amount" {...reason}
          aria-invalid={errors.reason ? true : undefined} aria-describedby={errors.reason ? "opening-reason-error" : undefined} />
        <FieldError id="opening-reason-error" message={errors.reason} />
      </div>
      <SubmitButton pendingLabel="Saving…">Save correction</SubmitButton>
    </form>
  );
}
