"use client";

import { CircleAlert, CircleCheck } from "lucide-react";
import Link from "next/link";
import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import {
  createTransactionAction,
  type EntryActionState,
  updateTransactionAction,
} from "@/app/(protected)/transactions/actions";
import { AmountInput } from "@/components/forms/amount-input";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { PAYMENT_METHOD_LABELS } from "@/lib/finance/audit";
import { useUnsavedChangesGuard } from "@/lib/hooks/use-unsaved-changes";
import { formatMoney, minorToDecimalString, parseMoneyInput } from "@/lib/money";
import type { AccountOption, CategoryOption, Transaction, TransactionType } from "@/types/domain";

const IDLE: EntryActionState = { status: "idle" };

/** What "Save & add another" keeps for the next entry. */
type Carry = { accountId?: string; categoryId?: string; date?: string };

interface TransactionFormProps {
  type: TransactionType;
  accounts: AccountOption[];
  categories: CategoryOption[];
  today: string;
  cancelHref: string;
  /** Create mode */
  ledgerId?: string;
  defaultAccountId?: string | null;
  /** Edit mode */
  initial?: Transaction;
}

/**
 * Income/expense entry form (spec §3.3, §4): amount first; account and
 * category; date defaults to today (Asia/Colombo) and can't be in the future
 * or before the account opened; optional details folded away.
 *
 * Duplicate-safe: one request id per intended entry, created on the first
 * submit and reused on retries until it is saved (spec §4); buttons disable
 * while saving.
 */
export function TransactionForm(props: TransactionFormProps) {
  // "Save & add another" remounts the inner form with a fresh state.
  const [round, setRound] = useState(0);
  const [lastSaved, setLastSaved] = useState<{ id: string; summary: string } | null>(null);
  const [carry, setCarry] = useState<Carry>({});
  const onSavedAnother = useCallback(
    (saved: { id: string; summary: string }, next: Carry) => {
      setLastSaved(saved);
      setCarry(next);
      setRound((r) => r + 1);
    },
    [],
  );
  return <EntryForm key={round} {...props} carry={carry} lastSaved={lastSaved} onSavedAnother={onSavedAnother} />;
}

function EntryForm({
  type,
  accounts,
  categories,
  today,
  cancelHref,
  ledgerId,
  defaultAccountId,
  initial,
  carry,
  lastSaved,
  onSavedAnother,
}: TransactionFormProps & {
  carry: Carry;
  lastSaved: { id: string; summary: string } | null;
  onSavedAnother: (saved: { id: string; summary: string }, next: Carry) => void;
}) {
  const editing = initial !== undefined;
  const [state, formAction] = useActionState(editing ? updateTransactionAction : createTransactionAction, IDLE);
  const requestId = useRef<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [accountId, setAccountId] = useState(
    initial?.accountId ?? carry.accountId ?? defaultAccountId ?? accounts[0]?.id ?? "",
  );
  const [date, setDate] = useState(initial?.transactionDate ?? carry.date ?? today);
  const recent = categories.filter((c) => c.recent && !c.archived);
  const others = categories.filter((c) => !c.recent || c.archived);
  const carriedCategory = categories.some((c) => c.id === carry.categoryId && !c.archived) ? carry.categoryId : undefined;
  const [categoryId, setCategoryId] = useState(
    initial?.categoryId ?? carriedCategory ?? recent[0]?.id ?? others[0]?.id ?? "",
  );
  const [amountText, setAmountText] = useState(initial ? minorToDecimalString(initial.amountMinor) : "");

  useUnsavedChangesGuard(dirty && state.status !== "success");

  // "Save & add another" succeeded: start a fresh entry (new request id),
  // keeping the account, category and date. The parent remounts this form.
  useEffect(() => {
    if (state.status === "success" && state.saved) onSavedAnother(state.saved, { accountId, categoryId, date });
  }, [state, onSavedAnother, accountId, categoryId, date]);

  const errors = state.fieldErrors ?? {};
  const account = accounts.find((a) => a.id === accountId);
  const parsed = parseMoneyInput(amountText);

  // Overdraft warning (spec §4: warn, but allow): for an edit on the same
  // account, the entry's current amount is already in the balance.
  let overdraft: string | null = null;
  if (type === "expense" && account && parsed.ok) {
    const alreadyCounted = initial && initial.status === "posted" && initial.accountId === account.id ? initial.amountMinor : 0n;
    const available = account.balanceMinor + alreadyCounted;
    if (parsed.minor > available) {
      overdraft = `This takes ${account.name} below zero: it holds ${formatMoney(available)}. You can still save if that is correct.`;
    }
  }

  const noun = type === "income" ? "income" : "expense";

  if (accounts.length === 0 || categories.length === 0) {
    return (
      <Alert>
        <CircleAlert aria-hidden="true" />
        <p>
          {accounts.length === 0 ? (
            <>This ledger has no active accounts yet. <Link href="/accounts" className="font-semibold text-primary-text underline">Add an account</Link> first.</>
          ) : (
            <>There are no {noun} categories yet. <Link href={`/categories?kind=${type}`} className="font-semibold text-primary-text underline">Add a category</Link> first.</>
          )}
        </p>
      </Alert>
    );
  }

  return (
    <form
      action={(formData) => {
        // One request id per intended entry; reused if this submit is retried.
        requestId.current ??= crypto.randomUUID();
        formData.set("clientRequestId", requestId.current);
        formAction(formData);
      }}
      onChange={() => setDirty(true)}
      className="flex flex-col gap-5"
      noValidate
    >
      {lastSaved && state.status === "idle" ? (
        <Alert role="status">
          <CircleCheck aria-hidden="true" />
          <p>
            Saved {lastSaved.summary}.{" "}
            <Link href={`/transactions/${lastSaved.id}`} className="font-semibold text-primary-text underline">
              View it
            </Link>
          </p>
        </Alert>
      ) : null}
      <FormMessage error={state.status === "error" && !state.fieldErrors ? state.message : null} />
      {state.status === "conflict" ? (
        <Alert variant="destructive" role="alert">
          <CircleAlert aria-hidden="true" />
          <p>
            {state.message}{" "}
            {editing ? (
              <a href={`/transactions/${initial.id}/edit`} className="font-semibold underline">Reload the latest version</a>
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
        <>
          <input type="hidden" name="ledgerId" value={ledgerId} />
          <input type="hidden" name="type" value={type} />
        </>
      )}

      <div className="flex flex-col gap-2">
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
          className="h-14 text-2xl"
        />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="accountId">Account</Label>
        <Select id="accountId" name="accountId" value={accountId} onChange={(e) => setAccountId(e.target.value)}
          aria-invalid={errors.accountId ? true : undefined} aria-describedby="account-hint">
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}{a.archived ? " (archived)" : ""}
            </option>
          ))}
        </Select>
        <p id="account-hint" className="text-sm text-muted-foreground">
          {account ? <>Balance now: <span className="font-semibold tabular-nums text-foreground">{formatMoney(account.balanceMinor)}</span></> : null}
        </p>
        <FieldError id="accountId-error" message={errors.accountId} />
        {overdraft ? (
          <Alert role="status" className="border-chart-3/60">
            <CircleAlert aria-hidden="true" />
            <p>{overdraft}</p>
          </Alert>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="categoryId">Category</Label>
        <Select id="categoryId" name="categoryId" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}
          aria-invalid={errors.categoryId ? true : undefined} aria-describedby={errors.categoryId ? "categoryId-error" : undefined}>
          {recent.length > 0 ? (
            <optgroup label="Recently used">
              {recent.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </optgroup>
          ) : null}
          <optgroup label={recent.length > 0 ? "All categories" : "Categories"}>
            {others.map((c) => (
              <option key={c.id} value={c.id}>{c.name}{c.archived ? " (archived)" : ""}</option>
            ))}
          </optgroup>
        </Select>
        <FieldError id="categoryId-error" message={errors.categoryId} />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="transactionDate">Date</Label>
        <Input id="transactionDate" name="transactionDate" type="date" required value={date}
          onChange={(e) => setDate(e.target.value)} max={today} min={account?.openingDate}
          aria-invalid={errors.transactionDate ? true : undefined}
          aria-describedby={errors.transactionDate ? "transactionDate-error" : undefined} />
        <FieldError id="transactionDate-error" message={errors.transactionDate} />
      </div>

      <details className="rounded-xl border border-border" open={Boolean(
        initial?.title || initial?.notes || initial?.paymentMethod || initial?.reference ||
        errors.title || errors.notes || errors.reference)}>
        <summary className="flex h-12 cursor-pointer items-center px-4 font-semibold">More details (optional)</summary>
        <div className="flex flex-col gap-4 border-t border-border p-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="title">Title</Label>
            <Input id="title" name="title" maxLength={120} defaultValue={initial?.title ?? ""}
              placeholder={`Shown instead of the category name`}
              aria-invalid={errors.title ? true : undefined} aria-describedby={errors.title ? "title-error" : undefined} />
            <FieldError id="title-error" message={errors.title} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="paymentMethod">Payment method</Label>
            <Select id="paymentMethod" name="paymentMethod" defaultValue={initial?.paymentMethod ?? ""}>
              <option value="">Not specified</option>
              {Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </Select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="reference">Reference</Label>
            <Input id="reference" name="reference" maxLength={120} defaultValue={initial?.reference ?? ""}
              placeholder="Receipt or cheque number"
              aria-invalid={errors.reference ? true : undefined} aria-describedby={errors.reference ? "reference-error" : undefined} />
            <FieldError id="reference-error" message={errors.reference} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="notes">Notes</Label>
            <Textarea id="notes" name="notes" maxLength={2000} defaultValue={initial?.notes ?? ""}
              aria-invalid={errors.notes ? true : undefined} aria-describedby={errors.notes ? "notes-error" : "notes-hint"} />
            <p id="notes-hint" className="text-sm text-muted-foreground">Avoid sensitive personal details about donors or parishioners.</p>
            <FieldError id="notes-error" message={errors.notes} />
          </div>
        </div>
      </details>

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Link href={cancelHref} className={buttonVariants({ variant: "ghost" })}>Cancel</Link>
        {editing ? null : (
          <SubmitButton name="intent" value="another" variant="outline" pendingLabel="Saving…">
            Save &amp; add another
          </SubmitButton>
        )}
        <SubmitButton name="intent" value="save" pendingLabel="Saving…">
          {editing ? "Save changes" : `Save ${noun}`}
        </SubmitButton>
      </div>
    </form>
  );
}
