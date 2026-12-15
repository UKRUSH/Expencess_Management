import type { Metadata } from "next";
import { Suspense } from "react";
import { CategoriesManager } from "@/app/(protected)/categories/categories-manager";
import { NoLedger } from "@/components/feedback/no-ledger";
import { PageSkeleton } from "@/components/feedback/page-skeleton";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { SegmentedLinks } from "@/components/ui/segmented-links";
import { getLedgerContext } from "@/lib/finance/ledger-context";
import { listCategories } from "@/lib/finance/setup";
import type { CategoryKind } from "@/types/domain";

export const metadata: Metadata = { title: "Categories" };

export default function CategoriesPage({ searchParams }: PageProps<"/categories">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CategoriesContent searchParams={searchParams} />
    </Suspense>
  );
}

async function CategoriesContent({ searchParams }: { searchParams: PageProps<"/categories">["searchParams"] }) {
  const { user, active } = await getLedgerContext();
  if (!active) {
    return (
      <>
        <PageHeader title="Categories" />
        <NoLedger />
      </>
    );
  }
  const requested = (await searchParams).kind;
  const kind: CategoryKind = requested === "income" ? "income" : "expense";
  const categories = await listCategories(user, active.id);
  const activeCount = (k: CategoryKind) => categories.filter((c) => c.kind === k && c.archivedAt === null).length;
  const readOnly = active.archivedAt !== null;

  return (
    <>
      <PageHeader title="Categories" description={`${active.name} ledger · how income and expenses are grouped`} />
      {readOnly ? <Alert>This ledger is archived. It can be viewed but not changed.</Alert> : null}
      <SegmentedLinks
        label="Category type"
        segments={[
          { href: "/categories?kind=expense", label: "Expenses", active: kind === "expense", count: activeCount("expense") },
          { href: "/categories?kind=income", label: "Income", active: kind === "income", count: activeCount("income") },
        ]}
      />
      <CategoriesManager
        key={kind}
        ledgerId={active.id}
        kind={kind}
        categories={categories.filter((c) => c.kind === kind)}
        readOnly={readOnly}
      />
    </>
  );
}
