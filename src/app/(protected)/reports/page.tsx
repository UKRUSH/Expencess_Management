import type { Metadata } from "next";
import { PlannedFeature } from "@/components/feedback/planned-feature";
import { PageHeader } from "@/components/layout/page-header";

export const metadata: Metadata = { title: "Reports" };

export default function ReportsPage() {
  return (
    <>
      <PageHeader title="Reports" description="Monthly, yearly and account reports." />
      <PlannedFeature
        part={9}
        title="Reports and export"
        summary="Server-calculated totals that reconcile to every record."
        upcoming={[
          "Monthly summary: opening balance, income, expenses, net cash flow and closing balance",
          "Category breakdown with comparison to the previous period",
          "Account statement with running balance",
          "Annual report and CSV export",
        ]}
      />
    </>
  );
}
