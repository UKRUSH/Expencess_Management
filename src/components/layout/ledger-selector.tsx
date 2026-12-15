"use client";

import { BookOpen } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { setActiveLedgerAction } from "@/app/(protected)/setup-actions";
import { Select } from "@/components/ui/select";
import type { Ledger } from "@/types/domain";

/**
 * Switches between the ledgers this user may see (spec §3.2). Never a
 * combined view. The choice is remembered per device; the server re-checks
 * it on every request.
 */
export function LedgerSelector({ ledgers, activeId }: { ledgers: Ledger[]; activeId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  if (ledgers.length <= 1) {
    const only = ledgers[0];
    return only ? (
      <p className="flex h-11 items-center gap-2 text-sm font-semibold">
        <BookOpen className="size-4 text-primary-text" aria-hidden="true" />
        {only.name}
      </p>
    ) : null;
  }

  return (
    <div className="w-full lg:w-56">
      <Select
        aria-label="Ledger"
        value={activeId}
        disabled={pending}
        onChange={(event) => {
          const id = event.target.value;
          startTransition(async () => {
            await setActiveLedgerAction(id);
            router.refresh();
          });
        }}
        className="font-semibold"
      >
        {ledgers.map((ledger) => (
          <option key={ledger.id} value={ledger.id}>
            {ledger.name}
            {ledger.archivedAt ? " (archived)" : ""}
          </option>
        ))}
      </Select>
    </div>
  );
}
