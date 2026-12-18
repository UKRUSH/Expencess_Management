"use client";

import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, ChevronDown, Search, SlidersHorizontal, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { type FilterKey, type FilterValues, toQuery } from "@/lib/finance/history-query";
import { cn } from "@/lib/utils";

interface Option {
  id: string;
  name: string;
}

const TEXT_KEYS = new Set<FilterKey>(["q", "min", "max"]);

/**
 * History filters (spec §6). Every filter lives in the URL, so results are
 * shareable and the server does the filtering. Text (search, amounts) is
 * debounced; selects and dates apply at once. While results reload, the old
 * list stays visible, dimmed (no skeleton flash).
 */
export function HistoryFilters({
  values,
  accounts,
  incomeCategories,
  expenseCategories,
  today,
}: {
  values: FilterValues;
  accounts: Option[];
  incomeCategories: Option[];
  expenseCategories: Option[];
  today: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [draft, setDraft] = useState<FilterValues>(values);
  const [synced, setSynced] = useState(values);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // A chip or "Clear all" changed the URL: adopt it (adjusting state during render).
  if (toQuery(values) !== toQuery(synced)) {
    setSynced(values);
    setDraft(values);
  }

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const apply = (next: FilterValues) => {
    const query = toQuery(next);
    startTransition(() => router.replace(query ? `/transactions?${query}` : "/transactions", { scroll: false }));
  };

  const change = (key: FilterKey, value: string) => {
    const next = { ...draft, [key]: value };
    // Transfers have no category: picking "Transfers" clears it, and a category implies an entry.
    if (key === "type" && value === "transfer") next.categoryId = "";
    if (key === "categoryId" && value && next.type === "transfer") next.type = "";
    setDraft(next);
    if (timer.current) clearTimeout(timer.current);
    if (TEXT_KEYS.has(key)) timer.current = setTimeout(() => apply(next), 400);
    else apply(next);
  };

  const advanced = ["accountId", "categoryId", "status", "from", "to", "min", "max"].filter((k) => values[k as FilterKey]).length;
  const more = advanced > 0;
  const TYPES = [
    { value: "", label: "All" },
    { value: "income", label: "Income", icon: ArrowDownLeft },
    { value: "expense", label: "Expenses", icon: ArrowUpRight },
    { value: "transfer", label: "Transfers", icon: ArrowLeftRight },
  ] as const;

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3 sm:p-4" data-pending={pending || undefined}>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Label htmlFor="history-q" className="sr-only">Search title, notes or reference</Label>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input id="history-q" type="search" inputMode="search" maxLength={100} placeholder="Search title, notes or reference"
            className="bg-background pl-10" value={draft.q ?? ""} onChange={(e) => change("q", e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (timer.current) clearTimeout(timer.current); apply(draft); } }} />
        </div>
        {/* Type: one tap, works like radio buttons (arrow keys move between them). */}
        <fieldset className="shrink-0">
          <legend className="sr-only">Type</legend>
          <div className="grid grid-cols-4 gap-1 rounded-full border border-border bg-muted p-1">
            {TYPES.map((t) => {
              const checked = (draft.type ?? "") === t.value;
              const Icon = "icon" in t ? t.icon : null;
              return (
                <label key={t.value || "all"} className={cn(
                  "relative flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-full px-1.5 text-[13px] font-medium transition-colors sm:px-3 sm:text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus-ring",
                  checked ? "bg-background font-semibold text-primary-text shadow-sm" : "text-foreground hover:bg-background/60")}>
                  <input type="radio" name="history-type" value={t.value} checked={checked}
                    onChange={() => change("type", t.value)} className="sr-only" />
                  {Icon ? <Icon className="hidden size-4 sm:block" aria-hidden="true" /> : null}
                  {t.label}
                </label>
              );
            })}
          </div>
        </fieldset>
      </div>

      <details className="group/more rounded-xl border border-border bg-background" open={more}>
        <summary className="flex h-11 cursor-pointer list-none items-center gap-2 px-4 text-sm font-semibold [&::-webkit-details-marker]:hidden">
          <SlidersHorizontal className="size-4" aria-hidden="true" />
          More filters
          {advanced > 0 ? <span className="rounded-full bg-primary-solid px-2 py-0.5 text-xs text-primary-solid-foreground">{advanced} on</span> : null}
          <ChevronDown className="ml-auto size-4 transition-transform group-open/more:rotate-180" aria-hidden="true" />
        </summary>
        <div className="grid gap-3 border-t border-border p-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Account" id="history-account">
            <Select id="history-account" value={draft.accountId ?? ""} onChange={(e) => change("accountId", e.target.value)}>
              <option value="">All accounts</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          </Field>
          <Field label="Category" id="history-category">
            <Select id="history-category" value={draft.categoryId ?? ""} onChange={(e) => change("categoryId", e.target.value)}>
              <option value="">All categories</option>
              <optgroup label="Income">
                {incomeCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </optgroup>
              <optgroup label="Expenses">
                {expenseCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </optgroup>
            </Select>
          </Field>
          <Field label="Status" id="history-status">
            <Select id="history-status" value={draft.status ?? ""} onChange={(e) => change("status", e.target.value)}>
              <option value="">Posted and void</option>
              <option value="posted">Posted only</option>
              <option value="void">Void only</option>
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-2 sm:col-span-2 lg:col-span-1">
            <Field label="From" id="history-from">
              <Input id="history-from" type="date" max={today} value={draft.from ?? ""} onChange={(e) => change("from", e.target.value)} />
            </Field>
            <Field label="To" id="history-to">
              <Input id="history-to" type="date" value={draft.to ?? ""} onChange={(e) => change("to", e.target.value)} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:col-span-2 lg:col-span-2">
            <Field label="Min amount (LKR)" id="history-min">
              <Input id="history-min" inputMode="decimal" autoComplete="off" value={draft.min ?? ""} onChange={(e) => change("min", e.target.value)} />
            </Field>
            <Field label="Max amount (LKR)" id="history-max">
              <Input id="history-max" inputMode="decimal" autoComplete="off" value={draft.max ?? ""} onChange={(e) => change("max", e.target.value)} />
            </Field>
          </div>
        </div>
      </details>
      <p role="status" aria-live="polite" className={cn("text-sm text-muted-foreground", !pending && "sr-only")}>
        {pending ? "Updating results…" : ""}
      </p>
    </div>
  );
}

function Field({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

/** Active filters as removable chips, plus "Clear all" (server-renderable links). */
export function FilterChips({ chips, values }: { chips: { key: FilterKey; label: string }[]; values: FilterValues }) {
  if (chips.length === 0) return null;
  const without = (key: FilterKey) => {
    const query = toQuery({ ...values, [key]: "" });
    return query ? `/transactions?${query}` : "/transactions";
  };
  return (
    <ul className="flex flex-wrap items-center gap-2" aria-label="Active filters">
      {chips.map((chip) => (
        <li key={chip.key}>
          <Link href={without(chip.key)} scroll={false} aria-label={`Remove filter: ${chip.label}`}
            className="inline-flex h-9 items-center gap-1 rounded-full border border-border bg-accent px-3 text-sm font-medium hover:bg-muted">
            {chip.label}
            <X className="size-4" aria-hidden="true" />
          </Link>
        </li>
      ))}
      <li>
        <Link href="/transactions" scroll={false} className="inline-flex h-9 items-center px-2 text-sm font-semibold text-primary-text hover:underline">
          Clear all
        </Link>
      </li>
    </ul>
  );
}
