import { BookOpen } from "lucide-react";
import { EmptyState } from "@/components/feedback/empty-state";

/** Shown when the signed-in user has no ledger yet (provisioning pending). */
export function NoLedger() {
  return (
    <EmptyState
      icon={BookOpen}
      title="No ledger yet"
      description="Your account doesn't have a Personal or Parish ledger yet. Ask your administrator to set one up."
    />
  );
}
