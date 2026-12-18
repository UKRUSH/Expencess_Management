"use client";

import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  Coins,
  Landmark,
  Tag,
  Wallet,
  type LucideIcon,
} from "lucide-react";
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
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { addDays, formatLocalDate } from "@/lib/dates";
import { PAYMENT_METHOD_LABELS } from "@/lib/finance/audit";
import { useField } from "@/lib/hooks/use-field";
import { useUnsavedChangesGuard } from "@/lib/hooks/use-unsaved-changes";
import { formatMoney, minorToDecimalString, parseMoneyInput } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { AccountOption, AccountType, CategoryOption, Transaction, TransactionType } from "@/types/domain";

const IDLE: EntryActionState = { status: "idle" };
const ACCOUNT_ICONS: Record<AccountType, LucideIcon> = { cash: Wallet, bank: Landmark, other: Coins };
/** How many "Recently used" category shortcuts to show. */
const QUICK_CATEGORIES = 6;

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
  const title = useField(initial?.title ?? "");
  const paymentMethod = useField(initial?.paymentMethod ?? "");
  const reference = useField(initial?.reference ?? "");
  const notes = useField(initial?.notes ?? "");

  useUnsavedChangesGuard(dirty && state.status !== "success");

  // "Save & add another" succeeded: start a fresh entry (new request id),
  // keeping the account, category and date. The parent remounts this form.
  useEffect(() => {
    if (state.status === "success" && state.saved) onSavedAnother(state.saved, { accountId, categoryId, date });
  }, [state, onSavedAnother, accountId, categoryId, date]);

  const errors = state.fieldErrors ?? {};
  const account = accounts.find((a) => a.id === accountId);
  const category = categories.find((c) => c.id === categoryId);
  const parsed = parseMoneyInput(amountText);
  const amount = parsed.ok ? parsed.minor : null;
  const income = type === "income";
  const noun = income ? "income" : "expense";

  // Balance without this entry's own effect: when editing a posted entry on
  // the same account, its current amount is already inside the balance.
  const before = account
    ? account.balanceMinor -
      (initial && initial.status === "posted" && initial.accountId === account.id
        ? income ? initial.amountMinor : -initial.amountMinor
        : 0n)
    : null;
  const after = before !== null && amount !== null ? before + (income ? amount : -amount) : null;

  // Overdraft warning (spec §4: warn, but allow).
  const overdraft = !income && account && before !== null && amount !== null && amount > before
    ? `This takes ${account.name} below zero: it holds ${formatMoney(before)}. You can still save if that is correct.`
    : null;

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

  const KindIcon = income ? ArrowDownLeft : ArrowUpRight;
  const AccountIcon = account ? ACCOUNT_ICONS[account.type] : Wallet;
  const yesterday = addDays(today, -1);
  const quick = recent.slice(0, QUICK_CATEGORIES);
  const pick = (setter: (value: string) => void, value: string) => {
    setter(value);
    setDirty(true);
  };

  return (
    <form
      action={(formData) => {
        // One request id per intended entry; reused if this submit is retried.
        requestId.current ??= crypto.randomUUID();
        formData.set("clientRequestId", requestId.current);
        formAction(formData);
      }}
      onChange={() => setDirty(true)}
      className="grid items-start gap-4 lg:grid-cols-5"
      noValidate
    >
      <div className="flex flex-col gap-4 lg:col-span-3">
        {lastSaved && state.status === "idle" ? (
          <Alert role="status">
            <CircleCheck aria-hidden="true" className="text-income" />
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

        {/* Amount */}
        <Card className="dash-rise" style={{ "--rise": 0 } as React.CSSProperties}>
          <CardContent className="flex flex-col gap-3 pt-5 sm:pt-6">
            <div className="flex items-center gap-3">
              <span className={cn("dash-chip size-10", income ? "dash-chip-income" : "dash-chip-expense")} aria-hidden="true">
                <KindIcon className="size-5" />
              </span>
              <div className="flex flex-col">
                <Label htmlFor="amount" className="text-base">Amount</Label>
                <span className="text-sm text-muted-foreground">{income ? "Money coming in" : "Money going out"}</span>
              </div>
            </div>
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

        {/* Account and category */}
        <Card className="dash-rise" style={{ "--rise": 1 } as React.CSSProperties}>
          <CardContent className="flex flex-col gap-5 pt-5 sm:pt-6">
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-3">
                <span className="dash-chip dash-chip-neutral size-10" aria-hidden="true">
                  <AccountIcon className="size-5" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <Label htmlFor="accountId">{income ? "Into account" : "From account"}</Label>
                  <Select id="accountId" name="accountId" value={accountId} onChange={(e) => setAccountId(e.target.value)}
                    aria-invalid={errors.accountId ? true : undefined}
                    aria-describedby={errors.accountId ? "accountId-error account-hint" : "account-hint"}>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}{a.archived ? " (archived)" : ""}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
              <p id="account-hint" className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm text-muted-foreground sm:pl-13">
                {before !== null ? <span>Balance now: <span className="font-semibold tabular-nums text-foreground">{formatMoney(before)}</span></span> : null}
                {after !== null ? (
                  <span>
                    After: <span className={cn("font-semibold tabular-nums", after < 0n ? "text-expense" : "text-foreground")}>{formatMoney(after)}</span>
                  </span>
                ) : null}
              </p>
              <FieldError id="accountId-error" message={errors.accountId} />
              {overdraft ? (
                <Alert role="status" className="border-chart-3/60">
                  <CircleAlert aria-hidden="true" />
                  <p>{overdraft}</p>
                </Alert>
              ) : null}
            </div>

            <div className="border-t border-border" aria-hidden="true" />

            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <span className={cn("dash-chip size-10", income ? "dash-chip-income" : "dash-chip-expense")} aria-hidden="true">
                  <Tag className="size-5" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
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
                </div>
              </div>
              {quick.length > 1 ? (
                <div role="group" aria-label="Recently used categories" className="flex flex-wrap gap-2 sm:pl-13">
                  {quick.map((c) => {
                    const on = c.id === categoryId;
                    return (
                      <button key={c.id} type="button" aria-pressed={on} onClick={() => pick(setCategoryId, c.id)}
                        className={cn(
                          "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                          on
                            ? "border-primary-solid bg-primary-solid text-primary-solid-foreground"
                            : "border-border bg-background hover:bg-accent",
                        )}>
                        {on ? <CircleCheck className="size-3.5" aria-hidden="true" /> : null}
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              ) : null}
              <FieldError id="categoryId-error" message={errors.categoryId} />
            </div>
          </CardContent>
        </Card>

        {/* Date */}
        <Card className="dash-rise" style={{ "--rise": 2 } as React.CSSProperties}>
          <CardContent className="flex flex-col gap-2 pt-5 sm:pt-6">
            <div className="flex items-center gap-3">
              <span className="dash-chip dash-chip-neutral size-10" aria-hidden="true">
                <CalendarDays className="size-5" />
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <Label htmlFor="transactionDate">Date</Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input id="transactionDate" name="transactionDate" type="date" required value={date}
                    onChange={(e) => setDate(e.target.value)} max={today} min={account?.openingDate}
                    className="min-w-0 flex-1 basis-40"
                    aria-invalid={errors.transactionDate ? true : undefined}
                    aria-describedby={errors.transactionDate ? "transactionDate-error transactionDate-hint" : "transactionDate-hint"} />
                  <div role="group" aria-label="Date shortcuts" className="flex gap-2">
                    <DateChip label="Today" active={date === today} onClick={() => pick(setDate, today)} />
                    <DateChip label="Yesterday" active={date === yesterday}
                      disabled={account ? yesterday < account.openingDate : false}
                      onClick={() => pick(setDate, yesterday)} />
                  </div>
                </div>
              </div>
            </div>
            <p id="transactionDate-hint" className="text-sm text-muted-foreground sm:pl-13">
              Not in the future{account ? `, and not before ${account.name} opened (${formatLocalDate(account.openingDate)})` : ""}.
            </p>
            <FieldError id="transactionDate-error" message={errors.transactionDate} />
          </CardContent>
        </Card>

        {/* Optional details */}
        <details className="group dash-rise rounded-xl border border-border bg-card" style={{ "--rise": 3 } as React.CSSProperties}
          open={Boolean(
            initial?.title || initial?.notes || initial?.paymentMethod || initial?.reference ||
            errors.title || errors.notes || errors.reference)}>
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-xl px-4 py-2 transition-colors hover:bg-accent/40 [&::-webkit-details-marker]:hidden">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-semibold">More details (optional)</span>
              <span className="text-sm text-muted-foreground">Title, payment method, reference and notes</span>
            </span>
            <ChevronDown className="size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="grid gap-4 border-t border-border p-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor="title">Title</Label>
              <Input id="title" name="title" maxLength={120} {...title}
                placeholder="Shown instead of the category name"
                aria-invalid={errors.title ? true : undefined} aria-describedby={errors.title ? "title-error" : undefined} />
              <FieldError id="title-error" message={errors.title} />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="paymentMethod">Payment method</Label>
              <Select id="paymentMethod" name="paymentMethod" {...paymentMethod}>
                <option value="">Not specified</option>
                {Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </Select>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="reference">Reference</Label>
              <Input id="reference" name="reference" maxLength={120} {...reference}
                placeholder="Receipt or cheque number"
                aria-invalid={errors.reference ? true : undefined} aria-describedby={errors.reference ? "reference-error" : undefined} />
              <FieldError id="reference-error" message={errors.reference} />
            </div>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor="notes">Notes</Label>
              <Textarea id="notes" name="notes" maxLength={2000} {...notes}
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
          <SubmitButton name="intent" value="save" pendingLabel="Saving…" className="sm:min-w-40">
            {editing ? "Save changes" : `Save ${noun}`}
          </SubmitButton>
        </div>
      </div>

      {/* Wide screens only: on phones the account panel already shows its "After" balance. */}
      <Summary income={income} amount={amount} categoryName={category?.name} title={title.value.trim()}
        account={account} before={before} after={after} date={date} />
    </form>
  );
}

function DateChip({ label, active, disabled, onClick }: { label: string; active: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={active} disabled={disabled} onClick={onClick}
      className={cn(
        "inline-flex h-11 items-center rounded-full border px-4 text-sm font-medium transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        "disabled:cursor-not-allowed disabled:opacity-50",
        active ? "border-primary-solid bg-primary-solid text-primary-solid-foreground" : "border-border bg-background hover:bg-accent",
      )}>
      {label}
    </button>
  );
}

function Summary({ income, amount, categoryName, title, account, before, after, date }: {
  income: boolean;
  amount: bigint | null;
  categoryName: string | undefined;
  title: string;
  account: AccountOption | undefined;
  before: bigint | null;
  after: bigint | null;
  date: string;
}) {
  const KindIcon = income ? ArrowDownLeft : ArrowUpRight;
  return (
    <aside aria-label="Entry summary"
      className="dash-rise hidden flex-col gap-4 rounded-2xl border border-border bg-card p-5 lg:sticky lg:top-24 lg:col-span-2 lg:flex"
      style={{ "--rise": 4 } as React.CSSProperties}>
      <p className="font-semibold">What you&apos;re recording</p>
      <div className="flex items-center gap-3 rounded-xl bg-accent/40 p-4">
        <span className={cn("dash-chip size-12", income ? "dash-chip-income" : "dash-chip-expense")} aria-hidden="true">
          <KindIcon className="size-6" />
        </span>
        <div className="flex min-w-0 flex-col">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{income ? "Income" : "Expense"}</span>
          {amount !== null ? (
            <span className={cn("text-2xl font-bold tabular-nums", income ? "text-income" : "text-expense")}>
              {formatMoney(income ? amount : -amount, { signDisplay: "always" })}
            </span>
          ) : (
            <span className="text-sm text-muted-foreground">Enter an amount</span>
          )}
        </div>
      </div>
      <dl className="flex flex-col divide-y divide-border text-sm">
        <SummaryRow term="Category" value={categoryName ?? "—"} />
        {title ? <SummaryRow term="Title" value={title} /> : null}
        <SummaryRow term="Account" value={account?.name ?? "—"} />
        <SummaryRow term="Date" value={date ? formatLocalDate(date) : "—"} />
      </dl>
      {account && before !== null ? (
        <div className="flex flex-col gap-1 rounded-xl border border-border p-3">
          <span className="text-sm text-muted-foreground">{account.name} balance</span>
          <p className="tabular-nums">
            <span className="text-muted-foreground">{formatMoney(before)}</span>
            {after !== null ? (
              <> → <span className={cn("font-semibold", after < 0n ? "text-expense" : "text-foreground")}>{formatMoney(after)}</span></>
            ) : null}
          </p>
        </div>
      ) : null}
    </aside>
  );
}

function SummaryRow({ term, value }: { term: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-muted-foreground">{term}</dt>
      <dd className="min-w-0 truncate text-right font-medium">{value}</dd>
    </div>
  );
}
