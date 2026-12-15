import type { Metadata } from "next";
import { PlannedFeature } from "@/components/feedback/planned-feature";
import { PageHeader } from "@/components/layout/page-header";

export const metadata: Metadata = { title: "New transfer" };

export default function NewTransferPage() {
  return (
    <>
      <PageHeader title="New transfer" description="Move money between two accounts in the same ledger." />
      <PlannedFeature
        part={7}
        title="Account transfers"
        summary="For example, a cash deposit into the parish bank account."
        upcoming={[
          "From and to accounts in the same ledger, amount, date and notes",
          "Transfers are never counted as income or expense",
          "Audited correction and void",
        ]}
      />
    </>
  );
}
