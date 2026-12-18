"use client";

import { ArrowDown, ArrowDownUp, CircleAlert, CircleCheck, Coins, Landmark, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useActionState, useRef, useState } from "react";
import type { EntryActionState } from "@/app/(protected)/transactions/actions";
import { createTransferAction, updateTransferAction } from "@/app/(protected)/transfers/actions";
import { AmountInput } from "@/components/forms/amount-input";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatLocalDate } from "@/lib/dates";
import { useField } from "@/lib/hooks/use-field";
import { useUnsavedChangesGuard } from "@/lib/hooks/use-unsaved-changes";
import { formatMoney, minorToDecimalString, parseMoneyInput } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { AccountOption, AccountType, Transfer } from "@/types/domain";

const IDLE: EntryActionState = { status: "idle" };
const ICONS: Record<AccountType, LucideIcon> = { cash: Wallet, bank: Landmark, other: Coins };

interface TransferFormProps {
  accounts: AccountOption[];
  today: string;
  cancelHref: string;
  /** Create mode */
  ledgerId?: string;
  defaultFromAccountId?: string | null;
  /** Edit mode */
  initial?: Transfer;
}

/** The later of two "YYYY-MM-DD" dates (string order is date order). */
const later = (a?: string, b?: string) => (a && b ? (a > b ? a : b) : a ?? b);

/**
 * Transfer between two accounts of one ledger (spec §5): never income or
 * expense, so totals don't change. The date can't be in the future or before
 * either account opened. One request id per intended transfer, reused on
 * retries until saved, so a double submit never moves money twice.
 * A live preview shows both balances before and after.
 */
export function TransferForm({ accounts, today, cancelHref, ledgerId, defaultFromAccountId, initial }: TransferFormProps) {
  const editing = initial !== undefined;
  const [state, formAction] = useActionState(editing ? updateTransferAction : createTransferAction, IDLE);
  const requestId = useRef<string | null>(null);
  const [dirty, setDirty] = useState(false);

  const firstFrom = initial?.fromAccountId ?? (accounts.some((a) => a.id === defaultFromAccountId) ? defaultFromAccountId! : accounts[0]?.id ?? "");
  const [fromId, setFromId] = useState(firstFrom);
  const [toId, setToId] = useState(initial?.toAccountId ?? accounts.find((a) => a.id !== firstFrom)?.id ?? "");
  const [date, setDate] = useState(initial?.transferDate ?? today);
  const [amountText, setAmountText] = useState(initial ? minorToDecimalString(initial.amountMinor) : "");
  const notes = useField(initial?.notes ?? "");

  useUnsavedChangesGuard(dirty && state.status !== "success");

  const errors = state.fieldErrors ?? {};
  const from = accounts.find((a) => a.id === fromId);
  const to = accounts.find((a) => a.id === toId);
  const parsed = parseMoneyInput(amountText);
  const amount = parsed.ok ? parsed.minor : null;
  const minDate = later(from?.openingDate, to?.openingDate);
  const same = fromId === toId;

  /** Balance without this transfer's own effect (when editing, it is already inside the current balance). */
  const base = (account: AccountOption) => {
    let balance = account.balanceMinor;
    if (initial && initial.status === "posted") {
      if (initial.fromAccountId === account.id) balance += initial.amountMinor;
      if (initial.toAccountId === account.id) balance -= initial.amountMinor;
    }
    return balance;
  };

  // Overdraft warning (warn, but allow).
  let overdraft: string | null = null;
  if (from && amount !== null && amount > base(from)) {
    overdraft = `This takes ${from.name} below zero: it holds ${formatMoney(base(from))}. You can still save if that is correct.`;
  }

  if (accounts.length < 2) {
    return (
      <Alert>
        <CircleAlert aria-hidden="true" />
        <p>
          A transfer needs two active accounts in this ledger.{" "}
          <Link href="/accounts" className="font-semibold text-primary-text underline">Add an account</Link> first.
        </p>
      </Alert>
    );
  }

  const swap = () => {
    setFromId(toId);
    setToId(fromId);
    setDirty(true);
  };

  return (
    <form
      action={(formData) => {
        requestId.current ??= crypto.randomUUID();
        formData.set("clientRequestId", requestId.current);
        formAction(formData);
      }}
      onChange={() => setDirty(true)}
      className="grid items-start gap-4 lg:grid-cols-5"
      noValidate
    >
      <div className="flex flex-col gap-4 lg:col-span-3">
        <FormMessage error={state.status === "error" && !state.fieldErrors ? state.message : null} />
        {state.status === "conflict" ? (
          <Alert variant="destructive" role="alert">
            <CircleAlert aria-hidden="true" />
            <p>
              {state.message}{" "}
              {editing ? (
                <a href={`/transfers/${initial.id}/edit`} className="font-semibold underline">Reload the latest version</a>
              ) : (
                <Link href="/transactions" className="font-semibold underline">Open History</Link>
              )}
            </p>
          </Alert>
        ) : null}

        {editing ? (
          <>
            <input type="hidden" name="id" value={initial.id} />
            <input type="hidden" name="version" value={initial.version} />
          </>
        ) : (
          <input type="hidden" name="ledgerId" value={ledgerId} />
        )}

        <Card className="dash-rise" style={{ "--rise": 0 } as React.CSSProperties}>
          <CardContent className="flex flex-col gap-2 pt-5 sm:pt-6">
            <Label htmlFor="amount" className="text-base">Amount</Label>
            <AmountInput
              id="amount"
              name="amount"
              required
              autoFocus={!editing}
              defaultValue={amountText}
              errorId="amount-error"
              serverError={errors.amount}
              onValueChange={setAmountText}
              className="h-16 text-3xl"
            />
          </CardContent>
        </Card>

        <Card className="dash-rise" style={{ "--rise": 1 } as React.CSSProperties}>
          <CardContent className="flex flex-col gap-3 pt-5 sm:pt-6">
            <AccountPanel id="fromAccountId" label="From" accounts={accounts} value={fromId} onChange={setFromId}
              account={from} balance={from ? base(from) : null} after={from && amount !== null ? base(from) - amount : null}
              error={errors.fromAccountId} tone="out" />
            {overdraft ? (
              <Alert role="status" className="border-chart-3/60">
                <CircleAlert aria-hidden="true" />
                <p>{overdraft}</p>
              </Alert>
            ) : null}

            <div className="relative flex items-center justify-center">
              <span className="absolute inset-x-0 top-1/2 border-t border-dashed border-border" aria-hidden="true" />
              <Button type="button" variant="outline" size="sm" onClick={swap} className="relative z-10 bg-card">
                <ArrowDownUp aria-hidden="true" className="size-4" />
                Swap accounts
              </Button>
            </div>

            <AccountPanel id="toAccountId" label="To" accounts={accounts} value={toId} onChange={setToId}
              account={to} balance={to ? base(to) : null} after={to && amount !== null && !same ? base(to) + amount : null}
              error={errors.toAccountId ?? (same ? "Choose two different accounts." : undefined)} tone="in" />
          </CardContent>
        </Card>

        <Card className="dash-rise" style={{ "--rise": 2 } as React.CSSProperties}>
          <CardContent className="flex flex-col gap-4 pt-5 sm:pt-6">
            <div className="flex flex-col gap-2">
              <Label htmlFor="transferDate">Date</Label>
              <Input id="transferDate" name="transferDate" type="date" required value={date}
                onChange={(e) => setDate(e.target.value)} max={today} min={minDate}
                aria-invalid={errors.transferDate ? true : undefined}
                aria-describedby={errors.transferDate ? "transferDate-error" : "transferDate-hint"} />
              <p id="transferDate-hint" className="text-sm text-muted-foreground">
                Not before either account opened{minDate ? ` (${formatLocalDate(minDate)})` : ""}.
              </p>
              <FieldError id="transferDate-error" message={errors.transferDate} />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="notes">Notes (optional)</Label>
              <Textarea id="notes" name="notes" maxLength={2000} {...notes}
                placeholder="e.g. Sunday collection deposited"
                aria-invalid={errors.notes ? true : undefined} aria-describedby={errors.notes ? "notes-error" : undefined} />
              <FieldError id="notes-error" message={errors.notes} />
            </div>
          </CardContent>
        </Card>

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Link href={cancelHref} className={buttonVariants({ variant: "ghost" })}>Cancel</Link>
          <SubmitButton pendingLabel="Saving…" disabled={same} className="sm:min-w-44">
            {editing ? "Save changes" : "Save transfer"}
          </SubmitButton>
        </div>
      </div>

      {/* Wide screens only: on phones each account panel already shows its "After" balance. */}
      <Preview from={from} to={to} amount={amount} same={same} date={date}
        fromBefore={from ? base(from) : null} toBefore={to ? base(to) : null} />
    </form>
  );
}

function AccountPanel({ id, label, accounts, value, onChange, account, balance, after, error, tone }: {
  id: "fromAccountId" | "toAccountId";
  label: string;
  accounts: AccountOption[];
  value: string;
  onChange: (id: string) => void;
  account: AccountOption | undefined;
  balance: bigint | null;
  after: bigint | null;
  error?: string;
  tone: "in" | "out";
}) {
  const Icon = account ? ICONS[account.type] : Wallet;
  const hintId = id === "fromAccountId" ? "from-hint" : "to-hint";
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border bg-background p-3 sm:p-4">
      <div className="flex items-center gap-3">
        <span className={cn("dash-chip size-10", tone === "out" ? "dash-chip-expense" : "dash-chip-income")} aria-hidden="true">
          <Icon className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Label htmlFor={id}>{label}</Label>
          <Select id={id} name={id} value={value} onChange={(e) => onChange(e.target.value)}
            aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : hintId}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>{a.name}{a.archived ? " (archived)" : ""}</option>
            ))}
          </Select>
        </div>
      </div>
      <p id={hintId} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm text-muted-foreground">
        {balance !== null ? <span>Balance now: <span className="font-semibold tabular-nums text-foreground">{formatMoney(balance)}</span></span> : null}
        {after !== null ? (
          <span>
            After: <span className={cn("font-semibold tabular-nums", after < 0n ? "text-expense" : "text-foreground")}>{formatMoney(after)}</span>
          </span>
        ) : null}
      </p>
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

function Preview({ from, to, amount, same, date, fromBefore, toBefore }: {
  from: AccountOption | undefined;
  to: AccountOption | undefined;
  amount: bigint | null;
  same: boolean;
  date: string;
  fromBefore: bigint | null;
  toBefore: bigint | null;
}) {
  const ready = from && to && !same && amount !== null && fromBefore !== null && toBefore !== null;
  return (
    <aside aria-label="What will happen" aria-live="polite"
      className="dash-rise hidden flex-col gap-4 rounded-2xl border border-border bg-card p-5 lg:sticky lg:top-24 lg:col-span-2 lg:flex"
      style={{ "--rise": 3 } as React.CSSProperties}>
      <p className="font-semibold">What will happen</p>
      {ready ? (
        <>
          <Movement name={from.name} before={fromBefore} after={fromBefore - amount} delta={-amount} />
          <div className="flex justify-center text-muted-foreground" aria-hidden="true">
            <span className="dash-chip dash-chip-neutral size-8"><ArrowDown className="size-4" /></span>
          </div>
          <Movement name={to.name} before={toBefore} after={toBefore + amount} delta={amount} />
          <p className="flex items-start gap-2 rounded-xl bg-accent/50 p-3 text-sm">
            <CircleCheck className="mt-0.5 size-4 shrink-0 text-income" aria-hidden="true" />
            <span>
              The ledger total doesn&apos;t change. This is not income or expense.
              {date ? <span className="block text-muted-foreground">Dated {formatLocalDate(date)}.</span> : null}
            </span>
          </p>
        </>
      ) : (
        <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
          {same ? "Choose two different accounts to see the effect." : "Enter an amount to see how both balances change."}
        </p>
      )}
    </aside>
  );
}

function Movement({ name, before, after, delta }: { name: string; before: bigint; after: bigint; delta: bigint }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-border p-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate font-medium">{name}</span>
        <span className={cn("shrink-0 text-sm font-semibold tabular-nums", delta < 0n ? "text-expense" : "text-income")}>
          {formatMoney(delta, { signDisplay: "always" })}
        </span>
      </div>
      <p className="text-sm text-muted-foreground tabular-nums">
        {formatMoney(before)} → <span className={cn("font-semibold", after < 0n ? "text-expense" : "text-foreground")}>{formatMoney(after)}</span>
      </p>
    </div>
  );
}
