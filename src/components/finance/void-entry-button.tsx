"use client";

import { Ban } from "lucide-react";
import { useActionState, useEffect, useState } from "react";
import { type EntryActionState, voidTransactionAction } from "@/app/(protected)/transactions/actions";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const IDLE: EntryActionState = { status: "idle" };

/**
 * Void with explicit confirmation and a required reason (spec §4). Voided
 * entries are kept (never deleted) and excluded from balances and reports.
 */
export function VoidEntryButton({ id, version }: { id: string; version: number }) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(voidTransactionAction, IDLE);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- close after the server confirms
    if (state.status === "success") setOpen(false);
  }, [state]);

  return (
    <>
      <Button variant="ghost" onClick={() => setOpen(true)}>
        <Ban aria-hidden="true" />
        Void entry
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Void this entry?"
        description="It stays in history marked as void, but no longer counts in balances or reports. This cannot be undone."
      >
        <form action={action} className="flex flex-col gap-4" noValidate>
          <FormMessage error={state.status !== "success" && !state.fieldErrors?.reason ? state.message : null} />
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="version" value={version} />
          <div className="flex flex-col gap-2">
            <Label htmlFor="void-reason">Reason</Label>
            <Textarea id="void-reason" name="reason" required maxLength={500} placeholder="e.g. Entered twice"
              aria-invalid={state.fieldErrors?.reason ? true : undefined}
              aria-describedby={state.fieldErrors?.reason ? "void-reason-error" : undefined} />
            <FieldError id="void-reason-error" message={state.fieldErrors?.reason} />
          </div>
          <SubmitButton variant="destructive" pendingLabel="Voiding…">Void entry</SubmitButton>
        </form>
      </Dialog>
    </>
  );
}
