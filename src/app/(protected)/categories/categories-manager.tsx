"use client";

import { Archive, Pencil, Plus, RotateCcw, Search } from "lucide-react";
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
import type { Category, CategoryKind } from "@/types/domain";

const IDLE: SetupActionState = { status: "idle" };
const KIND_LABEL: Record<CategoryKind, string> = { income: "income", expense: "expense" };

type Mode =
  | { kind: "create"; requestId: string }
  | { kind: "rename"; category: Category }
  | { kind: "archive"; category: Category };

const usage = (n: number) => (n === 0 ? "Not used yet" : n === 1 ? "Used by 1 entry" : `Used by ${n} entries`);

export function CategoriesManager({
  ledgerId,
  kind,
  categories,
  readOnly,
}: {
  ledgerId: string;
  kind: CategoryKind;
  categories: Category[];
  readOnly: boolean;
}) {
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
  const matching = categories.filter((c) => c.name.toLowerCase().includes(q));
  const active = matching.filter((c) => c.archivedAt === null);
  const archived = matching.filter((c) => c.archivedAt !== null);

  const done = (message?: string) => {
    setMode(null);
    if (message) setNotice(message);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            aria-label={`Search ${KIND_LABEL[kind]} categories`}
            placeholder="Search categories"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="pl-12"
          />
        </div>
        {readOnly ? null : (
          <Button onClick={() => { setNotice(null); setMode({ kind: "create", requestId: crypto.randomUUID() }); }}>
            <Plus aria-hidden="true" />
            Add {KIND_LABEL[kind]} category
          </Button>
        )}
      </div>
      <div role="status" aria-live="polite" className="text-sm font-medium text-primary-text empty:hidden">
        {notice}
      </div>

      {active.length === 0 ? (
        <Card className="p-6 text-center text-muted-foreground">
          {q ? "No categories match your search." : `No ${KIND_LABEL[kind]} categories yet.`}
        </Card>
      ) : (
        <Card>
          <ul className="divide-y divide-border">
            {active.map((category) => (
              <li key={category.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:px-5">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{category.name}</p>
                  <p className="text-sm text-muted-foreground">{usage(category.usageCount)}</p>
                </div>
                {readOnly ? null : (
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" aria-label={`Rename ${category.name}`}
                      onClick={() => { setNotice(null); setMode({ kind: "rename", category }); }}>
                      <Pencil aria-hidden="true" className="size-4" />
                      Rename
                    </Button>
                    <Button variant="ghost" size="sm" aria-label={`Archive ${category.name}`}
                      onClick={() => { setNotice(null); setMode({ kind: "archive", category }); }}>
                      <Archive aria-hidden="true" className="size-4" />
                      Archive
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {archived.length > 0 ? (
        <details>
          <summary className="flex h-11 cursor-pointer items-center text-sm font-semibold text-primary-text">
            Archived {KIND_LABEL[kind]} categories ({archived.length})
          </summary>
          <p className="mb-3 text-sm text-muted-foreground">
            Archived categories can&apos;t be chosen for new entries. Past entries keep them.
          </p>
          <Card>
            <ul className="divide-y divide-border">
              {archived.map((category) => (
                <li key={category.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{category.name}</p>
                    <p className="text-sm text-muted-foreground">{usage(category.usageCount)}</p>
                  </div>
                  {readOnly ? null : (
                    <form action={restoreAction}>
                      <HiddenFields values={{ id: category.id, version: String(category.version) }} />
                      <SubmitButton variant="outline" size="sm" pendingLabel="Restoring…" aria-label={`Restore ${category.name}`}>
                        <RotateCcw aria-hidden="true" className="size-4" />
                        Restore
                      </SubmitButton>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          </Card>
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
  useEffect(() => {
    if (state.status === "success") onDone(state.message);
  }, [state, onDone]);

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <FormMessage error={state.status === "error" && !error ? state.message : null} />
      <HiddenFields values={hidden} />
      <div className="flex flex-col gap-2">
        <Label htmlFor="category-name">Name</Label>
        <Input id="category-name" name="name" required maxLength={80} defaultValue={defaultName}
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
