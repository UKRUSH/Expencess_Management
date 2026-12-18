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
      <p className="flex h-11 items-center gap-2.5 rounded-xl border border-border bg-card px-3 text-sm font-semibold">
        <span className="dash-chip dash-chip-neutral size-7" aria-hidden="true">
          <BookOpen className="size-4" />
        </span>
        {only.name}
      </p>
    ) : null;
  }

  return (
    <div className="relative w-full lg:w-60">
      <span className="dash-chip dash-chip-neutral pointer-events-none absolute top-1/2 left-2 z-10 size-7 -translate-y-1/2" aria-hidden="true">
        <BookOpen className="size-4" />
      </span>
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
        className="rounded-xl bg-card pl-11 font-semibold shadow-xs transition-colors hover:bg-accent/40"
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
