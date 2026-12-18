"use client";

import { Archive, ChevronDown, Pencil, Plus, RotateCcw, Search, Tag } from "lucide-react";
import { useActionState, useEffect, useState } from "react";
import {
  archiveCategoryAction,
  createCategoryAction,
  renameCategoryAction,
  type SetupActionState,
  unarchiveCategoryAction,
} from "@/app/(protected)/setup-actions";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useField } from "@/lib/hooks/use-field";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { Category, CategoryKind } from "@/types/domain";

const IDLE: SetupActionState = { status: "idle" };
const KIND_LABEL: Record<CategoryKind, string> = { income: "income", expense: "expense" };

type Mode =
  | { kind: "create"; requestId: string }
  | { kind: "rename"; category: Category }
  | { kind: "archive"; category: Category };

const usage = (n: number) => (n === 0 ? "Not used yet" : n === 1 ? "Used by 1 entry" : `Used by ${n} entries`);

type Sort = "name" | "used" | "month";
const SORTS: { value: Sort; label: string }[] = [
  { value: "name", label: "A–Z" },
  { value: "used", label: "Most used" },
  { value: "month", label: "This month" },
];

export function CategoriesManager({
  ledgerId,
  kind,
  categories,
  monthTotals,
  monthTotalMinor,
  readOnly,
}: {
  ledgerId: string;
  kind: CategoryKind;
  categories: Category[];
  /** This month's posted total per category id. */
  monthTotals: Record<string, bigint>;
  /** This month's posted total for this kind. */
  monthTotalMinor: bigint;
  readOnly: boolean;
}) {
  const [sort, setSort] = useState<Sort>("name");
  const [mode, setMode] = useState<Mode | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Restore lives here: a restored category moves lists in the same refresh,
  // which unmounts the archived row and its button.
  const [restoreState, restoreAction] = useActionState(unarchiveCategoryAction, IDLE);
  useEffect(() => {
    if (restoreState.status === "success" || restoreState.status === "error") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- mirror the latest server result
      setNotice(restoreState.message ?? null);
    }
  }, [restoreState]);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const monthOf = (c: Category) => monthTotals[c.id] ?? 0n;
  const matching = categories
    .filter((c) => c.name.toLowerCase().includes(q))
    .sort((a, b) =>
      sort === "used" ? b.usageCount - a.usageCount || a.name.localeCompare(b.name)
      : sort === "month" ? (monthOf(b) > monthOf(a) ? 1 : monthOf(b) < monthOf(a) ? -1 : a.name.localeCompare(b.name))
      : a.name.localeCompare(b.name));
  const active = matching.filter((c) => c.archivedAt === null);
  const archived = matching.filter((c) => c.archivedAt !== null);

  const done = (message?: string) => {
    setMode(null);
    if (message) setNotice(message);
  };

  const openCreate = () => { setNotice(null); setMode({ kind: "create", requestId: crypto.randomUUID() }); };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3 sm:p-4 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            aria-label={`Search ${KIND_LABEL[kind]} categories`}
            placeholder="Search categories"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="bg-background pl-12"
          />
        </div>
        <fieldset className="shrink-0">
          <legend className="sr-only">Sort categories</legend>
          <div className="grid grid-cols-3 gap-1 rounded-full border border-border bg-muted p-1">
            {SORTS.map((option) => (
              <label key={option.value} className={cn(
                "flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-full px-3 text-sm font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus-ring",
                sort === option.value ? "bg-background font-semibold text-primary-text shadow-sm" : "hover:bg-background/60")}>
                <input type="radio" name="category-sort" value={option.value} checked={sort === option.value}
                  onChange={() => setSort(option.value)} className="sr-only" />
                {option.label}
              </label>
            ))}
          </div>
        </fieldset>
        {readOnly ? null : (
          <Button onClick={openCreate} className="shrink-0">
            <Plus aria-hidden="true" />
            Add {KIND_LABEL[kind]} category
          </Button>
        )}
      </div>
      <div role="status" aria-live="polite" className="text-sm font-medium text-primary-text empty:hidden">
        {notice}
      </div>

      {active.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border px-6 py-10 text-center">
          <span className={cn("dash-chip size-12", kind === "income" ? "dash-chip-income" : "dash-chip-expense")} aria-hidden="true">
            <Tag className="size-6" />
          </span>
          <p className="font-semibold">{q ? "No categories match your search" : `No ${KIND_LABEL[kind]} categories yet`}</p>
          {q ? (
            <Button variant="outline" size="sm" onClick={() => setQuery("")}>Clear search</Button>
          ) : readOnly ? null : (
            <Button size="sm" onClick={openCreate}><Plus aria-hidden="true" />Add the first one</Button>
          )}
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label={`Active ${KIND_LABEL[kind]} categories`}>
          {active.map((category, i) => (
            <CategoryCard key={category.id} category={category} kind={kind} index={i}
              monthMinor={monthOf(category)} monthTotalMinor={monthTotalMinor} readOnly={readOnly}
              onRename={() => { setNotice(null); setMode({ kind: "rename", category }); }}
              onArchive={() => { setNotice(null); setMode({ kind: "archive", category }); }} />
          ))}
        </ul>
      )}

      {archived.length > 0 ? (
        <details className="group/archived rounded-2xl border border-border bg-card">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 py-2 text-sm font-semibold sm:px-5 [&::-webkit-details-marker]:hidden">
            <Archive className="size-4 text-muted-foreground" aria-hidden="true" />
            Archived {KIND_LABEL[kind]} categories
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{archived.length}</span>
            <ChevronDown className="ml-auto size-4 transition-transform group-open/archived:rotate-180" aria-hidden="true" />
          </summary>
          <div className="flex flex-col gap-3 border-t border-border p-4 sm:p-5">
            <p className="text-sm text-muted-foreground">
              Archived categories can&apos;t be chosen for new entries. Past entries keep them.
            </p>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label={`Archived ${KIND_LABEL[kind]} categories`}>
              {archived.map((category, i) => (
                <CategoryCard key={category.id} category={category} kind={kind} index={i}
                  monthMinor={monthOf(category)} monthTotalMinor={monthTotalMinor} readOnly={readOnly} restoreAction={restoreAction} />
              ))}
            </ul>
          </div>
        </details>
      ) : null}

      <Dialog open={mode?.kind === "create"} onClose={() => setMode(null)} title={`Add ${KIND_LABEL[kind]} category`}>
        {mode?.kind === "create" ? (
          <CategoryNameForm key={mode.requestId} action={createCategoryAction} submitLabel="Add category" onDone={done}
            hidden={{ ledgerId, clientRequestId: mode.requestId, kind }} />
        ) : null}
      </Dialog>

      <Dialog open={mode?.kind === "rename"} onClose={() => setMode(null)} title="Rename category"
        description="Past entries keep the name they were recorded with.">
        {mode?.kind === "rename" ? (
          <CategoryNameForm key={mode.category.id} action={renameCategoryAction} submitLabel="Save" onDone={done}
            defaultName={mode.category.name} hidden={{ id: mode.category.id, version: String(mode.category.version) }} />
        ) : null}
      </Dialog>

      <Dialog
        open={mode?.kind === "archive"}
        onClose={() => setMode(null)}
        title={mode?.kind === "archive" ? `Archive ${mode.category.name}?` : "Archive category"}
        description={
          mode?.kind === "archive"
            ? `${usage(mode.category.usageCount)}. Those entries keep this category in history; it just can't be chosen for new ones. You can restore it later.`
            : undefined
        }
      >
        {mode?.kind === "archive" ? (
          <SimpleForm key={mode.category.id} action={archiveCategoryAction} submitLabel="Archive category" pendingLabel="Archiving…"
            hidden={{ id: mode.category.id, version: String(mode.category.version) }} onDone={done} />
        ) : null}
      </Dialog>
    </div>
  );
}

type Action = (state: SetupActionState, formData: FormData) => Promise<SetupActionState>;

function HiddenFields({ values }: { values: Record<string, string> }) {
  return (
    <>
      {Object.entries(values).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
    </>
  );
}

function CategoryNameForm({
  action,
  submitLabel,
  hidden,
  defaultName = "",
  onDone,
}: {
  action: Action;
  submitLabel: string;
  hidden: Record<string, string>;
  defaultName?: string;
  onDone: (message?: string) => void;
}) {
  const [state, formAction] = useActionState(action, IDLE);
  const error = state.fieldErrors?.name;
  const name = useField(defaultName);
  useEffect(() => {
    if (state.status === "success") onDone(state.message);
  }, [state, onDone]);

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <FormMessage error={state.status === "error" && !error ? state.message : null} />
      <HiddenFields values={hidden} />
      <div className="flex flex-col gap-2">
        <Label htmlFor="category-name">Name</Label>
        <Input id="category-name" name="name" required maxLength={80} {...name}
          aria-invalid={error ? true : undefined} aria-describedby={error ? "category-name-error" : undefined} />
        <FieldError id="category-name-error" message={error} />
      </div>
      <SubmitButton pendingLabel="Saving…">{submitLabel}</SubmitButton>
    </form>
  );
}

function SimpleForm({
  action,
  submitLabel,
  pendingLabel,
  hidden,
  onDone,
}: {
  action: Action;
  submitLabel: string;
  pendingLabel: string;
  hidden: Record<string, string>;
  onDone: (message?: string) => void;
}) {
  const [state, formAction] = useActionState(action, IDLE);
  useEffect(() => {
    if (state.status === "success") onDone(state.message);
  }, [state, onDone]);
  return (
    <form action={formAction} className="flex flex-col gap-4">
      <FormMessage error={state.status === "error" ? state.message : null} />
      <HiddenFields values={hidden} />
      <SubmitButton pendingLabel={pendingLabel}>{submitLabel}</SubmitButton>
    </form>
  );
}

function CategoryCard({
  category,
  kind,
  index,
  monthMinor,
  monthTotalMinor,
  readOnly,
  onRename,
  onArchive,
  restoreAction,
}: {
  category: Category;
  kind: CategoryKind;
  index: number;
  monthMinor: bigint;
  monthTotalMinor: bigint;
  readOnly: boolean;
  onRename?: () => void;
  onArchive?: () => void;
  restoreAction?: (formData: FormData) => void;
}) {
  const archived = category.archivedAt !== null;
  const share = monthTotalMinor > 0n && monthMinor > 0n ? Number((monthMinor * 1000n) / monthTotalMinor) / 10 : null;
  const initial = category.name.trim().charAt(0).toUpperCase() || "?";
  return (
    <li className="dash-rise" style={{ "--rise": Math.min(index, 8) } as React.CSSProperties}>
      <Card className={cn("dash-lift flex h-full flex-col gap-3 p-4", archived && "bg-muted/40")}>
        <div className="flex items-start gap-3">
          <span aria-hidden="true" className={cn("dash-chip size-10 text-base font-bold",
            archived ? "bg-muted text-muted-foreground" : kind === "income" ? "dash-chip-income" : "dash-chip-expense")}>
            {initial}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{category.name}</p>
            <p className="text-xs text-muted-foreground">{usage(category.usageCount)}</p>
          </div>
          {archived ? <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold">Archived</span> : null}
        </div>
        {share === null ? (
          <p className="text-sm text-muted-foreground">Nothing this month</p>
        ) : (
          <div className="flex flex-col gap-1.5">
            <p className="flex items-baseline justify-between gap-2 text-sm">
              <span className="text-muted-foreground">This month</span>
              <span className="font-semibold tabular-nums">{formatMoney(monthMinor)}</span>
            </p>
            <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <span className={cn("block h-full rounded-full", kind === "income" ? "bg-chart-income" : "bg-chart-expense")}
                style={{ width: `${share}%` }} />
            </span>
            <p className="text-xs text-muted-foreground">{share}% of this month&apos;s {kind === "income" ? "income" : "expenses"}</p>
          </div>
        )}
        {readOnly ? null : (
          <div className="mt-auto flex flex-wrap gap-2 border-t border-border pt-3">
            {!archived ? (
              <>
                <Button variant="outline" size="sm" aria-label={`Rename ${category.name}`} onClick={onRename}>
                  <Pencil aria-hidden="true" className="size-4" />
                  Rename
                </Button>
                <Button variant="ghost" size="sm" aria-label={`Archive ${category.name}`} onClick={onArchive}>
                  <Archive aria-hidden="true" className="size-4" />
                  Archive
                </Button>
              </>
            ) : (
              <form action={restoreAction}>
                <HiddenFields values={{ id: category.id, version: String(category.version) }} />
                <SubmitButton variant="outline" size="sm" pendingLabel="Restoring…" aria-label={`Restore ${category.name}`}>
                  <RotateCcw aria-hidden="true" className="size-4" />
                  Restore
                </SubmitButton>
              </form>
            )}
          </div>
        )}
      </Card>
    </li>
  );
}
